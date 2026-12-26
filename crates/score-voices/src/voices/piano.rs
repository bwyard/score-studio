//! A bright upright piano, as in house: a struck string whose overtones are a little too high, and a knock.
//!
//! Its sound is a function of its age. Overtone n of a stiff string is at n √(1 + B n²) times the pitch and fades at a
//! pace of its own, first fast and then slowly, because its strings soon stop pushing the bridge together.

use super::harmonics::HIGHEST;
use super::line::EVERY;
use super::{Note, moved, white_noise};
use crate::convert::{approximate, narrow};
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::lfo_sine;
use std::f32::consts::TAU;

const OVERTONES: usize = 32;
/// The A below middle C, for which the numbers here are.
const MIDDLE: f32 = 220.0;
/// Fall to a thousandth, which is 60 dB.
const TO_SILENCE: f32 = 6.908;
/// How stiff the string is. Higher strings are stiffer for their length.
const STIFF: f32 = 0.000_35;
/// Where the hammer hits, as a share of the length. Overtones that rest there are missing.
const STRUCK: f32 = 0.123;
/// The hammer is about as soft as this many Hz.
const HAMMER: f32 = 4_500.0;
/// Overtones at this many Hz fade twice as fast as the pitch.
const DAMPED: f32 = 900.0;
/// How much is left when the fast part of the fade is over, and how much slower the rest goes.
const AFTER: f32 = 0.18;
const SLOWER: f32 = 0.3;
/// Seconds the knock takes to fall by 60 dB, how loud it is, and how much of the highs are in it.
const KNOCK_SECONDS: f32 = 0.04;
const KNOCK: f32 = 0.9;
const KNOCK_BRIGHT: f32 = 0.4;
/// How far the overtones are apart between left and right.
const SPREAD: f32 = 0.35;
/// Makes the loudest moment about as loud as that of the other instruments.
const VOLUME: f32 = 0.62;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PianoSettings {
    /// Seconds until the lowest tone of `MIDDLE` is 60 dB quieter in the fast part of its fade.
    pub length: f32,
    release: f32,
    /// How much brighter a hard note is.
    touch: f32,
}

impl PianoSettings {
    pub fn read(params: Params) -> Self {
        let envelope = params.group("envelope");
        Self {
            length: envelope.seconds("decay").unwrap_or(3.0).max(0.01),
            // Any faster is a click.
            release: envelope.seconds("release").unwrap_or(0.12).max(0.004),
            touch: params.number("touch", 0.0..=1.0).unwrap_or(0.5),
        }
    }
}

/// Samples that are worked out at once. A sine that turns by the same angle every time needs no sine for each of them.
const TOGETHER: usize = EVERY as usize;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piano {
    settings: PianoSettings,
    hz: f32,
    stiff: f32,
    /// Hz where the hammer starts to be too soft.
    hammer: f32,
    /// How often the string has gone around. It stays exact for as long as a note lasts.
    turns: f64,
    levels: [f32; OVERTONES],
    knock: f32,
    knocked: f32,
    ready: [Frame; TOGETHER],
    seed: u32,
    pub age: u32,
    pub gate: u32,
    /// Whether it goes on while it is bent too high to be heard, because a hand can bend it back.
    pub comes_back: bool,
}

/// How much higher overtone `n` of a string is than its pitch.
fn stretched(n: f32, stiff: f32) -> f32 {
    n * (1.0 + stiff * n * n).sqrt()
}

/// How loud overtone `n` is when the hammer leaves it.
fn struck(n: f32, hz: f32, hammer: f32) -> f32 {
    let place = lfo_sine((n * STRUCK / 2.0).fract()).abs();
    place / n.powf(0.6) * (-n * hz / hammer).exp()
}

/// The sine and the cosine of a number of turns.
fn turned(turns: f32) -> [f32; 2] {
    (turns * TAU).sin_cos().into()
}

impl Piano {
    pub fn start(settings: PianoSettings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(MIDDLE);
        let hammer = HAMMER * (hz / MIDDLE).sqrt() * note.velocity.powf(2.0 * settings.touch);
        Self {
            settings,
            hz,
            stiff: STIFF * (hz / MIDDLE).powf(1.3),
            hammer,
            turns: 0.0,
            levels: [0.0; OVERTONES],
            knock: 0.0,
            knocked: 0.0,
            ready: [[0.0; 2]; TOGETHER],
            seed: note.seed,
            age: 0,
            gate: note.gate,
            comes_back: false,
        }
    }

