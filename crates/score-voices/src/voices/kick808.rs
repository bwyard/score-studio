use super::strike::Strike;
use super::tuned;
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};

/// How much of the way the pitch has left after a third of its fall, as `exp(-3)` at the end.
const FALLS: f32 = 3.0;

/// The defaults are fitted to a recording of the machine.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick808Settings {
    start_hz: f32,
    pub end_hz: f32,
    pitch_fall: f32,
    body: Strike,
    /// How hard the sine is pressed against its limits. 0 is the plain sine of an 808.
    drive: f32,
}

impl Kick808Settings {
    pub fn machine(params: Params) -> Self {
        Self::read(params, 70.0, 49.6, 0.1, 1.4, 6.5, 0.0)
    }

    /// A kick through a distortion that is far too loud for it, so its tail is a tone of its own.
    pub fn hardstyle(params: Params) -> Self {
        Self::read(params, 420.0, 52.0, 0.12, 0.42, 2.0, 5.0)
    }

    pub fn hardcore(params: Params) -> Self {
        Self::read(params, 900.0, 58.0, 0.09, 0.32, 1.5, 14.0)
    }

    fn read(
        params: Params,
        start: f32,
        end: f32,
        fall: f32,
        length: f32,
        bend: f32,
        drive: f32,
    ) -> Self {
        Self {
            start_hz: params.number("startFreq", 0.0..=20_000.0).unwrap_or(start),
            end_hz: params.number("endFreq", 0.0..=20_000.0).unwrap_or(end),
            pitch_fall: params.seconds("pitchFall").unwrap_or(fall),
            body: Strike {
                attack: 0.0005,
                hold: 0.0,
                length: params.seconds("decay").unwrap_or(length),
                bend,
            },
            drive: params.number("drive", 0.0..=50.0).unwrap_or(drive),
        }
    }
}

/// Pressed after the fade, so it stays loud for longer and cleans up at the end. Less than 1 is on the way to the plain
/// sine.
pub fn pressed(sine: f32, level: f32, drive: f32) -> f32 {
    if drive >= 1.0 {
        (sine * level * drive).tanh() * level.sqrt()
    } else if drive > 0.0 {
        (sine * level * drive).tanh() / drive * level.powf(0.5 * drive)
    } else {
        sine * level
    }
}

/// A sine that falls in pitch and rings.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick808 {
    settings: Kick808Settings,
    age: u32,
    phase: f32,
}

impl Kick808 {
    pub fn start(settings: Kick808Settings) -> Self {
        Self {
            settings,
            age: 0,
            phase: 0.0,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let age = approximate(self.age) / sample_rate;
        let left = (-FALLS * age / settings.pitch_fall.max(1e-4)).exp();
        let hz = settings.end_hz + (settings.start_hz - settings.end_hz) * left;
        let (sine, phase) = osc_step(self.phase, tuned(hz, motion), sample_rate, lfo_sine);
        let level = settings.body.level(age);
        let sound = pressed(sine, level, settings.drive * motion.drive);
        let next = Self {
            age: self.age.saturating_add(1),
            phase,
            ..self
        };
        (sound, (!settings.body.is_over(age)).then_some(next))
    }
}
