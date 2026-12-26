//! A note that is played by hand: it starts now, and nobody knows yet when it ends.

use crate::params::{Asked, Params};
use crate::voices::{Instrument, Note, Voice};
use crate::{Frame, Motion, Sound};
use serde_json::{Map, Value};
use std::fmt;

/// Seconds in which a knob covers about two thirds of the way.
const TURNED: f32 = 0.02;
/// Seconds to cut a note off without a click.
const CUT: f32 = 0.003;
/// The furthest a pitch or filter moves, in octaves.
const MOST_OCTAVES: f32 = 20.0;
const MOST_TIMES: f32 = 4.0;
/// Full level is 1. Only settings that are all at their end get here.
const LOUDEST: f32 = 16.0;

/// The value of a setting. The names are those of the song language.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Setting<'a> {
    /// `("decay", 0.4.into())`
    Number(f32),
    /// `("wave", "sine".into())`
    Word(&'a str),
    /// `("open", true.into())`
    Switch(bool),
}

impl From<f32> for Setting<'_> {
    fn from(number: f32) -> Self {
        Self::Number(number)
    }
}

impl<'a> From<&'a str> for Setting<'a> {
    fn from(word: &'a str) -> Self {
        Self::Word(word)
    }
}

impl From<bool> for Setting<'_> {
    fn from(is_on: bool) -> Self {
        Self::Switch(is_on)
    }
}

impl Setting<'_> {
    fn value(self) -> Value {
        match self {
            Self::Number(number) => number.into(),
            Self::Word(word) => word.into(),
            Self::Switch(is_on) => is_on.into(),
        }
    }
}

/// Why an instrument cannot be set up.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Unknown {
    /// There is none with this name that plays notes by itself.
    Instrument(String),
    /// This setting does nothing here, or not with this value.
    Setting(String),
}

impl fmt::Display for Unknown {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Instrument(name) => write!(f, "there is no instrument '{name}'"),
            Self::Setting(name) => write!(f, "'{name}' does nothing with this value"),
        }
    }
}

impl std::error::Error for Unknown {}

impl Instrument {
    /// An instrument of the song language. A setting inside a group has a dot in its name. May allocate, so call it
    /// away from the audio thread. The instrument itself can be copied there.
    ///
    /// ```
    /// use score_voices::{Instrument, Unknown};
    ///
    /// assert!(Instrument::named("piano", &[]).is_ok());
    /// assert!(Instrument::named("synth", &[("wave", "sine".into()), ("envelope.attack", 0.2.into())]).is_ok());
    /// assert_eq!(Instrument::named("piano", &[("wobble", 1.0.into())]), Err(Unknown::Setting("wobble".into())));
    /// ```
    pub fn named(name: &str, settings: &[(&str, Setting)]) -> Result<Self, Unknown> {
        Self::set(name, settings, None)
    }

    /// An instrument that plays a sound, at its own speed for a C4.
    pub fn of_sound(sound: Sound, settings: &[(&str, Setting)]) -> Result<Self, Unknown> {
        Self::set("sample", settings, Some(sound))
    }

    fn set(
        name: &str,
        settings: &[(&str, Setting)],
        sound: Option<Sound>,
    ) -> Result<Self, Unknown> {
        let unknown = || Unknown::Instrument(name.into());
        let mut values = Map::new();
        for (path, setting) in settings {
            let value = setting.value();
            match path.split_once('.') {
                None => {
                    values.insert((*path).into(), value);
                }
                Some((group, name)) => {
                    let group = values
                        .entry(group)
                        .or_insert_with(|| Value::Object(Map::new()));
                    if let Value::Object(group) = group {
                        group.insert(name.into(), value);
                    }
                }
            }
        }
        let asked = Asked::default();
        let instrument = Self::read(name, Params::noting(&values, &asked), |_| {
            sound.ok_or(crate::Missing::Instrument)
        })
        .ok()
        .filter(|instrument| *instrument != Self::Bus)
        .ok_or_else(unknown)?;
        let asked = asked.into_inner();
        match settings.iter().find(|(path, _)| !asked.contains(*path)) {
            Some((path, _)) => Err(Unknown::Setting((*path).into())),
            None => Ok(instrument),
        }
    }
}

