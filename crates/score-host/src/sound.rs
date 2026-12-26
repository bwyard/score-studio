use crate::device::{Device, Opened};
use crate::messages::EngineEvent;
use crate::places::sound_path;
use score_device::{AHEAD, Failure, Output, conduct};
use score_engine::Sound as Recording;
use score_samples::load;
use serde::Deserialize;
use std::collections::VecDeque;
use std::fmt;
use std::io::{self, BufReader, Read, Write};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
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
    takes: Mutex<Takes>,
}

#[derive(Default)]
struct Takes {
    now: Option<Take>,
    /// Those that can still be heard while they fade out.
    fading: Vec<Sound>,
}

impl Takes {
    /// Let the song that plays fade out, from this moment.
    fn fade(&mut self) {
        self.fading.retain(Sound::is_held);
        if let Some(Take { sound, .. }) = self.now.take() {
            sound.end(|device| {
                if let Some(device) = device {
                    device.fade_out();
                }
            });
            self.fading.push(sound);
        }
    }

    fn silence(&mut self) {
        let now = self.now.take().map(|take| take.sound);
        for sound in self.fading.drain(..).chain(now) {
            sound.end(|device| drop(device.take()));
        }
    }
}

/// One song from Play to Stop.
struct Take {
    number: u32,
    lines: Sender<String>,
    sound: Sound,
}

/// The device of a song, where somebody who wants silence can take it away at any moment, also while the song reads a
/// file.
#[derive(Clone, Default)]
struct Sound {
    device: Arc<Mutex<Option<Box<dyn Device>>>>,
    /// Since when somebody wants it to end.
    ends: Arc<OnceLock<Instant>>,
}

impl Sound {
    /// Mark it as over, and do something with the device, if there is one yet.
    fn end(&self, act: impl FnOnce(&mut Option<Box<dyn Device>>)) {
        let mut device = held(&self.device);
        let _ = self.ends.set(Instant::now());
        act(&mut device);
    }

    fn is_ending(&self) -> bool {
        self.ends.get().is_some()
    }

    fn has_faded(&self) -> bool {
        self.ends
            .get()
            .is_some_and(|since| since.elapsed() >= FADED)
    }

    /// Whether the thread that plays it is still there.
    fn is_held(&self) -> bool {
        Arc::strong_count(&self.device) > 1
    }
}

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
            takes: Mutex::default(),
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
        for line in first {
            // The other end is still in `waiting`.
            let _ = lines.send(line);
        }
        let sound = Sound::default();
        let tell: Tell = Arc::new(tell);
        let open = Arc::clone(&self.open);
        let mut takes = held(&self.takes);
        takes.fade();
        takes.now = Some(Take {
            number,
            lines,
            sound: sound.clone(),
        });
        drop(takes);
        spawn(move || {
            let reason = perform(open(), waiting, sound, &tell);
            tell(EngineEvent::Ended { reason });
        });
    }

    /// Send more bars. Those of a song that does not play any more are dropped.
    pub fn send(&self, number: u32, lines: Vec<String>) {
        if let Some(take) = held(&self.takes)
            .now
            .as_ref()
            .filter(|take| take.number == number)
        {
            for line in lines {
                // Nobody listens when the device is gone. The window hears of that by an event.
                let _ = take.lines.send(line);
            }
        }
    }

    /// Fade out and stop. The fade begins now, also while something is being worked out or read.
    pub fn stop(&self) {
        held(&self.takes).fade();
    }

    /// Stop everything at once, also what is fading out.
    pub fn silence(&self) {
        held(&self.takes).silence();
    }
}

/// Play until there is nothing more to play. Returns why, if nobody asked for it.
fn perform(
    opened: Result<Opened, Failure>,
    waiting: Receiver<String>,
    sound: Sound,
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
    let asked = sound.clone();
    let result = opened.and_then(|Opened { sample_rate, start }| {
        let watched = Watched {
            sound,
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
                let mut device = held(&watched.sound.device);
                // Somebody may have asked for silence before there was a device.
                if !watched.sound.is_ending() {
                    *device = Some(started);
                }
                drop(device);
                Ok(watched)
            },
        )
    });
    let failure = result.map(drop).err()?.to_string();
    (!asked.is_ending()).then_some(failure)
}

/// Read a sound file for a song.
fn load_sound(path: &str, sample_rate: u32) -> Result<Recording, String> {
    load(&sound_path(path)?, sample_rate).map_err(|error| error.to_string())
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
    sound: Sound,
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
}

impl Output for Watched {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        let mut device = held(&self.sound.device);
        let device = device.as_mut().ok_or("stopped")?;
        self.tell_heard(device.heard());
        let problems = device.check()?;
        if self.sound.has_faded() {
            return Err("stopped".into());
        }
        Ok(problems)
    }
}

impl Drop for Watched {
    fn drop(&mut self) {
        // Somebody may still hold the slot, and the sound has to end now.
        drop(held(&self.sound.device).take());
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
