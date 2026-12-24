//! Works the sound out a little before the device needs it, on a thread of its own, with every core.
//!
//! The audio thread only copies frames that are ready. So it never waits for the other cores, and a moment in which the
//! computer is busy with something else is not heard.

use rtrb::{Consumer, Producer, RingBuffer};
use score_engine::{Frame, Player, write_frame};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread::{sleep, spawn};
use std::time::{Duration, Instant};

/// How far ahead the sound is worked out. An edit has to arrive this long before the bar it changes.
pub const AHEAD: Duration = Duration::from_millis(80);
/// Frames worked out at a time.
const BLOCK: usize = 512;
const REST: Duration = Duration::from_millis(2);
/// Problems are not worth more than one line each second.
const QUIET: Duration = Duration::from_secs(1);

/// The audio thread's side: frames that are ready.
#[derive(Debug)]
pub struct Ahead {
    ready: Consumer<Frame>,
    missing: Arc<AtomicU64>,
}

/// Let `player` work ahead until what this returns is dropped. `report` is told when it could not keep up.
pub fn ahead(
    player: Player,
    sample_rate: u32,
    mut report: impl FnMut(String) + Send + 'static,
) -> Ahead {
    let room = AHEAD.as_millis() as usize * sample_rate as usize / 1_000;
    let (mut frames, ready) = RingBuffer::new(room.max(BLOCK));
    let missing = Arc::new(AtomicU64::new(0));
    let missed = Arc::clone(&missing);
    let mut player = player;
    // The device starts with sound, not with a gap.
    while work(&mut player, &mut frames) {}
    spawn(move || {
        let mut told = (0, None::<Instant>);
        while !frames.is_abandoned() {
            if !work(&mut player, &mut frames) {
                sleep(REST);
            }
            let (known, when) = told;
            let now = missed.load(Ordering::Relaxed);
            if now > known && when.is_none_or(|when| when.elapsed() > QUIET) {
                told = (now, Some(Instant::now()));
                report(
                    "the computer could not keep up, so there was a gap in the sound".to_string(),
                );
            }
        }
    });
    Ahead { ready, missing }
}

/// Work out one more block if there is room for it.
fn work(player: &mut Player, frames: &mut Producer<Frame>) -> bool {
    let Ok(chunk) = frames.write_chunk_uninit(BLOCK) else {
        return false;
    };
    let mut block = [0.0; 2 * BLOCK];
    player.fill_on_all_cores(&mut block, 2);
    chunk.fill_from_iter(block.as_chunks::<2>().0.iter().copied());
    true
}

impl Ahead {
    /// Frames that are ready.
    #[must_use]
    pub fn ready(&self) -> usize {
        self.ready.slots()
    }

    /// Write the next frames into a device's buffer, `channels` per frame. Silence where there are none.
    ///
    /// HARDWARE BOUNDARY: runs on the audio thread, so it never allocates, frees, locks or waits.
    pub fn fill(&mut self, output: &mut [f32], channels: usize) {
        let mut gaps = 0;
        for slot in output.chunks_mut(channels.max(1)) {
            let frame = self.ready.pop().unwrap_or_else(|_| {
                gaps += 1;
                [0.0; 2]
            });
            write_frame(slot, frame);
        }
        if gaps > 0 {
            self.missing.fetch_add(gaps, Ordering::Relaxed);
        }
    }
}
