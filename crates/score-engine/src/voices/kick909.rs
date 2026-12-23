use super::{has_ended, hit_envelope, resonance, white_noise};
use crate::convert::approximate;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_step, lfo_sine, osc_step};
use prime_signal::{SvfState, svf_step};

const CLICK_CUTOFF: f32 = 150.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick909Settings {
    start_hz: f32,
    end_hz: f32,
    pitch_fall: f32,
    body: AdsrParams,
    click: AdsrParams,
    click_level: f32,
    click_q: f32,
}

impl Kick909Settings {
    pub fn read(params: Params) -> Self {
        let decay = params.seconds("decay").unwrap_or(0.65);
        let click_decay = params.seconds("clickDecay").unwrap_or(0.03);
        Self {
            start_hz: params.number("startFreq", 0.0..=20_000.0).unwrap_or(65.0),
            end_hz: params.number("endFreq", 0.0..=20_000.0).unwrap_or(48.0),
            pitch_fall: params.seconds("pitchFall").unwrap_or(0.12),
            body: hit_envelope(0.002, decay),
            click: hit_envelope(0.001, click_decay),
            click_level: params.number("clickLevel", 0.0..=4.0).unwrap_or(0.25),
            click_q: resonance(1.0),
        }
    }

    fn pitch(&self, seconds: f32) -> f32 {
        let fallen = if seconds < self.pitch_fall {
            seconds / self.pitch_fall
        } else {
            1.0
        };
        self.start_hz + (self.end_hz - self.start_hz) * fallen
    }
}

/// A falling sine with a short click of noise at the front.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick909 {
    settings: Kick909Settings,
    age: u32,
    phase: f32,
    body: AdsrState,
    click: AdsrState,
    click_filter: SvfState,
    noise: u32,
}

impl Kick909 {
    pub fn start(settings: Kick909Settings, seed: u32) -> Self {
        Self {
            settings,
            age: 0,
            phase: 0.0,
            body: AdsrState::IDLE,
            click: AdsrState::IDLE,
            click_filter: SvfState::REST,
            noise: seed,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let dt = 1.0 / sample_rate;
        let (level, body) = adsr_step(self.body, &settings.body, true, dt);
        let pitch = settings.pitch(approximate(self.age) * dt);
        let (tone, phase) = osc_step(self.phase, pitch, sample_rate, lfo_sine);
        let (click, clicked) = self.click_step(sample_rate);
        let next = Self {
            age: self.age.saturating_add(1),
            phase,
            body,
            ..clicked
        };
        let ended = has_ended(&next.body) && next.click_is_over();
        (tone * level + click, (!ended).then_some(next))
    }

    fn click_is_over(&self) -> bool {
        self.age > 0 && has_ended(&self.click)
    }

    fn click_step(self, sample_rate: f32) -> (f32, Self) {
        if self.click_is_over() {
            return (0.0, self);
        }
        let settings = &self.settings;
        let (level, click) = adsr_step(self.click, &settings.click, true, 1.0 / sample_rate);
        let (hiss, noise) = white_noise(self.noise);
        let (filtered, click_filter) = svf_step(
            self.click_filter,
            hiss,
            CLICK_CUTOFF,
            settings.click_q,
            sample_rate,
        );
        let next = Self {
            click,
            click_filter,
            noise,
            ..self
        };
        (filtered.high * level * settings.click_level, next)
    }
}
