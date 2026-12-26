use super::strike::{CURVED, Strike, fall};
use super::tuned;
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};

/// How far above its pitch a kick starts.
const START: f32 = 4.0;
/// Seconds the sound goes on after the pitch has fallen.
const TAIL: f32 = 0.25;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KickSettings {
    /// The pitch it falls to.
    pub hz: f32,
    drop_seconds: f32,
    level: Strike,
}

impl KickSettings {
    /// Songs give these settings either directly or inside `synth`.
    pub fn read(params: Params) -> Self {
        let synth = params.group("synth");
        let hz = params.number_also("frequency", 1.0..=20_000.0);
        let drop = params.number_also("pitchDrop", 0.0..=60.0);
        let drop_seconds = synth.seconds_or("pitchDrop", drop.unwrap_or(0.1));
        Self {
            hz: synth.number_or("frequency", 1.0..=20_000.0, hz.unwrap_or(50.0)),
            drop_seconds,
            level: Strike {
                attack: 0.001,
                hold: 0.15,
                length: params.seconds_or("decay", drop_seconds + TAIL),
                bend: CURVED,
            },
        }
    }
}

/// A sine that falls to its pitch.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick {
    settings: KickSettings,
    age: u32,
    phase: f32,
}

impl Kick {
    pub fn start(settings: KickSettings) -> Self {
        Self {
            settings,
            age: 0,
            phase: 0.0,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let KickSettings {
            hz,
            drop_seconds,
            level,
        } = self.settings;
        let age = approximate(self.age) / sample_rate;
        let pitch = fall(START * hz, hz, drop_seconds, CURVED, age);
        let (tone, phase) = osc_step(self.phase, tuned(pitch, motion), sample_rate, lfo_sine);
        let next = Self {
            age: self.age.saturating_add(1),
            phase,
            ..self
        };
        (
            tone * level.level(age),
            (!level.is_over(age)).then_some(next),
        )
    }
}
