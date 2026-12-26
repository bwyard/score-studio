use crate::device::{Device, Opened};
use crate::messages::EngineEvent;
use score_device::{AHEAD, Failure, Output, conduct};
use score_engine::Sound;
use score_samples::load;
use serde::Deserialize;
use std::collections::VecDeque;
use std::fmt;
use std::io::{self, BufReader, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::spawn;
use std::time::{Duration, Instant};

type Open = dyn Fn() -> Result<Opened, Failure> + Send + Sync;
type Tell = Arc<dyn Fn(EngineEvent) + Send + Sync>;

/// How long a fade may take to be heard: what is worked out already, the fade, and what a device holds itself.
const FADED: Duration = AHEAD.saturating_add(Duration::from_millis(90));

/// Plays one song at a time.
///
/// Every song is played by a thread of its own, with [`conduct`], as `score-play` does. This only hands it lines and
/// passes on what comes back.
pub struct Stage {
    open: Arc<Open>,
    now: Mutex<Option<Take>>,
}

/// One song from Play to Stop.
struct Take {
    number: u32,
    lines: Sender<String>,
    device: Slot,
    fading: Arc<AtomicBool>,
}

/// The device, where somebody who wants silence can take it away at any moment.
type Slot = Arc<Mutex<Option<Box<dyn Device>>>>;

/// A thread that ended with a mistake must not keep others from making silence.
fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl fmt::Debug for Stage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Stage").finish_non_exhaustive()
    }
}

impl Stage {
    /// `open` finds the device, again for every song, so that it plays on the one that is there then.
    pub fn new(open: impl Fn() -> Result<Opened, Failure> + Send + Sync + 'static) -> Self {
        Self {
            open: Arc::new(open),
            now: Mutex::new(None),
        }
    }

    /// Start a song with its first bars, one line of JSON each. A song that still plays fades out.
    ///
    /// `tell` gets everything that happens, up to [`EngineEvent::Ended`].
    pub fn play(
        &self,
        number: u32,
        first: Vec<String>,
        tell: impl Fn(EngineEvent) + Send + Sync + 'static,
    ) {
        let (lines, waiting) = channel();
        let take = Take {
            number,
            lines,
            device: Slot::default(),
            fading: Arc::default(),
        };
        for line in first {
            // The other end is still in `waiting`.
            let _ = take.lines.send(line);
        }
        let (device, fading) = (Arc::clone(&take.device), Arc::clone(&take.fading));
        let tell: Tell = Arc::new(tell);
        let open = Arc::clone(&self.open);
        if let Some(before) = held(&self.now).replace(take) {
            before.fading.store(true, Ordering::Relaxed);
        }
        spawn(move || {
            let reason = perform(open(), waiting, device, fading, &tell);
            tell(EngineEvent::Ended { reason });
        });
    }

    /// Send more bars. Those of a song that does not play any more are dropped.
    pub fn send(&self, number: u32, lines: Vec<String>) {
        if let Some(take) = held(&self.now)
            .as_ref()
            .filter(|take| take.number == number)
        {
            for line in lines {
                // Nobody listens when the device is gone. The window hears of that by an event.
                let _ = take.lines.send(line);
            }
        }
    }

    /// Fade out and stop.
    pub fn stop(&self) {
        if let Some(take) = held(&self.now).take() {
            take.fading.store(true, Ordering::Relaxed);
        }
    }

    /// Stop at once, also while something is being worked out or read.
    pub fn silence(&self) {
        if let Some(take) = held(&self.now).take() {
            let mut device = held(&take.device);
            take.fading.store(true, Ordering::Relaxed);
            drop(device.take());
        }
    }
}

/// Play until there is nothing more to play. Returns why, if nobody asked for it.
fn perform(
    opened: Result<Opened, Failure>,
    waiting: Receiver<String>,
    device: Slot,
    fading: Arc<AtomicBool>,
    tell: &Tell,
) -> Option<String> {
    let passed = Arc::new(Mutex::new(VecDeque::from([BarLine::FIRST])));
    let mut bar_lines = LineWriter::new({
        let (passed, tell) = (Arc::clone(&passed), Arc::clone(tell));
        move |line: &str| {
            if let Ok(bar_line) = serde_json::from_str::<BarLine>(line) {
                tell(EngineEvent::Bar { bar: bar_line.bar });
                held(&passed).push_back(bar_line);
            }
        }
    });
    let mut problems = LineWriter::new({
        let tell = Arc::clone(tell);
        move |line: &str| tell(EngineEvent::Said { text: line.into() })
    });
    let was_asked = Arc::clone(&fading);
    let result = opened.and_then(|Opened { sample_rate, start }| {
        let held_device = Arc::clone(&device);
        let watched = Watched {
            device,
            fading,
            ends: None,
            passed,
            tell: Arc::clone(tell),
        };
        conduct(
            BufReader::new(Lines::new(waiting)),
            &mut bar_lines,
            &mut problems,
            sample_rate,
            load_sound,
            |player| {
                let started = start(player)?;
                let mut slot = held(&held_device);
                // Somebody may have asked for silence before there was a device.
                if !watched.fading.load(Ordering::Relaxed) {
                    *slot = Some(started);
                }
                drop(slot);
                Ok(watched)
            },
        )
    });
    let failure = result.map(drop).err()?.to_string();
    (!was_asked.load(Ordering::Relaxed)).then_some(failure)
}