    /// How much is left after the key was let go, if it was, at the end of the next samples.
    fn let_go(&self, sample_rate: f32) -> f32 {
        let since = approximate((self.age + EVERY).saturating_sub(self.gate)) / sample_rate;
        (-TO_SILENCE * since / self.settings.release).exp()
    }

    /// Work out the next [`TOGETHER`] samples of the string at `hz`. Returns how loud its loudest overtone is at the end.
    fn ring(&mut self, sample_rate: f32, hz: f32, let_go: f32) -> f32 {
        let seconds = approximate(self.age + EVERY) / sample_rate;
        // Lower strings ring longer.
        let pace = TO_SILENCE / (self.settings.length * (MIDDLE / self.hz).sqrt());
        let highest = HIGHEST * sample_rate;
        let mut loudest = 0.0_f32;
        for (level, n) in self.levels.iter_mut().zip(1_u8..) {
            let odd = !n.is_multiple_of(2);
            let n = f32::from(n);
            let ratio = stretched(n, self.stiff);
            let damped = pace * (1.0 + n * self.hz / DAMPED);
            let fast = (-damped * seconds).exp();
            let slow = (-damped * SLOWER * seconds).exp();
            // One that is too high to be heard fades out before it comes back as a false lower one.
            let room = (5.0 * (1.0 - ratio * hz / highest)).clamp(0.0, 1.0);
            let whole =
                struck(n, self.hz, self.hammer) * ((1.0 - AFTER) * fast + AFTER * slow) * let_go;
            let next = whole * room;
            let before = std::mem::replace(level, next);
            loudest = loudest.max(if self.comes_back { whole } else { next });
            if before.max(next) <= 1e-5 {
                continue;
            }
            let change = (next - before) / approximate(EVERY);
            let [mut sine, mut cosine] = turned(narrow((self.turns * f64::from(ratio)).fract()));
            let [by_sine, by_cosine] = turned(hz * ratio / sample_rate);
            let aside = if odd { -SPREAD } else { SPREAD };
            let sides = [1.0 - aside, 1.0 + aside];
            let mut now = before;
            for frame in &mut self.ready {
                let tone = sine * now;
                *frame = [frame[0] + tone * sides[0], frame[1] + tone * sides[1]];
                [sine, cosine] = [
                    sine * by_cosine + cosine * by_sine,
                    cosine * by_cosine - sine * by_sine,
                ];
                now += change;
            }
        }
        self.turns += f64::from(hz / sample_rate) * f64::from(EVERY);
        loudest
    }

    /// Add the hammer to the next samples. Returns how loud it is at the end.
    fn hit(&mut self, sample_rate: f32, let_go: f32) -> f32 {
        let seconds = approximate(self.age + EVERY) / sample_rate;
        let next =
            KNOCK * self.hammer / HAMMER * (-TO_SILENCE * seconds / KNOCK_SECONDS).exp() * let_go;
        let change = (next - self.knock) / approximate(EVERY);
        for frame in &mut self.ready {
            let (noise, seed) = white_noise(self.seed);
            self.seed = seed;
            self.knocked += KNOCK_BRIGHT * (noise - self.knocked);
            *frame = frame.map(|side| VOLUME * (side + self.knocked * self.knock));
            self.knock += change;
        }
        next
    }

