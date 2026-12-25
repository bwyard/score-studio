//! A bright upright piano, as in house: a struck string whose overtones are a little too high, and a knock.
//!
//! Its sound is a function of its age. Overtone n of a stiff string is at n √(1 + B n²) times the pitch and fades at a
//! pace of its own, first fast and then slowly, because its strings soon stop pushing the bridge together.

use super::harmonics::HIGHEST;
use super::line::{EVERY, Line};
use super::{Note, moved, white_noise};
use crate::convert::{approximate, narrow};
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::lfo_sine;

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

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piano {
    settings: PianoSettings,
    hz: f32,
    stiff: f32,
    /// Hz where the hammer starts to be too soft.
    hammer: f32,
    /// How often the string has gone around. It stays exact for as long as a note lasts.
    turns: f64,
    levels: [Line; OVERTONES],
    knock: Line,
    knocked: f32,
    seed: u32,
    age: u32,
    gate: u32,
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
            levels: [Line::at(0.0); OVERTONES],
            knock: Line::at(0.0),
            knocked: 0.0,
            seed: note.seed,
            age: 0,
            gate: note.gate,
        }
    }

    /// Seconds the lowest tone takes to fade. Lower strings ring longer.
    fn fades(&self) -> f32 {
        self.settings.length * (MIDDLE / self.hz).sqrt()
    }

    /// How loud everything is `seconds` after the hammer hit, when the key was let go at some moment.
    fn let_go(&self, sample_rate: f32) -> f32 {
        let since = approximate((self.age + EVERY).saturating_sub(self.gate)) / sample_rate;
        (-TO_SILENCE * since / self.settings.release).exp()
    }

    /// Work out how loud every overtone is after the next [`EVERY`] samples. Returns the loudest.
    fn look_ahead(&mut self, sample_rate: f32, hz: f32) -> f32 {
        let seconds = approximate(self.age + EVERY) / sample_rate;
        let let_go = self.let_go(sample_rate);
        let pace = TO_SILENCE / self.fades();
        let highest = HIGHEST * sample_rate;
        let mut loudest = 0.0_f32;
        for (line, n) in self.levels.iter_mut().zip(1_u8..) {
            let n = f32::from(n);
            let damped = pace * (1.0 + n * self.hz / DAMPED);
            let fast = (-damped * seconds).exp();
            let slow = (-damped * SLOWER * seconds).exp();
            let faded = (1.0 - AFTER) * fast + AFTER * slow;
            // One that is too high to be heard fades out before it comes back as a false lower one.
            let room = (5.0 * (1.0 - stretched(n, self.stiff) * hz / highest)).clamp(0.0, 1.0);
            let level = struck(n, self.hz, self.hammer) * faded * let_go * room;
            *line = line.towards(level);
            loudest = loudest.max(level);
        }
        let knock = KNOCK * (-TO_SILENCE * seconds / KNOCK_SECONDS).exp() * let_go;
        self.knock = self.knock.towards(knock * self.hammer / HAMMER);
        loudest.max(knock)
    }

    /// The next sample, or nothing when the note is over.
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<Frame> {
        let hz = moved(self.hz, motion.pitch);
        if self.age.is_multiple_of(EVERY) && self.look_ahead(sample_rate, hz) < 1e-4 {
            return None;
        }
        let mut sound = [0.0; 2];
        for (line, n) in self.levels.iter_mut().zip(1_u8..) {
            let level = line.now();
            *line = line.next();
            if level <= 1e-5 {
                continue;
            }
            let turns = self.turns * f64::from(stretched(f32::from(n), self.stiff));
            let tone = level * lfo_sine(narrow(turns.fract()));
            let side = if n.is_multiple_of(2) { SPREAD } else { -SPREAD };
            let [left, right] = sound;
            sound = [left + tone * (1.0 - side), right + tone * (1.0 + side)];
        }
        let (noise, seed) = white_noise(self.seed);
        self.seed = seed;
        self.knocked += KNOCK_BRIGHT * (noise - self.knocked);
        let knock = self.knocked * self.knock.now();
        self.knock = self.knock.next();
        self.turns += f64::from(hz / sample_rate);
        self.age = self.age.saturating_add(1);
        Some(sound.map(|side| VOLUME * (side + knock)))
    }
}