/// What a finger does to a key.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Key {
    /// The pitch in Hz, from 1 to 20,000. Without one, a drum has its own pitch and other instruments their usual one.
    pub hz: Option<f32>,
    /// How hard it is hit, from 0 to 4, where 1 is as usual.
    pub velocity: f32,
    /// For what is a little different in every hit. The same seed gives the same note.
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
    /// Multiplies the resonance of the filter in decibels, from 0 to 4.
    pub resonance: f32,
    /// Multiplies how far one sine bends another, from 0 to 4.
    pub index: f32,
    /// Multiplies how far oscillators are out of tune, from 0 to 4.
    pub detune: f32,
    /// Multiplies how hard a drum is pressed, and the pressure of a bow or a breath, from 0 to 4.
    pub drive: f32,
    /// Added to where a string is bowed, from -1 to 1. Down is towards the bridge.
    pub position: f32,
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
            tempo: 1.0 / (bar * f64::from(sample_rate)),
        }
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

/// One note, played by hand.
///
/// Nothing here allocates, and no value makes it panic, so all of it can run on an audio thread.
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
#[derive(Clone, Copy, Debug)]
pub struct LiveNote {
    voice: Option<Voice>,
    sample_rate: f32,
    knobs: Knobs,
    /// Where the pitch of the key is, next to that of the instrument.
    bend: f32,
    level: f32,
    now: Motion,
    wanted: Motion,
    is_turning: bool,
    /// Falls to 0 once it is cut off.
    left: f32,
    is_cut: bool,
}

impl LiveNote {
    /// Press a key. It goes on until [`Self::release`], or until its sound has faded, as that of a drum or string does.
    #[must_use]
    pub fn start(instrument: &Instrument, key: Key, knobs: Knobs, sample_rate: f32) -> Self {
        let sample_rate = within(sample_rate, 1_000.0, 768_000.0, 48_000.0);
        let velocity = within(key.velocity, 0.0, MOST_TIMES, 1.0);
        let hz = key
            .hz
            .filter(|hz| !hz.is_nan())
            .map(|hz| hz.clamp(1.0, 20_000.0));
        let (frequency, bend) = match instrument.own_pitch() {
            Some(own) => (None, hz.map_or(1.0, |hz| hz / own)),
            None => (hz, 1.0),
        };
        let now = knobs.motion(bend, sample_rate);
        // A sound file plays to its end, unless it goes round.
        let is_whole = matches!(instrument, Instrument::Sample(_)) && !instrument.never_stops();
        let note = Note {
            frequency,
            bend,
            gate: if is_whole { 0 } else { u32::MAX },
            velocity,
            accent: false,
            slide: false,
            seed: key.seed,
            time: 0.0,
        };
        Self {
            voice: instrument.start(note),
            sample_rate,
            knobs,
            bend,
            level: velocity * instrument.default_gain(),
            now,
            wanted: now,
            is_turning: false,
            left: 1.0,
            is_cut: false,
        }
    }

    /// Let the key go. A drum, and a sound that does not go round, play on to their end.
    pub fn release(&mut self) {
        if let Some(voice) = &mut self.voice {
            voice.release();
        }
    }

    /// End it in 3 ms, to make room for another note.
    pub fn cut(&mut self) {
        self.is_cut = true;
    }

    /// Where the knobs are now. The sound glides there.
    pub fn turn(&mut self, knobs: Knobs) {
        if self.knobs != knobs {
            self.knobs = knobs;
            self.wanted = knobs.motion(self.bend, self.sample_rate);
            self.is_turning = true;
        }
    }

    /// True when nothing more is to be heard.
    #[must_use]
    pub fn is_over(&self) -> bool {
        self.voice.is_none()
    }

