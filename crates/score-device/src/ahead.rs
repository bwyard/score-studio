//! Works the sound out a little before the device needs it, on a thread of its own, with every core.
//!
//! The audio thread only copies frames that are ready. So it never waits for the other cores, and a moment in which the
//! computer is busy with something else is not heard.

use crate::Failure;
use audio_thread_priority::promote_current_thread_to_real_time;
use cpal::{FromSample, SizedSample};
use rayon::{ThreadPoolBuildError, ThreadPoolBuilder};
use rtrb::{Consumer, Producer, RingBuffer};
use score_engine::{Frame, Player, write_frame};
use std::ops::RangeInclusive;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Weak};
use std::thread::{available_parallelism, sleep, spawn};
use std::time::{Duration, Instant};

/// How far ahead the sound is worked out, unless somebody chooses otherwise. An edit has to arrive this long before the
/// bar it changes. Less reacts faster, more survives a busier computer.
pub const AHEAD: Duration = Duration::from_millis(80);
/// Milliseconds that somebody can choose.
const CHOICE: RangeInclusive<u64> = 20..=1_000;
/// The most frames worked out at a time.
const BLOCK: u16 = 256;
const REST: Duration = Duration::from_millis(2);
/// A bar that is late is waited for until this much sound is left, see [`last_call`].
const LAST_CALL: Duration = Duration::from_millis(40);
/// Windows puts no more than 32 threads of a program before those of others, and the audio thread has to be one of them.
const MOST_WORKERS: usize = 24;
/// How long a sound takes to fade out. Shorter clicks, longer is a button that answers late.
const FADE: Duration = Duration::from_millis(20);
/// Gaps are not worth more than one line each second.
const QUIET: Duration = Duration::from_secs(1);

/// Read how far ahead to work from the arguments of a program: nothing, or `--ahead` and a number of milliseconds.
///
/// # Errors
/// When there is anything else, or the number is not from 20 to 1000.
pub fn delay_from(args: &[String]) -> Result<Duration, Failure> {
    let chosen = match args {
        [] => return Ok(AHEAD),
        [name, milliseconds] if name == "--ahead" => milliseconds.parse().ok(),
        _ => None,
    };
    chosen
        .filter(|milliseconds| CHOICE.contains(milliseconds))
        .map(Duration::from_millis)
        .ok_or_else(|| {
            let (least, most) = (CHOICE.start(), CHOICE.end());
            format!("the only option is --ahead, with a whole number of milliseconds from {least} to {most}").into()
        })
}

/// What the audio thread and the others tell each other.
#[derive(Debug, Default)]
struct Signs {
    /// Frames that were not ready in time.
    missing: AtomicU64,
    /// The most frames the device has asked for at once, after the first time.
    asked: AtomicUsize,
    /// Frames the device has taken. Counted by the thread that works, from the room there is.
    heard: AtomicU64,
    /// Somebody wants the sound to end.
    fading: AtomicBool,
}

/// The audio thread's side: frames that are ready.
#[derive(Debug)]
pub struct Ahead {
    ready: Consumer<Frame>,
    signs: Arc<Signs>,
    begun: bool,
}

/// The app's side: whether all is well.
#[derive(Debug)]
pub struct Watch {
    signs: Arc<Signs>,
    /// Held by the thread that works. It is gone when that has ended, also by a panic.
    working: Weak<()>,
    /// Frames there is room for.
    room: usize,
    sample_rate: u32,
    /// Threads that could not be put before those of other programs. None on Linux, where nothing asks for it.
    refused: usize,
    known: u64,
    when: Option<Instant>,
}

/// Let `player` work `delay` ahead until the [`Ahead`] is dropped.
///
/// The threads that work go before those of other programs, on Windows and macOS and if the operating system allows it.
/// On Windows that is the service for sound, which leaves a share of the computer to everything else.
///
/// # Errors
/// When the operating system gives no threads.
pub fn ahead(
    player: Player,
    sample_rate: u32,
    delay: Duration,
) -> Result<(Ahead, Watch), ThreadPoolBuildError> {
    let frames_in = move |time: Duration| time.as_millis() as usize * sample_rate as usize / 1_000;
    let room = frames_in(delay).max(2 * usize::from(BLOCK));
    let (frames, ready) = RingBuffer::new(room);
    let signs = Arc::new(Signs::default());
    let working = Arc::new(());
    let mut work = Work {
        player,
        frames,
        made: 0,
        fade: None,
        fade_length: u16::try_from(frames_in(FADE)).unwrap_or(u16::MAX).max(1),
        signs: Arc::clone(&signs),
    };
    let cores = available_parallelism().map_or(1, usize::from);
    let workers = ThreadPoolBuilder::new()
        .num_threads(cores.min(MOST_WORKERS))
        .build()?;
    let raised = workers
        .broadcast(|_| promote_current_thread_to_real_time(BLOCK.into(), sample_rate).is_ok());

    let watch = Watch {
        signs: Arc::clone(&signs),
        working: Arc::downgrade(&working),
        room,
        sample_rate,
        refused: raised.iter().filter(|raised| !**raised).count(),
        known: 0,
        when: None,
    };
    // The device starts with sound, not with a gap. A bar that is not there yet can still come.
    workers.install(|| while !work.player.needs_bar() && work.block() {});
    let asked = Arc::clone(&signs);
    let keep_ahead = move || {
        while !work.frames.is_abandoned() {
            let asked = asked.asked.load(Ordering::Relaxed);
            let left = room - work.frames.slots();
            let taken = work.made - left as u64;
            work.signs.heard.store(taken, Ordering::Relaxed);
            let can_wait = left > last_call(frames_in(LAST_CALL), asked, room);
            let is_waiting = can_wait && work.player.needs_bar();
            if is_waiting || !work.block() {
                sleep(REST);
            }
        }
        drop(working);
    };
    spawn(move || workers.install(keep_ahead));
    let ahead = Ahead {
        ready,
        signs,
        begun: false,
    };
    Ok((ahead, watch))
}

