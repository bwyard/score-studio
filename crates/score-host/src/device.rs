use score_device::{AHEAD, Ahead, Failure, Output, Playing, Speakers, Watch, ahead};
use score_engine::Player;
use std::fmt;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{sleep, spawn};
use std::time::{Duration, Instant};

/// Something that plays, and knows how far it is.
pub trait Device: Output + Send {
    /// Frames that came out of it since the start.
    fn heard(&self) -> u64;
    /// Let the sound end softly, for good.
    fn fade_out(&self);
}

impl Device for Playing {
    fn heard(&self) -> u64 {
        Playing::heard(self)
    }

    fn fade_out(&self) {
        Playing::fade_out(self);
    }
}

type Start = Box<dyn FnOnce(Player) -> Result<Box<dyn Device>, Failure>>;

/// A device that was found and does not play yet.
pub struct Opened {
    /// The rate bars must be prepared for.
    pub sample_rate: u32,
    /// Starts it. It plays until what this returns is dropped.
    pub start: Start,
}

impl fmt::Debug for Opened {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Opened")
            .field("sample_rate", &self.sample_rate)
            .finish_non_exhaustive()
    }
}

/// Find the speakers.
///
/// # Errors
/// When there is no output device, or it does not answer.
pub fn open_speakers() -> Result<Opened, Failure> {
    let speakers = Speakers::find()?;
    Ok(Opened {
        sample_rate: speakers.sample_rate(),
        start: Box::new(move |player| Ok(Box::new(speakers.play(player, AHEAD)?))),
    })
}

const SILENT_RATE: u32 = 48_000;
const SILENT_BLOCK: u32 = 480;

/// A made-up device that takes sound as fast as speakers do and makes none. For tests, and for a computer without one.
#[derive(Debug)]
pub struct Silent {
    watch: Watch,
    stop: Arc<AtomicBool>,
}

impl Silent {
    fn start(player: Player) -> Result<Self, Failure> {
        let (ahead, watch) = ahead(player, SILENT_RATE, AHEAD)?;
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = Arc::clone(&stop);
        spawn(move || take_in_time(ahead, &stopped));
        Ok(Self { watch, stop })
    }
}

/// Take a block whenever a device would, counted from the start so that being late once does not add up.
fn take_in_time(mut ahead: Ahead, stopped: &AtomicBool) {
    let started = Instant::now();
    let mut block = [0.0_f32; 2 * SILENT_BLOCK as usize];
    let blocks = (1..).take_while(|_| !stopped.load(Ordering::Relaxed));
    for number in blocks {
        ahead.fill(&mut block, 2);
        let due = Duration::from_secs(1) * SILENT_BLOCK * number / SILENT_RATE;
        sleep(due.saturating_sub(started.elapsed()));
    }
}

impl Drop for Silent {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

impl Output for Silent {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        self.watch.check()
    }
}

impl Device for Silent {
    fn heard(&self) -> u64 {
        self.watch.heard()
    }

    fn fade_out(&self) {
        self.watch.fade_out();
    }
}

/// Make up a device. See [`Silent`].
///
/// # Errors
/// Never. Speakers can fail, and this stands in for them.
pub fn open_silent() -> Result<Opened, Failure> {
    Ok(Opened {
        sample_rate: SILENT_RATE,
        start: Box::new(|player| Ok(Box::new(Silent::start(player)?))),
    })
}