    /// The next frame. Silence once the note is over.
    pub fn step(&mut self) -> Frame {
        if self.is_turning {
            self.move_on();
        }
        let Some(voice) = &mut self.voice else {
            return [0.0; 2];
        };
        let (frame, goes_on) = voice.advance(self.sample_rate, self.now);
        let level = self.level * self.now.level * self.left;
        if self.is_cut {
            self.left -= 1.0 / (CUT * self.sample_rate);
        }
        let is_sound = frame.iter().all(|x| x.is_finite());
        if !goes_on || self.left <= 0.0 || !is_sound {
            self.voice = None;
        }
        if is_sound {
            frame.map(|x| (x * level).clamp(-LOUDEST, LOUDEST))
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
            tempo: wanted.tempo,
        };
        self.is_turning = self.now != self.wanted;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    const RATE: f32 = 48_000.0;

    type Settings<'a> = &'a [(&'a str, Setting<'a>)];

    fn tone() -> Sound {
        Sound::new(
            (0..4_800_u16)
                .map(|n| [(f32::from(n) * 0.05).sin() * 0.5; 2])
                .collect(),
        )
    }

    /// Every instrument that plays notes.
    fn all() -> Vec<(String, Instrument)> {
        let names: BTreeMap<String, f32> =
            serde_json::from_str(include_str!("../../../fixtures/gains.json")).expect("names");
        names
            .into_keys()
            .filter(|name| name != "bus")
            .map(|name| {
                let instrument = if name == "sample" {
                    Instrument::of_sound(tone(), &[("loop", true.into())])
                } else {
                    Instrument::named(&name, &[])
                };
                let instrument = instrument.unwrap_or_else(|error| panic!("{name}: {error}"));
                (name, instrument)
            })
            .collect()
    }

    fn a3(instrument: &Instrument) -> LiveNote {
        let key = Key {
            hz: Some(220.0),
            ..Key::default()
        };
        LiveNote::start(instrument, key, Knobs::default(), RATE)
    }

    fn heard(note: &mut LiveNote, samples: u32) -> Vec<Frame> {
        (0..samples).map(|_| note.step()).collect()
    }

    fn loudest(frames: &[Frame]) -> f32 {
        frames
            .iter()
            .flatten()
            .fold(0.0, |most, x| most.max(x.abs()))
    }

    #[test]
    fn every_instrument_sounds_and_ends_after_its_key_is_let_go() {
        for (name, instrument) in all() {
            let mut note = a3(&instrument);
            assert!(loudest(&heard(&mut note, 4_800)) > 0.01, "{name}");
            note.release();
            let samples = (0..20 * 48_000).take_while(|_| {
                note.step();
                !note.is_over()
            });
            let seconds = samples.count() / 48_000;
            assert!(seconds < 15, "{name} goes on for {seconds} s");
            assert_eq!(note.step(), [0.0; 2], "{name}");
        }
    }

    #[test]
    fn a_key_can_be_held_for_as_long_as_one_likes_and_then_let_go() {
        for name in ["hammond", "supersaw", "trumpet", "sax", "noise", "theremin"] {
            let mut note = a3(&Instrument::named(name, &[]).expect(name));
            let held = heard(&mut note, 5 * 48_000);
            assert!(loudest(&held[4 * 48_000..]) > 0.01, "{name} while held");
            note.release();
            let after = heard(&mut note, 48_000);
            assert!(loudest(&after[43_200..]) < 0.01, "{name} after");
        }
    }

    /// A string is damped when its key is let go. Its level then falls from where it is, without a jump.
    #[test]
    fn letting_go_of_a_string_damps_it_from_where_it_is() {
        for name in ["piano", "guitar", "rhodes"] {
            let mut held = a3(&Instrument::named(name, &[]).expect(name));
            heard(&mut held, 24_000);
            let mut free = held;
            free.release();
            let (held, free) = (heard(&mut held, 48_000), heard(&mut free, 48_000));
            let apart = |n: usize| (held[n][0] - free[n][0]).abs();
            assert!(
                apart(0) < 0.01 * loudest(&held),
                "{name} jumps by {}",
                apart(0)
            );
            assert!(
                loudest(&free[24_000..]) < 0.3 * loudest(&held[24_000..]),
                "{name}"
            );
        }
    }

    #[test]
    fn a_note_let_go_after_some_time_is_the_same_as_one_that_was_that_long_from_the_start() {
        for (name, instrument) in all().into_iter().filter(|(name, _)| name != "sample") {
            let mut live = a3(&instrument);
            let mut voice = {
                let own = instrument.own_pitch();
                let note = Note {
                    frequency: own.is_none().then_some(220.0),
                    bend: own.map_or(1.0, |own| 220.0 / own),
                    gate: 9_600,
                    velocity: 1.0,
                    accent: false,
                    slide: false,
                    seed: 0,
                    time: 0.0,
                };
                (instrument.start(note).expect("a voice"), note.bend)
            };
            let gain = instrument.default_gain();
            let motion = Motion {
                pitch: voice.1,
                tempo: live.now.tempo,
                ..Motion::STILL
            };
            for n in 0..14_400 {
                if n == 9_600 {
                    live.release();
                }
                let (frame, goes_on) = voice.0.advance(RATE, motion);
                assert_eq!(live.step(), frame.map(|x| x * gain), "{name} at {n}");
                if !goes_on {
                    break;
                }
            }
        }
    }

    #[test]
    fn a_turned_knob_is_heard_and_does_not_click() {
        let still = Knobs::default();
        let dark = &[
            ("wave", "sawtooth".into()),
            ("filter.frequency", 400.0.into()),
        ];
        let cases: [(&str, Settings, Knobs); 6] = [
            (
                "synth",
                dark,
                Knobs {
                    filter: 3.0,
                    ..still
                },
            ),
            (
                "synth",
                dark,
                Knobs {
                    resonance: 4.0,
                    ..still
                },
            ),
            (
                "supersaw",
                &[],
                Knobs {
                    detune: 3.0,
                    ..still
                },
            ),
            (
                "fmsynth",
                &[("envelope.sustain", 1.0.into())],
                Knobs {
                    index: 3.0,
                    ..still
                },
            ),
            (
                "hammond",
                &[],
                Knobs {
                    level: 0.2,
                    ..still
                },
            ),
            (
                "hammond",
                &[],
                Knobs {
                    pitch: 7.0,
                    ..still
                },
            ),
        ];
        for (name, settings, turned) in cases {
            let instrument = Instrument::named(name, settings).expect(name);
            let mut note = a3(&instrument);
            heard(&mut note, 48_000);
            let mut other = note;
            other.turn(turned);
            let before = heard(&mut note, 24_000);
            let after = heard(&mut other, 24_000);
            assert!(
                before[12_000..] != after[12_000..],
                "{turned:?} is not heard"
            );
            let jump = |frames: &[Frame]| {
                frames
                    .windows(2)
                    .fold(0.0_f32, |most, two| most.max((two[1][0] - two[0][0]).abs()))
            };
            // The first millisecond is no rougher than the sound is before or becomes.
            let usual = jump(&before).max(jump(&after[12_000..]));
            assert!(jump(&after[..48]) <= 1.1 * usual, "{name} {turned:?}");
        }
    }

    #[test]
    fn a_knob_arrives() {
        let instrument = Instrument::named("synth", &[]).expect("a synth");
        let knobs = Knobs {
            level: 0.1,
            pitch: 200.0,
            filter: 19.0,
            resonance: 3.9,
            index: 0.0,
            detune: 4.0,
            drive: 0.3,
            position: -0.5,
            bar: 1.0,
        };
        let mut note = a3(&instrument);
        note.turn(knobs);
        heard(&mut note, 48_000);
        assert!(!note.is_turning);
        assert_eq!(note.now, note.wanted);
    }

    #[test]
    fn a_note_that_is_cut_off_is_gone_in_3_ms() {
        for (name, instrument) in all() {
            let mut note = a3(&instrument);
            heard(&mut note, 2_000);
            note.cut();
            heard(&mut note, 146);
            assert!(note.is_over(), "{name}");
        }
    }

    #[test]
    fn a_harder_hit_is_louder_and_a_drum_follows_the_key() {
        let kick = Instrument::named("kick909", &[]).expect("a kick");
        let hit = |key: Key| {
            heard(
                &mut LiveNote::start(&kick, key, Knobs::default(), RATE),
                9_600,
            )
        };
        let usual = hit(Key::default());
        let soft = hit(Key {
            velocity: 0.5,
            ..Key::default()
        });
        assert!((loudest(&soft) - 0.5 * loudest(&usual)).abs() < 1e-3);
        let own = kick.own_pitch();
        assert_eq!(
            hit(Key {
                hz: own,
                ..Key::default()
            }),
            usual
        );
        assert_ne!(
            hit(Key {
                hz: own.map(|hz| 2.0 * hz),
                ..Key::default()
            }),
            usual
        );
    }

    #[test]
    fn a_sound_plays_to_its_end_and_one_that_goes_round_until_it_is_let_go() {
        let whole = Instrument::of_sound(tone(), &[]).expect("a sound");
        let mut note = LiveNote::start(&whole, Key::default(), Knobs::default(), RATE);
        note.release();
        heard(&mut note, 4_000);
        assert!(!note.is_over());
        heard(&mut note, 1_000);
        assert!(note.is_over());
        let round = Instrument::of_sound(tone(), &[("loop", true.into())]).expect("a sound");
        let mut note = LiveNote::start(&round, Key::default(), Knobs::default(), RATE);
        assert!(loudest(&heard(&mut note, 48_000)[40_000..]) > 0.1);
        note.release();
        heard(&mut note, 480);
        assert!(note.is_over());
    }

    #[test]
    fn what_does_not_exist_is_named() {
        let instrument = |name: &str| Err(Unknown::Instrument(name.into()));
        for name in ["bus", "sample", "banjo"] {
            assert_eq!(Instrument::named(name, &[]), instrument(name));
        }
        for (path, setting) in [
            ("wave", Setting::Word("round")),
            ("envelope.wave", Setting::Number(1.0)),
            ("frequency", Setting::Number(f32::NAN)),
        ] {
            assert_eq!(
                Instrument::named("synth", &[(path, setting)]),
                Err(Unknown::Setting(path.into()))
            );
        }
        assert_eq!(
            Unknown::Setting("wobble".into()).to_string(),
            "'wobble' does nothing with this value"
        );
        assert_eq!(
            Unknown::Instrument("banjo".into()).to_string(),
            "there is no instrument 'banjo'"
        );
    }

    #[test]
    fn wild_values_do_no_harm() {
        for (name, instrument) in all() {
            for wild in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, -1.0, 0.0, 1e30] {
                let knobs = Knobs {
                    level: wild,
                    pitch: wild,
                    filter: wild,
                    resonance: wild,
                    index: wild,
                    detune: wild,
                    drive: wild,
                    position: wild,
                    bar: wild,
                };
                let key = Key {
                    hz: Some(wild),
                    velocity: wild,
                    seed: u32::MAX,
                };
                for (knobs, rate) in [(knobs, RATE), (Knobs::default(), wild)] {
                    let mut note = LiveNote::start(&instrument, key, knobs, rate);
                    let mut frames = heard(&mut note, 400);
                    note.turn(Knobs::default());
                    frames.extend(heard(&mut note, 400));
                    note.turn(knobs);
                    note.release();
                    frames.extend(heard(&mut note, 400));
                    let most = loudest(&frames);
                    assert!(
                        frames.iter().flatten().all(|x| x.is_finite()) && most <= LOUDEST,
                        "{name} with {wild}: {most}"
                    );
                }
            }
        }
    }
}
