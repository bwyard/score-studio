use super::{has_ended, hit_envelope};
use crate::convert::approximate;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_step, lfo_sine, osc_step};

const END_HZ: f32 = 30.0;
const ATTACK: f32 = 0.003;
/// Seconds the sound goes on after the pitch has fallen.
const TAIL: f32 = 0.15;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KickSettings {
    start_hz: f32,
    drop_seconds: f32,
    level: AdsrParams,
}

impl KickSettings {
    /// Songs give these settings either directly or inside `synth`.
    pub fn read(params: Params) -> Self {
        let synth = params.group("synth");
        let hz = |params: Params| params.number("frequency", 1.0..=20_000.0);
        let drop = |params: Params| params.seconds("pitchDrop");
        let drop_seconds = drop(synth).or(drop(params)).unwrap_or(0.1);
        Self {
            start_hz: hz(synth).or(hz(params)).unwrap_or(80.0),
            drop_seconds,
            level: hit_envelope(ATTACK, drop_seconds + TAIL - ATTACK),
        }
    }
}

/// A falling sine.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick {
    settings: KickSettings,
    age: u32,
    phase: f32,
    level: AdsrState,
}

impl Kick {
    pub fn start(settings: KickSettings) -> Self {
        Self {
            settings,
            age: 0,
            phase: 0.0,
            level: AdsrState::IDLE,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let dt = 1.0 / sample_rate;
        let pitch = fall(
            settings.start_hz,
            END_HZ,
            settings.drop_seconds,
            approximate(self.age) * dt,
        );
        let (tone, phase) = osc_step(self.phase, pitch, sample_rate, lfo_sine);
        let (gain, level) = adsr_step(self.level, &settings.level, true, dt);
        let next = Self {
            age: self.age.saturating_add(1),
            phase,
            level,
            ..self
        };
        (tone * gain, (!has_ended(&level)).then_some(next))
    }
}

/// A straight line from one pitch to another, which it then holds.
pub fn fall(from: f32, to: f32, seconds: f32, age: f32) -> f32 {
    if age < seconds {
        from + (to - from) * age / seconds
    } else {
        to
    }
}
