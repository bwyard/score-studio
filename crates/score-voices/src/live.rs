//! A note that is played by hand: it starts now, and nobody knows yet when it ends.

use crate::convert::whole;
use crate::instrument::Instrument;
use crate::motion::Motion;
use crate::sound::Frame;
use crate::voices::{Note, Voice};

mod notes;
pub use notes::LiveNotes;

/// Seconds in which a knob covers about two thirds of the way.
const TURNED: f32 = 0.02;
/// Seconds to cut a note off without a click.
const CUT: f32 = 0.003;
/// The furthest a pitch or filter moves, in octaves.
const MOST_OCTAVES: f32 = 20.0;
const MOST_TIMES: f32 = 4.0;
/// The loudest note of any instrument and key as usual is a bass-303 at 1.81, so none of them gets here.
const FULL: f32 = 1.85;
/// No note gets louder than this.
const MOST: f32 = 2.2;
/// Seconds after its last loud wave that a note is held back, which is longer than a wave of the lowest keys. So a held
/// tone is only turned down, and keeps its shape.
const HELD: f32 = 0.04;
/// Seconds in which it then comes about two thirds of the way back.
const FREED: f32 = 0.08;
/// The most that a filter resonates, in decibels, which is also the most that a setting asks for.
const RINGING: f32 = 30.0;
/// Seconds that even the shortest tap sounds before its key counts as let go.
const TAP: f32 = 0.02;
/// Samples between two looks at the clocks of a voice.
const TICK: u32 = 1_024;

/// What a finger does to a key.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Key {
    /// The pitch in Hz, from 1 to 20,000. Without one, a drum has its own pitch and other instruments their usual one.
    pub hz: Option<f32>,
    /// How hard it is hit, from 0 to 4, where 1 is as usual.
    pub velocity: f32,
    /// For what is a little different in every hit. The same seed gives the same note. Fitted sounds that start together
    /// cost least with a seed each, because then they do not all look for a place to go on from at the same moment.
    pub seed: u32,
}

impl Default for Key {
    fn default() -> Self {
        Self {
            hz: None,
            velocity: 1.0,
            seed: 0,
        }
    }
}

/// What can be turned while a note sounds. A setting that the instrument does not have does nothing. A value out of its
/// range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Knobs {
    /// Multiplies the level, from 0 to 4.
    pub level: f32,
    /// Semitones added to the pitch, up to 240 either way.
    pub pitch: f32,
    /// Octaves added to the frequency of the filter, up to 20 either way.
    pub filter: f32,
    /// Multiplies the resonance of the filter in decibels, from 0 to 4. A low-pass or high-pass filter stops at 30 decibels,
    /// which is 2.5 times the usual 12 of a bass-303.
    ///
    /// The level is not turned down for it, so a key near the filter screams and the others keep their weight. Only once
    /// the note itself gets too loud is all of it held back: a bass-303 at 2.2, as any note, and the others at about twice
    /// the level they usually have. The gain moves with the loudest waves and stands still for a held tone, which so keeps
    /// its shape. The same goes for a high resonance in the settings.
    pub resonance: f32,
    /// Multiplies how far one sine bends another, from 0 to 4.
    pub index: f32,
    /// Multiplies how far oscillators are out of tune, and the spread of rain, from 0 to 4.
    pub detune: f32,
    /// Multiplies how hard a drum is pressed, and the pressure of a bow or a breath, and the density of rain, from 0 to 4.
    pub drive: f32,
    /// Added to where a string is bowed, from -1 to 1. Down is towards the bridge.
    pub position: f32,
    /// Multiplies how much of the breath in a pipe is heard, from 0 to 4.
    pub air: f32,
    /// Seconds that a bar takes, from 0.05 to 600, for a sound that is fitted to bars.
    pub bar: f32,
}

impl Default for Knobs {
    fn default() -> Self {
        Self {
            level: 1.0,
            pitch: 0.0,
            filter: 0.0,
            resonance: 1.0,
            index: 1.0,
            detune: 1.0,
            drive: 1.0,
            position: 0.0,
            air: 1.0,
            bar: 2.0,
        }
    }
}

/// Kept within the range. What is not a number becomes `usual`.
fn within(value: f32, lowest: f32, highest: f32, usual: f32) -> f32 {
    if value.is_nan() {
        usual
    } else {
        value.clamp(lowest, highest)
    }
}

impl Knobs {
    fn motion(self, bend: f32, sample_rate: f32) -> Motion {
        let times = |value: f32| within(value, 0.0, MOST_TIMES, 1.0);
        let octaves = |value: f32| within(value, -MOST_OCTAVES, MOST_OCTAVES, 0.0).exp2();
        let bar = f64::from(within(self.bar, 0.05, 600.0, 2.0));
        Motion {
            level: times(self.level),
            pan: 0.0,
            pitch: octaves(self.pitch / 12.0) * bend,
            filter: octaves(self.filter),
            resonance: times(self.resonance),
            index: times(self.index),
            detune: times(self.detune),
            drive: times(self.drive),
            position: within(self.position, -1.0, 1.0, 0.0),
            air: times(self.air),
            tempo: 1.0 / (bar * f64::from(sample_rate)),
        }
    }
}

