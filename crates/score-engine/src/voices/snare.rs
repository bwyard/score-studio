use super::strike::{CURVED, Strike};
use super::white_noise;
use crate::convert::approximate;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};
use prime_signal::{SvfState, svf_step};

/// Pitch and level of the two tones of the drum's skin.
const TONES: [(f32, f32); 2] = [(182.0, 0.6), (330.0, 0.2)];
const BODY: Strike = Strike {
    attack: 0.0005,
    hold: 0.0,
    length: 0.12,
    bend: CURVED,
};
const RATTLE_LEVEL: f32 = 0.5;
const RATTLE_Q: f32 = 0.8;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SnareSettings {
    rattle: Strike,
    tone: f32,
}

impl SnareSettings {
    pub fn read(params: Params) -> Self {
        Self {
            rattle: Strike {
                attack: 0.001,
                hold: 0.0,
                length: params.seconds("decay").unwrap_or(0.12),
                bend: 1.0,
            },
            tone: params.number("tone", 20.0..=20_000.0).unwrap_or(5_000.0),
        }
    }
}

/// Two short tones under a burst of filtered noise.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snare {
    settings: SnareSettings,
    age: u32,
    phases: [f32; TONES.len()],
    filter: SvfState,
    noise: u32,
}

impl Snare {
    pub fn start(settings: SnareSettings, seed: u32) -> Self {
        Self {
            settings,
            age: 0,
            phases: [0.0; TONES.len()],
            filter: SvfState::REST,
            noise: seed,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let age = approximate(self.age) / sample_rate;
        let [(low_hz, low_level), (high_hz, high_level)] = TONES;
        let [low, high] = self.phases;
        let (low, low_phase) = osc_step(low, low_hz, sample_rate, lfo_sine);
        let (high, high_phase) = osc_step(high, high_hz, sample_rate, lfo_sine);
        let body = low * low_level + high * high_level;
        let (hiss, noise) = white_noise(self.noise);
        let (filtered, filter) = svf_step(self.filter, hiss, settings.tone, RATTLE_Q, sample_rate);
        let rattle = filtered.band / RATTLE_Q * RATTLE_LEVEL;
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            phases: [low_phase, high_phase],
            filter,
            noise,
        };
        let ended = BODY.is_over(age) && settings.rattle.is_over(age);
        (
            body * BODY.level(age) + rattle * settings.rattle.level(age),
            (!ended).then_some(next),
        )
    }
}
