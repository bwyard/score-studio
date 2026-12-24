use crate::bar::Bar;
use crate::engine::{BLOCK, Engine};
use crate::sound::Frame;
use rtrb::{Consumer, Producer, RingBuffer};

/// Bars that can wait for the player, including ones an edit has replaced.
pub const QUEUED_BARS: usize = 64;
const LOGGED_BARS: usize = 1_024;

/// A bar line the player has passed. In order, these are the log of a performance.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Played {
    /// Bar of the song that was due.
    pub bar: u64,
    /// The bar that was played, as numbered by [`Feed::send`].
    pub revision: u64,
    /// True when nothing had arrived for this bar, so the last one played again.
    pub repeated: bool,
    /// Sample at which it started.
    pub sample: u64,
}

/// Connect an engine to a device. The [`Feed`] stays with the app, the [`Player`] goes to the
/// thread that works out the sound. The first bar has revision 0.
#[must_use]
pub fn player(first: Box<Bar>, sample_rate: u32) -> (Feed, Player) {
    let (bars, incoming) = RingBuffer::new(QUEUED_BARS);
    // Room for every queued bar and the one playing, so the player never has to free one.
    let (finished, retired) = RingBuffer::new(QUEUED_BARS + 1);
    let (log, played) = RingBuffer::new(LOGGED_BARS);
    let studio = Feed {
        bars,
        retired,
        played,
        revision: 0,
    };
    let stage = Player {
        engine: Some(Engine::new(first, sample_rate)),
        incoming,
        finished,
        log,
    };
    (studio, stage)
}

/// The app's side: sends bars and reads back what was played.
#[derive(Debug)]
pub struct Feed {
    bars: Producer<Box<Bar>>,
    retired: Consumer<Box<Bar>>,
    played: Consumer<Played>,
    revision: u64,
}

impl Feed {
    /// Queue a bar and return its revision. To edit a bar that is already queued, send it again: the
    /// last one sent for a bar number wins.
    ///
    /// # Errors
    /// Hands the bar back when the queue is full.
    pub fn send(&mut self, mut bar: Box<Bar>) -> Result<u64, Box<Bar>> {
        while self.retired.pop().is_ok() {}
        let revision = self.revision + 1;
        bar.revision = revision;
        match self.bars.push(bar) {
            Ok(()) => {
                self.revision = revision;
                Ok(revision)
            }
            Err(rtrb::PushError::Full(bar)) => Err(bar),
        }
    }

    /// The next bar line passed since the last call.
    pub fn next_played(&mut self) -> Option<Played> {
        self.played.pop().ok()
    }
}

/// The side that works out the sound.
#[derive(Debug)]
pub struct Player {
    // Empty only while `fill` runs, because `Engine::step` takes the engine by value.
    engine: Option<Engine>,
    incoming: Consumer<Box<Bar>>,
    finished: Producer<Box<Bar>>,
    log: Producer<Played>,
}

impl Player {
    /// Write the next samples into a device's buffer, `channels` per frame.
    ///
    /// Never allocates, frees, locks or waits, so a device can call it.
    pub fn fill(&mut self, output: &mut [f32], channels: usize) {
        self.fill_with(output, channels, Engine::render);
    }

    /// The same as [`Player::fill`], with the tracks shared between all cores. Waits for them, so it belongs on a thread
    /// that works ahead of the device.
    pub fn fill_on_all_cores(&mut self, output: &mut [f32], channels: usize) {
        self.fill_with(output, channels, Engine::render_on_all_cores);
    }

    /// The same as [`Player::fill_on_all_cores`], but stops at the next bar line. Returns how many frames it wrote.
    pub fn fill_to_bar_line_on_all_cores(&mut self, output: &mut [f32], channels: usize) -> usize {
        let mut written = 0;
        while let Some(rest) = output.get_mut(written * channels.max(1)..)
            && !rest.is_empty()
        {
            written += self.fill_part(rest, channels, Engine::render_on_all_cores);
            if self.engine.as_ref().is_none_or(Engine::at_bar_line) {
                break;
            }
        }
        written
    }