/// How many times its resonance a filter with so many decibels gets.
fn reined(times: f32, decibels: Option<f32>) -> f32 {
    match decibels {
        Some(own) if (own * times).abs() > RINGING => RINGING / own.abs(),
        _ => times,
    }
}

/// A peak above `full`, bent towards a little more than that.
fn bent(peak: f32, full: f32) -> f32 {
    let room = full * (MOST / FULL - 1.0);
    full + room - room * (-(peak - full) / room).exp()
}

/// The same as [`closer`] for a tempo, which is a very small number.
fn faster(now: f64, wanted: f64, share: f32) -> f64 {
    if (wanted - now).abs() <= wanted * 1e-6 {
        wanted
    } else {
        now + (wanted - now) * f64::from(share)
    }
}

/// One sample closer. Returns where it should be once steps get lost in rounding.
fn closer(now: f32, wanted: f32, share: f32) -> f32 {
    let step = (wanted - now) * share;
    if step.abs() <= now.abs() * f32::EPSILON || (wanted - now).abs() < 1e-6 {
        wanted
    } else {
        now + step
    }
}

/// Holds sound back that is too loud: it gives way at once, and comes back once its waves have been lower for a while.
#[derive(Clone, Copy, Debug)]
struct Reins {
    /// What is left of its level, 1 for all of it, and samples before it comes back.
    held: f32,
    held_for: f32,
}

impl Reins {
    const LOOSE: Self = Self {
        held: 1.0,
        held_for: 0.0,
    };

    /// How much of its level a sound keeps that wants to be as loud as `peak`.
    fn held_back(&mut self, peak: f32, full: f32, sample_rate: f32) -> f32 {
        let now = peak * self.held;
        if now > full {
            self.held = bent(peak, full).min(now) / peak;
            self.held_for = HELD * sample_rate;
        } else if self.held_for > 0.0 {
            self.held_for -= 1.0;
        } else if self.held < 1.0 {
            self.held = closer(self.held, 1.0, 1.0 / (FREED * sample_rate));
        }
        self.held
    }
}

/// One note, played by hand.
///
/// Nothing here allocates, and no value makes it panic, so all of it can run on an audio thread.
///
/// It can be cloned, for instance to hear what happens if it is let go now, but not copied by accident: a loop over
/// `&mut notes` reaches the notes themselves.
///
/// ```
/// use score_voices::{Instrument, Key, Knobs, LiveNote};
///
/// let synth = Instrument::named("synth", &[("filter.frequency", 800.0.into())])?;
/// let mut note = LiveNote::start(&synth, Key { hz: Some(220.0), ..Key::default() }, Knobs::default(), 48_000.0);
/// for _ in 0..4_800 {
///     let [_left, _right] = note.step();
/// }
/// note.turn(Knobs { filter: 2.0, ..Knobs::default() });
/// note.release();
/// while !note.is_over() {
///     note.step();
/// }
/// # Ok::<(), score_voices::Unknown>(())
/// ```
#[derive(Clone, Debug)]
pub struct LiveNote {
    voice: Option<Voice>,
    sample_rate: f32,
    knobs: Knobs,
    /// Where the pitch of the key is, next to that of the instrument.
    bend: f32,
    /// Decibels of its filter.
    decibels: Option<f32>,
    level: f32,
    /// The level at which its filter is held back, next to that of the note.
    ringing: f32,
    reins: Reins,
    now: Motion,
    wanted: Motion,
    is_turning: bool,
    /// Falls to 0 once it is cut off.
    left: f32,
    is_cut: bool,
    is_let_go: bool,
    /// Samples so far.
    sounded: u64,
    /// The fewest samples before it is let go.
    least: u64,
}