    /// The next sample, or nothing when the note is over.
    #[inline]
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<Frame> {
        let place = self.age as usize % TOGETHER;
        if place == 0 {
            self.ready = [[0.0; 2]; TOGETHER];
            let let_go = self.let_go(sample_rate);
            let string = self.ring(sample_rate, moved(self.hz, motion.pitch), let_go);
            if string.max(self.hit(sample_rate, let_go)) < 1e-4 {
                return None;
            }
        }
        self.age = self.age.saturating_add(1);
        self.ready.get(place).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Map;

    const NOTE: Note = Note {
        frequency: Some(3_520.0),
        bend: 1.0,
        gate: 48_000,
        velocity: 1.0,
        accent: false,
        slide: false,
        seed: 1,
        time: 0.0,
    };

    #[test]
    fn overtones_that_would_fold_back_are_silent() {
        let settings = PianoSettings::read(Params::new(&Map::new()));
        let mut piano = Piano::start(settings, NOTE);
        piano.ring(48_000.0, 3_520.0, 1.0);
        // Of a string this short the sixth is at 25.5 kHz.
        let [first, .., fifth, sixth] = *piano.levels.first_chunk::<6>().expect("six overtones");
        assert!(first > 0.1 && fifth > 0.0);
        assert_eq!(sixth, 0.0);
        assert!(piano.levels.iter().skip(5).all(|level| *level <= 0.0));
    }

    #[test]
    fn an_overtone_fades_out_over_the_last_fifth_below_the_highest() {
        let settings = PianoSettings::read(Params::new(&Map::new()));
        let highest = HIGHEST * 48_000.0;
        let [all, half, none] = [0.75, 0.9, 1.0].map(|share| {
            let mut piano = Piano::start(settings, NOTE);
            piano.ring(48_000.0, share * highest / stretched(1.0, piano.stiff), 1.0);
            piano.levels[0]
        });
        assert!((half / all - 0.5).abs() < 1e-3, "{half} of {all}");
        assert!(none < 1e-3 * all, "{none}");
    }

    #[test]
    fn the_first_overtone_is_more_to_the_left() {
        let settings = PianoSettings::read(Params::new(&Map::new()));
        let mut piano = Piano::start(settings, NOTE);
        // The second one is too high to be heard here.
        piano.ring(48_000.0, 12_000.0, 1.0);
        assert!(piano.levels[0] > 0.1 && piano.levels[1] <= 0.0);
        let [left, right] = [0, 1].map(|side| {
            let sound = piano.ready.iter().filter_map(|frame| frame.get(side));
            sound.map(|sample| sample.abs()).sum::<f32>()
        });
        let wanted = (1.0 + SPREAD) / (1.0 - SPREAD);
        assert!((left / right - wanted).abs() < 1e-3, "{left} and {right}");
    }

    #[test]
    fn what_is_left_after_the_fast_part_of_the_fade_goes_on_fading_slowly() {
        let settings = PianoSettings::read(Params::new(&Map::new()));
        let note = Note {
            frequency: Some(MIDDLE),
            ..NOTE
        };
        let [four, five] = [4, 5].map(|seconds| {
            let mut piano = Piano::start(settings, note);
            piano.age = seconds * 48_000 - EVERY;
            piano.ring(48_000.0, MIDDLE, 1.0);
            piano.levels[0]
        });
        let a_second = SLOWER * (1.0 + MIDDLE / DAMPED) / settings.length;
        let wanted = (-TO_SILENCE * a_second).exp();
        assert!((five / four - wanted).abs() < 1e-3, "{five} of {four}");
    }

    #[test]
    fn the_knock_fades_with_the_string_when_the_key_is_let_go() {
        let settings = PianoSettings::read(Params::new(&Map::new()));
        let [held, half] = [1.0, 0.5].map(|let_go| {
            let mut piano = Piano::start(settings, NOTE);
            piano.hit(48_000.0, let_go)
        });
        // Four octaves above the middle the hammer is four times as hard.
        let faded = (-TO_SILENCE * approximate(EVERY) / 48_000.0 / KNOCK_SECONDS).exp();
        assert!((held - 4.0 * KNOCK * faded).abs() < 1e-3, "{held}");
        assert!((half / held - 0.5).abs() < 1e-6, "{half} of {held}");
    }

    #[test]
    fn a_block_goes_on_where_the_one_before_it_stopped() {
        let settings = PianoSettings::read(Params::new(&Map::new()));
        let mut piano = Piano::start(settings, NOTE);
        let string: Vec<Frame> = (0..100)
            .flat_map(|_| {
                piano.ready = [[0.0; 2]; TOGETHER];
                piano.ring(48_000.0, 220.0, 1.0);
                piano.age += EVERY;
                piano.ready
            })
            .collect();
        // Of a curve this slow, three samples in a row are nearly on a line, also where two blocks meet.
        let bend = |at: usize| match string.get(at - 1..=at + 1) {
            Some([a, b, c]) => (a[0] - 2.0 * b[0] + c[0]).abs(),
            _ => 0.0,
        };
        let (inside, between): (Vec<usize>, Vec<usize>) =
            (100..1_590).partition(|n| (1..TOGETHER - 1).contains(&(n % TOGETHER)));
        let most = |places: Vec<usize>| places.into_iter().map(bend).fold(0.0, f32::max);
        assert!(most(between) < 1.2 * most(inside));
    }
}