    /// Whether it is at a bar line and the next bar has not arrived, so that going on would repeat the last one.
    pub fn needs_bar(&mut self) -> bool {
        let Some(engine) = self.engine.as_ref().filter(|engine| engine.at_bar_line()) else {
            return false;
        };
        let number = engine.bar_number() + 1;
        let waiting = self.incoming.slots();
        self.incoming.read_chunk(waiting).is_ok_and(|chunk| {
            let (front, back) = chunk.as_slices();
            !front.iter().chain(back).any(|bar| bar.number == number)
        })
    }

    fn fill_with(
        &mut self,
        output: &mut [f32],
        channels: usize,
        render: impl Fn(Engine, &mut [Frame]) -> Engine + Copy,
    ) {
        let channels = channels.max(1);
        let mut rest = output;
        while !rest.is_empty() {
            let count = self.fill_part(rest, channels, render);
            let written = (count * channels).min(rest.len());
            rest = rest.split_at_mut(written).1;
        }
    }

    /// Fill the start of `output`, at most to the next bar line. Returns how many frames.
    fn fill_part(
        &mut self,
        output: &mut [f32],
        channels: usize,
        render: impl Fn(Engine, &mut [Frame]) -> Engine,
    ) -> usize {
        let channels = channels.max(1);
        let wanted = output.len().div_ceil(channels);
        let Some(engine) = self.engine.take() else {
            output.fill(0.0);
            return wanted;
        };
        let engine = if engine.at_bar_line() {
            self.change_bar(engine)
        } else {
            engine
        };
        let mut frames = [[0.0; 2]; BLOCK];
        let count = engine.until_bar_line(wanted.min(BLOCK));
        let frames = frames.get_mut(..count).unwrap_or_default();
        self.engine = Some(render(engine, frames));
        for (slot, frame) in output.chunks_mut(channels).zip(frames) {
            write_frame(slot, *frame);
        }
        count
    }

    fn change_bar(&mut self, engine: Engine) -> Engine {
        let next = self.take_bar(engine.bar_number() + 1);
        let repeated = next.is_none();
        let (engine, finished) = engine.next_bar(next);
        if let Some(finished) = finished {
            self.retire(finished);
        }
        // Only full when the app has not read the log for 1024 bars.
        let _ = self.log.push(Played {
            bar: engine.bar_number(),
            revision: engine.revision(),
            repeated,
            sample: engine.sample(),
        });
        engine
    }

    /// The last bar sent for `number`. Bars before it in the queue are out of date and go back.
    fn take_bar(&mut self, number: u64) -> Option<Box<Bar>> {
        let waiting = self.incoming.slots();
        // Leave the queue alone until the app has collected enough finished bars to make room.
        if self.finished.slots() <= waiting {
            return None;
        }
        let (found, stale) = {
            let chunk = self.incoming.read_chunk(waiting).ok()?;
            let (front, back) = chunk.as_slices();
            let numbers = || front.iter().chain(back).map(|bar| bar.number);
            let found = numbers()
                .zip(0..)
                .filter(|(bar, _)| *bar == number)
                .map(|(_, place)| place)
                .last();
            (found, numbers().take_while(|bar| *bar < number).count())
        };
        for _ in 0..found.unwrap_or(stale) {
            if let Ok(old) = self.incoming.pop() {
                self.retire(old);
            }
        }
        found.and_then(|_| self.incoming.pop().ok())
    }

    fn retire(&mut self, bar: Box<Bar>) {
        if let Err(rtrb::PushError::Full(bar)) = self.finished.push(bar) {
            // `take_bar` makes sure of room. Leaking would still be safer here than freeing.
            std::mem::forget(bar);
        }
    }
}

/// Put a frame on the channels of a device: stereo on the first two, a mix of both on a mono device, silence on the rest.
pub fn write_frame(slot: &mut [f32], [left, right]: [f32; 2]) {
    match slot {
        [mono] => *mono = f32::midpoint(left, right),
        [first, second, rest @ ..] => {
            *first = left;
            *second = right;
            rest.fill(0.0);
        }
        [] => {}
    }
}