/// Read a sound file for a song. Only from this computer: a song from somebody else could otherwise make it call another.
fn load_sound(path: &str, sample_rate: u32) -> Result<Sound, String> {
    if path.starts_with("//") || path.starts_with(r"\\") {
        return Err("it is on another computer. Copy the file to this one first".into());
    }
    let path = Path::new(path);
    if path.is_relative() {
        return Err(
            "sound files are found from the folder of the song. Save the song first".into(),
        );
    }
    load(path, sample_rate).map_err(|error| error.to_string())
}

// ── Following what is heard ──────────────────────────────────────────────────

/// A bar that is worked out, and the sample it starts at.
#[derive(Clone, Copy, Debug, Deserialize)]
struct BarLine {
    bar: u64,
    repeated: bool,
    line: u64,
    sample: u64,
}

impl BarLine {
    /// The engine only reports the lines between bars.
    const FIRST: Self = Self {
        bar: 0,
        repeated: false,
        line: 0,
        sample: 0,
    };
}

/// A device that is being played: tells which bar is heard, fades and stops.
struct Watched {
    device: Slot,
    fading: Arc<AtomicBool>,
    /// When it has faded out.
    ends: Option<Instant>,
    passed: Arc<Mutex<VecDeque<BarLine>>>,
    tell: Tell,
}

impl Watched {
    fn tell_heard(&self, heard: u64) {
        let mut passed = held(&self.passed);
        while let Some(BarLine {
            bar,
            repeated,
            line,
            ..
        }) = passed.pop_front_if(|bar_line| bar_line.sample < heard)
        {
            (self.tell)(EngineEvent::Heard {
                bar,
                repeated,
                line,
            });
        }
    }

    /// Whether it has been silent long enough to stop.
    fn has_faded(&mut self, device: &dyn Device) -> bool {
        if !self.fading.load(Ordering::Relaxed) {
            return false;
        }
        let ends = *self.ends.get_or_insert_with(|| {
            device.fade_out();
            Instant::now() + FADED
        });
        Instant::now() >= ends
    }
}

impl Output for Watched {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        let slot = Arc::clone(&self.device);
        let mut held = held(&slot);
        let device = held.as_mut().ok_or("stopped")?;
        self.tell_heard(device.heard());
        let problems = device.check()?;
        if self.has_faded(device.as_ref()) {
            return Err("stopped".into());
        }
        Ok(problems)
    }
}

impl Drop for Watched {
    fn drop(&mut self) {
        // Somebody may still hold the slot, and the sound has to end now.
        drop(held(&self.device).take());
    }
}

// ── Lines from and to a thread ───────────────────────────────────────────────

/// Lines from a channel, as a file would give them. It ends when nobody can send any more.
struct Lines {
    waiting: Receiver<String>,
    line: io::Cursor<Vec<u8>>,
}

impl Lines {
    fn new(waiting: Receiver<String>) -> Self {
        Self {
            waiting,
            line: io::Cursor::default(),
        }
    }
}

impl Read for Lines {
    fn read(&mut self, place: &mut [u8]) -> io::Result<usize> {
        let count = self.line.read(place)?;
        if count > 0 || place.is_empty() {
            return Ok(count);
        }
        let Ok(line) = self.waiting.recv() else {
            return Ok(0);
        };
        self.line = io::Cursor::new(format!("{line}\n").into_bytes());
        self.line.read(place)
    }
}

/// Gives every full line to a function.
struct LineWriter<F> {
    give: F,
    rest: Vec<u8>,
}

impl<F: FnMut(&str)> LineWriter<F> {
    fn new(give: F) -> Self {
        Self {
            give,
            rest: Vec::new(),
        }
    }
}

impl<F: FnMut(&str)> Write for LineWriter<F> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.rest.extend_from_slice(bytes);
        while let Some(end) = self.rest.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = self.rest.drain(..=end).collect();
            (self.give)(String::from_utf8_lossy(&line).trim_end());
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
