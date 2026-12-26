use super::Note;
use super::strike::{CURVED, fall};
use crate::convert::{approximate, narrow};
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::{Frame, Sound};
use crate::stretch::{Pace, Stretch, Tape};

/// Seconds a sample that is let go takes to fall silent.
const FADE: f32 = 0.005;
/// Seconds it takes to reach a level of `sustain`, when the song does not say.
const DECAY: f32 = 0.1;
/// Bars.
const SHORTEST_FIT: f32 = 1.0 / 16.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SampleSettings {
    tape: Tape,
    rate: f64,
    /// The bars it lasts, at every tempo.
    fit: Option<f64>,
    /// Whether tempo and pitch move on their own.
    key_lock: bool,
    attack: f32,
    /// The level it falls to, and how long that takes.
    falls: Option<(f32, f32)>,
    release: Option<f32>,
}

impl SampleSettings {
    pub fn read(params: Params, sound: Sound) -> Self {
        let decay = params.seconds("decay");
        let sustain = params.number("sustain", 0.0..=1.0);
        let fit = params.number("fit", SHORTEST_FIT..=1_024.0).map(f64::from);
        Self {
            tape: Tape {
                sound,
                looped: params.flag("loop"),
            },
            rate: f64::from(params.number("rate", 0.01..=100.0).unwrap_or(1.0)),
            fit,
            key_lock: params.choice("keyLock").unwrap_or(fit.is_some()),
            attack: params.seconds("attack").unwrap_or(0.0),
            falls: (decay.is_some() || sustain.is_some())
                .then(|| (sustain.unwrap_or(0.0), decay.unwrap_or(DECAY))),
            release: params.seconds("release"),
        }
    }
}

/// A sound file. A higher pitch plays it faster, as a record does, unless its key is locked.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sample {
    settings: SampleSettings,
    pub age: u32,
    place: Stretch,
    /// Samples until it is let go. `None` plays to the end.
    gate: Option<u32>,
}

