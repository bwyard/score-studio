use super::kick::fall;
use super::{has_ended, hit_envelope, white_noise};
use crate::convert::approximate;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_step, lfo_sine, osc_step};
use prime_signal::{SvfState, svf_step};

const BODY: AdsrParams = AdsrParams {
    attack: 0.002,
    decay: 0.06,
    sustain: 0.0,
    release: 0.0,
};
const BODY_LEVEL: f32 = 0.7;
const RATTLE_LEVEL: f32 = 0.5;
const RATTLE_Q: f32 = 0.8;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SnareSettings {
    rattle: AdsrParams,
    tone: f32,
}

impl SnareSettings {
    pub fn read(params: Params) -> Self {
        Self {
            rattle: hit_envelope(0.001, params.seconds("decay").unwrap_or(0.12)),
            tone: params.number("tone", 20.0..=20_000.0).unwrap_or(5_000.0),
        }
    }
}

/// A short falling sine under a burst of filtered noise.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snare {
    settings: SnareSettings,
    age: u32,
    phase: f32,
    body: AdsrState,
    rattle: AdsrState,
    filter: SvfState,
    noise: u32,
}

impl Snare {
    pub fn start(settings: SnareSettings, seed: u32) -> Self {
        Self {
            settings,
            age: 0,
            phase: 0.0,
            body: AdsrState::IDLE,
            rattle: AdsrState::IDLE,
            filter: SvfState::REST,
            noise: seed,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let dt = 1.0 / sample_rate;
        let pitch = fall(185.0, 100.0, 0.05, approximate(self.age) * dt);
        let (tone, phase) = osc_step(self.phase, pitch, sample_rate, lfo_sine);
        let (body_gain, body) = adsr_step(self.body, &BODY, true, dt);
        let (hiss, noise) = white_noise(self.noise);
        let (filtered, filter) = svf_step(self.filter, hiss, settings.tone, RATTLE_Q, sample_rate);
        let (rattle_gain, rattle) = adsr_step(self.rattle, &settings.rattle, true, dt);
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            phase,
            body,
            rattle,
            filter,
            noise,
        };
        let sample =
            tone * body_gain * BODY_LEVEL + filtered.band / RATTLE_Q * rattle_gain * RATTLE_LEVEL;
        let ended = has_ended(&body) && has_ended(&rattle);
        (sample, (!ended).then_some(next))
    }
}