impl LiveNote {
    /// Press a key. It goes on until [`Self::release`], or until its sound has faded, as that of a drum or string does.
    ///
    /// The sample rate can be 1,000 to 192,000. One outside counts as the nearest of those, and what is not a number as the
    /// lowest, so a rate in kHz, such as 48.0, plays at the wrong pitch. The effects of `score-effects` go up to 768,000,
    /// but there the envelopes here would lose time. A sound file has to be at this rate already. What is
    /// made of noise changes its level with the rate: next to 48,000, `noise` is 5.6 dB quieter at 192,000, and
    /// `hihat808` 17 dB quieter at 22,050, because most of it is above what that rate can hold.
    #[must_use]
    pub fn start(instrument: &Instrument, key: Key, knobs: Knobs, sample_rate: f32) -> Self {
        let sample_rate = within(sample_rate, 1_000.0, 192_000.0, 1_000.0);
        let velocity = within(key.velocity, 0.0, MOST_TIMES, 1.0);
        let hz = key
            .hz
            .filter(|hz| !hz.is_nan())
            .map(|hz| hz.clamp(1.0, 20_000.0));
        let instrument = &instrument.kind;
        let (frequency, bend) = match instrument.own_pitch() {
            Some(own) => (None, hz.map_or(1.0, |hz| hz / own)),
            None => (hz, 1.0),
        };
        let now = knobs.motion(bend, sample_rate);
        let decibels = instrument.decibels();
        let now = Motion {
            resonance: reined(now.resonance, decibels),
            ..now
        };
        let note = Note {
            frequency,
            bend,
            gate: u32::MAX,
            velocity,
            accent: false,
            slide: false,
            seed: key.seed,
            time: 0.0,
        };
        let mut voice = instrument.start(note);
        if let Some(voice) = &mut voice {
            voice.play_by_hand(sample_rate, key.seed);
        }
        Self {
            voice,
            sample_rate,
            knobs,
            bend,
            decibels,
            level: velocity * instrument.default_gain(),
            ringing: instrument.ringing(),
            reins: Reins::LOOSE,
            now,
            wanted: now,
            is_turning: false,
            left: 1.0,
            is_cut: false,
            is_let_go: false,
            sounded: 0,
            least: u64::from(whole(f64::from(TAP * sample_rate))),
        }
    }

    /// Let the key go. A note always sounds for 20 ms first, or a tap that is shorter than one block of a sound card would
    /// be lost.
    ///
    /// A drum, and a sound file without `loop`, play on to their end, as on a drum machine. For a long file at a low pitch,
    /// or one that is fitted to many bars, that can take hours. [`Self::cut`] ends every note.
    pub fn release(&mut self) {
        self.is_let_go = true;
    }

    /// End it in 3 ms, whatever it plays: to make room for another note, or to stop a long sound.
    pub fn cut(&mut self) {
        self.is_cut = true;
    }

    /// Where the knobs are now. The sound glides there.
    pub fn turn(&mut self, knobs: Knobs) {
        if self.knobs != knobs {
            self.knobs = knobs;
            let wanted = knobs.motion(self.bend, self.sample_rate);
            self.wanted = Motion {
                resonance: reined(wanted.resonance, self.decibels),
                ..wanted
            };
            self.is_turning = true;
        }
    }

    /// True when nothing more is to be heard.
    #[must_use]
    pub fn is_over(&self) -> bool {
        self.voice.is_none()
    }

    /// The next frame. Silence once the note is over.
    ///
    /// Full level is 1, and one note can pass it: as usual a bass-303 gets to 1.6, or 1.8 while it is held at its full
    /// level, and a rimshot to 1.5. Harder hits and turned knobs get to 2.2 at most. Notes add up, so 24 that start together
    /// can reach about 20: put a limiter behind the sum, or play them with [`LiveNotes`], which holds it back.
    pub fn step(&mut self) -> Frame {
        if self.is_turning {
            self.move_on();
        }
        let Some(voice) = &mut self.voice else {
            return [0.0; 2];
        };
        if self.is_let_go && self.sounded >= self.least {
            voice.release();
        } else if self.sounded.is_multiple_of(u64::from(TICK)) {
            voice.hold(self.sample_rate);
        }
        if self.sounded.is_multiple_of(u64::from(TICK)) {
            voice.keep_time(self.sample_rate, TICK);
        }
        self.sounded += 1;
        let (frame, goes_on) = voice.advance(self.sample_rate, self.now);
        let level = self.level * self.now.level;
        let left = self.left;
        if self.is_cut {
            self.left -= 1.0 / (CUT * self.sample_rate);
        }
        let is_sound = frame.iter().all(|x| x.is_finite());
        if !goes_on || self.left <= 0.0 || !is_sound {
            self.voice = None;
        }
        if is_sound {
            let full = FULL.min(self.ringing * self.level * self.now.level);
            let peak = level * frame[0].abs().max(frame[1].abs());
            let held = self.reins.held_back(peak, full, self.sample_rate);
            frame.map(|x| x * level * held * left)
        } else {
            [0.0; 2]
        }
    }

    fn move_on(&mut self) {
        let share = 1.0 / (TURNED * self.sample_rate);
        let (now, wanted) = (self.now, self.wanted);
        self.now = Motion {
            level: closer(now.level, wanted.level, share),
            pan: 0.0,
            pitch: closer(now.pitch, wanted.pitch, share),
            filter: closer(now.filter, wanted.filter, share),
            resonance: closer(now.resonance, wanted.resonance, share),
            index: closer(now.index, wanted.index, share),
            detune: closer(now.detune, wanted.detune, share),
            drive: closer(now.drive, wanted.drive, share),
            position: closer(now.position, wanted.position, share),
            air: closer(now.air, wanted.air, share),
            tempo: faster(now.tempo, wanted.tempo, share),
        };
        self.is_turning = self.now != self.wanted;
    }
}

#[cfg(test)]
mod tests;