/// Frames that are left when a late bar is no longer waited for. Twice what the device takes at once, so that it never
/// takes the last of them while the engine still waits. At most half of the time ahead, or no bar could be late.
fn last_call(least: usize, asked: usize, room: usize) -> usize {
    least.max(2 * asked).min(room / 2)
}

/// What the thread that works holds.
struct Work {
    player: Player,
    frames: Producer<Frame>,
    /// Frames worked out since the start.
    made: u64,
    /// Frames of the fade that are left, once it has begun.
    fade: Option<u16>,
    fade_length: u16,
    signs: Arc<Signs>,
}

impl Work {
    /// Work out one more block, up to the next bar line, if there is room for it.
    fn block(&mut self) -> bool {
        if self.frames.slots() < BLOCK.into() {
            return false;
        }
        let mut block = [0.0; 2 * BLOCK as usize];
        let count = self.player.fill_to_bar_line_on_all_cores(&mut block, 2);
        let (frames, _) = block.as_chunks_mut::<2>();
        if self.signs.fading.load(Ordering::Relaxed) {
            self.fade(frames.iter_mut().take(count));
        }
        let Ok(chunk) = self.frames.write_chunk_uninit(count) else {
            return false;
        };
        chunk.fill_from_iter(frames.iter().copied().take(count));
        self.made += count as u64;
        true
    }

    fn fade<'a>(&mut self, frames: impl Iterator<Item = &'a mut Frame>) {
        let mut left = self.fade.unwrap_or(self.fade_length);
        for frame in frames {
            let gain = f32::from(left) / f32::from(self.fade_length);
            *frame = frame.map(|sample| sample * gain);
            left = left.saturating_sub(1);
        }
        self.fade = Some(left);
    }
}

impl Ahead {
    /// Frames that are ready.
    #[must_use]
    pub fn ready(&self) -> usize {
        self.ready.slots()
    }

    /// Write the next frames into a device's buffer, `channels` per frame. Silence where there are none.
    ///
    /// The first buffer is silent. A device fills everything it holds then, which can be more than is ready, so the sound
    /// starts a moment later instead of with a gap.
    ///
    /// HARDWARE BOUNDARY: runs on the audio thread, so it never allocates, frees, locks or waits.
    pub fn fill<T: SizedSample + FromSample<f32>>(&mut self, output: &mut [T], channels: usize) {
        output.fill(T::EQUILIBRIUM);
        if !std::mem::replace(&mut self.begun, true) {
            return;
        }
        let channels = channels.max(1);
        self.signs
            .asked
            .fetch_max(output.len().div_ceil(channels), Ordering::Relaxed);
        let mut gaps = 0;
        for place in output.chunks_mut(channels) {
            let Ok(frame) = self.ready.pop() else {
                gaps += 1;
                continue;
            };
            // More channels than two stay silent.
            let mut heard = [0.0; 2];
            let heard = heard.get_mut(..channels.min(2)).unwrap_or_default();
            write_frame(heard, frame);
            for (place, sample) in place.iter_mut().zip(heard) {
                *place = T::from_sample(*sample);
            }
        }
        if gaps > 0 {
            self.signs.missing.fetch_add(gaps, Ordering::Relaxed);
        }
    }
}

impl Watch {
    /// Whether the sound is still being worked out.
    #[must_use]
    pub fn is_working(&self) -> bool {
        self.working.strong_count() > 0
    }

    /// Frames that were not ready in time, since the start.
    #[must_use]
    pub fn missing(&self) -> u64 {
        self.signs.missing.load(Ordering::Relaxed)
    }

    /// Frames the device has taken since the start. What is heard now: a bar that started at sample 480 is heard once
    /// this is more than 480.
    #[must_use]
    pub fn heard(&self) -> u64 {
        self.signs.heard.load(Ordering::Relaxed)
    }

    /// Fade the sound out in 20 ms, for good. What is already worked out is heard before it.
    pub fn fade_out(&self) {
        self.signs.fading.store(true, Ordering::Relaxed);
    }

    /// What went wrong since the last call, to show to somebody.
    ///
    /// # Errors
    /// When there will be no more sound.
    pub fn check(&mut self) -> Result<Vec<String>, Failure> {
        if !self.is_working() {
            return Err("the engine stopped because of a mistake in it".into());
        }
        let refused = std::mem::take(&mut self.refused);
        let refusal = (refused > 0).then(|| {
            "the system did not let the sound go before other programs, so a busy computer may be heard".to_string()
        });
        Ok(refusal.into_iter().chain(self.gap()).collect())
    }

    fn gap(&mut self) -> Option<String> {
        let missing = self.missing();
        let is_soon = self.when.is_some_and(|when| when.elapsed() < QUIET);
        if missing == self.known || is_soon {
            return None;
        }
        self.known = missing;
        self.when = Some(Instant::now());
        let needed = 2 * self.signs.asked.load(Ordering::Relaxed) + usize::from(BLOCK);
        let milliseconds = (needed * 1_000).div_ceil(self.sample_rate.max(1) as usize);
        let most = *CHOICE.end();
        Some(if needed <= self.room {
            "the computer could not keep up, so there was a gap in the sound".to_string()
        } else if milliseconds as u64 <= most {
            format!(
                "there was a gap in the sound, because this device takes a lot at a time. Use --ahead {milliseconds} or more"
            )
        } else {
            format!(
                "there was a gap in the sound, because this device takes more at a time than --ahead {most} can make up for"
            )
        })
    }
}