impl Sample {
    pub fn start(settings: SampleSettings, note: Note) -> Self {
        Self {
            settings,
            age: 0,
            place: Stretch::START,
            gate: (note.gate > 0).then_some(note.gate),
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (Frame, Option<Self>) {
        let settings = self.settings;
        let tape = settings.tape;
        let position = self.place.wanted();
        let pace = settings.pace(motion);
        let speed = pace.tempo;
        let age = approximate(self.age) / sample_rate;
        let length = tape.length();
        let seconds = |frames: f64| narrow(frames / speed) / sample_rate;
        let let_go = self
            .let_go(sample_rate)
            .min(settings.closing(seconds(length - position), seconds(length)));
        let over = length == 0.0
            || let_go <= 0.0
            || settings.is_gone(age)
            || (!tape.looped && position >= length);
        if over {
            return ([0.0; 2], None);
        }
        let (frame, next) = if settings.key_lock {
            self.place.step(tape, pace, f64::from(sample_rate))
        } else {
            (tape.at(position), self.place.along(speed))
        };
        let next = Self {
            age: self.age.saturating_add(1),
            place: next,
            ..self
        };
        let level = let_go * settings.level(age);
        (frame.map(|x| x * level), Some(next))
    }

    /// Look for places to go on from only so often, in samples, and a part of the most that it can be early.
    pub fn look_less(&mut self, pause: u32, part: f64) {
        self.place = self.place.with_pause(pause).with_early(part);
    }

    pub fn is_let_go(&self) -> bool {
        self.gate.is_some_and(|gate| gate <= self.age)
    }

    /// Let it go now, if it goes round.
    pub fn release(&mut self) {
        if self.settings.is_looped() {
            self.gate = Some(self.gate.map_or(self.age, |gate| gate.min(self.age)));
        }
    }

    /// Its level once it is let go, after its length.
    fn let_go(&self, sample_rate: f32) -> f32 {
        let Some(over) = self.gate.and_then(|gate| self.age.checked_sub(gate)) else {
            return 1.0;
        };
        let seconds = self.settings.release.unwrap_or(FADE).max(1e-4);
        1.0 - approximate(over) / (seconds * sample_rate)
    }
}

impl SampleSettings {
    pub fn is_looped(&self) -> bool {
        self.tape.looped
    }

    fn pace(&self, motion: Motion) -> Pace {
        let pitch = f64::from(motion.pitch);
        let usual = self
            .fit
            .map_or(1.0, |bars| self.tape.length() * motion.tempo / bars);
        let tempo = self.rate * usual;
        if self.key_lock {
            Pace { tempo, pitch }
        } else {
            Pace {
                tempo: tempo * pitch,
                pitch: tempo * pitch,
            }
        }
    }

    /// Its level towards the end of the sound, `left` seconds from now and `whole` from the start.
    fn closing(&self, left: f32, whole: f32) -> f32 {
        match self.release.map(|seconds| seconds.min(whole)) {
            Some(seconds) if !self.tape.looped && left < seconds => left / seconds,
            _ => 1.0,
        }
    }

    /// Its level at an age in seconds, while it is held.
    fn level(&self, age: f32) -> f32 {
        let rise = if age < self.attack {
            age / self.attack
        } else {
            1.0
        };
        self.falls.map_or(rise, |(level, seconds)| {
            rise * fall(1.0, level, seconds, CURVED, age - self.attack)
        })
    }

    /// Whether it has fallen silent for good.
    fn is_gone(&self, age: f32) -> bool {
        self.falls
            .is_some_and(|(level, seconds)| level <= 0.0 && age >= self.attack + seconds)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    const RATE: f32 = 1_000.0;

    fn heard(sound: Vec<Frame>, params: &Value, gate: u32, steps: usize) -> Vec<Frame> {
        let settings = SampleSettings::read(
            Params::new(params.as_object().expect("an object of settings")),
            Sound::new(sound),
        );
        let note = Note {
            frequency: None,
            bend: 1.0,
            gate,
            velocity: 1.0,
            accent: false,
            slide: false,
            seed: 0,
            time: 0.0,
        };
        let mut voice = Some(Sample::start(settings, note));
        (0..steps)
            .map_while(|_| {
                let (frame, next) = voice?.step(RATE, Motion::STILL);
                voice = next;
                next.map(|_| frame)
            })
            .collect()
    }

    /// Rises by 1/64 a frame, which `f32` holds exactly.
    fn ramp(length: u16) -> Vec<Frame> {
        (0..length)
            .map(|n| [f32::from(n) / 64.0, -f32::from(n) / 64.0])
            .collect()
    }

    #[test]
    fn plays_a_sound_exactly_and_ends_with_it() {
        assert_eq!(heard(ramp(50), &json!({}), 0, 100), ramp(50));
    }

    #[test]
    fn a_rate_moves_through_the_sound_faster_or_slower() {
        let fast = heard(ramp(50), &json!({ "rate": 2 }), 0, 100);
        assert_eq!(
            (fast.len(), fast.get(10)),
            (25, Some(&[20.0 / 64.0, -20.0 / 64.0]))
        );
        let slow = heard(ramp(50), &json!({ "rate": 0.5 }), 0, 200);
        assert_eq!(slow.len(), 100);
        for (n, [left, right]) in (0_u16..).zip(slow).skip(2).take(90) {
            assert!((left - f32::from(n) / 128.0).abs() < 1e-6 && (left + right).abs() < 1e-6);
        }
    }

    #[test]
    fn between_frames_it_follows_the_wave() {
        let wave = |t: f32| (t * 0.3).sin();
        let sound = (0_u8..100).map(|n| [wave(f32::from(n)); 2]).collect();
        let slow = heard(sound, &json!({ "rate": 0.25 }), 0, 380);
        for (n, [left, _]) in (0_u16..).zip(slow).skip(8) {
            let expected = wave(f32::from(n) / 4.0);
            assert!((left - expected).abs() < 0.002, "{left} at {n}");
        }
    }

    #[test]
    fn a_loop_repeats_without_a_seam_until_it_is_let_go() {
        let period = |n: u16| (f32::from(n) * std::f32::consts::TAU / 40.0).sin();
        let sound: Vec<Frame> = (0..40).map(|n| [period(n); 2]).collect();
        let looped = heard(sound, &json!({ "loop": true, "rate": 1.5 }), 200, 1_000);
        for (n, [left, _]) in (0_u16..).zip(&looped).take(200) {
            let expected = (f32::from(n) * 1.5 * std::f32::consts::TAU / 40.0).sin();
            assert!((left - expected).abs() < 0.01, "{left} at {n}");
        }
        assert!((204..=206).contains(&looped.len()), "{}", looped.len());
    }

    #[test]
    fn a_length_cuts_a_sound_short_with_a_fade() {
        let short = heard(vec![[1.0; 2]; 500], &json!({}), 100, 500);
        assert_eq!(short.get(100), Some(&[1.0; 2]));
        assert!((short.get(102).expect("a fade")[0] - 0.6).abs() < 1e-5);
        assert_eq!(short.len(), 105);
    }

    #[test]
    fn a_sound_that_has_faded_away_is_over() {
        let faded = |params: Value| heard(vec![[1.0; 2]; 500], &params, 0, 500).len();
        assert!((100..=102).contains(&faded(json!({ "decay": 0.1 }))));
        assert_eq!(faded(json!({ "decay": 0.1, "sustain": 0.5 })), 500);
    }

    #[test]
    fn an_empty_sound_is_over_at_once() {
        assert_eq!(
            heard(vec![], &json!({ "loop": true }), 10, 10),
            Vec::<Frame>::new()
        );
    }
}
