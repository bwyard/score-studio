use super::{has_ended, resonance, Note};
use crate::params::Params;
use prime_osc::{adsr_step, pulse_step, saw_step, AdsrParams, AdsrState};
use prime_signal::{svf_step, SvfState};

const DEFAULT_HZ: f32 = 110.0;
const AMP: AdsrParams = AdsrParams {
    attack: 0.003,
    decay: 0.2,
    sustain: 0.6,
    release: 0.1,
};
const FILTER: AdsrParams = AdsrParams {
    attack: 0.005,
    decay: 0.2,
    sustain: 0.0,
    release: 0.1,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bass303Settings {
    pub amp: AdsrParams,
    filter: AdsrParams,
    square: bool,
    hz: f32,
    cutoff: f32,
    q: f32,
    sweep: f32,
    accent: f32,
    slide_seconds: f32,
}

impl Bass303Settings {
    pub fn read(params: Params) -> Self {
        Self {
            amp: params
                .group("envelope")
                .envelope(params.group("ampAdsr").envelope(AMP)),
            filter: params.group("filterAdsr").envelope(FILTER),
            square: params.text("wave") == Some("square"),
            hz: params
                .number("frequency", 1.0..=20_000.0)
                .unwrap_or(DEFAULT_HZ),
            cutoff: params.number("cutoff", 1.0..=20_000.0).unwrap_or(400.0),
            q: resonance(params.number("resonance", 0.0..=30.0).unwrap_or(12.0)),
            sweep: params
                .number("envDepth", -20_000.0..=20_000.0)
                .unwrap_or(3_000.0),
            accent: params.number("accentAmount", 1.0..=2.0).unwrap_or(1.5),
            slide_seconds: params
                .seconds("slideTime")
                .or(params.seconds("glide"))
                .unwrap_or(0.06),
        }
    }
}

/// Pitch on its way from one note to the next.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Glide {
    hz: f32,
    target: f32,
    samples_left: u32,
}

impl Glide {
    fn step(self) -> Self {
        match self.samples_left {
            0 => Self {
                hz: self.target,
                ..self
            },
            left => Self {
                hz: self.hz + (self.target - self.hz) / left as f32,
                samples_left: left - 1,
                ..self
            },
        }
    }
}

/// One oscillator through a resonant filter that sweeps down on every note.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bass303 {
    settings: Bass303Settings,
    pitch: Glide,
    phase: f32,
    filter: SvfState,
    filter_level: AdsrState,
    amp_level: AdsrState,
    gate: u32,
    accent: bool,
    slide: bool,
}

impl Bass303 {
    pub fn start(settings: Bass303Settings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(settings.hz);
        Self {
            settings,
            pitch: Glide {
                hz,
                target: hz,
                samples_left: 0,
            },
            phase: 0.0,
            filter: SvfState::REST,
            filter_level: AdsrState::IDLE,
            amp_level: AdsrState::IDLE,
            gate: note.gate,
            accent: note.accent,
            slide: note.slide,
        }
    }

    /// Move to the next note without starting the envelopes again.
    pub fn slide_to(self, note: Note, sample_rate: f32) -> Option<Self> {
        (self.slide && self.gate > 0).then(|| Self {
            pitch: Glide {
                target: note.frequency.unwrap_or(self.settings.hz),
                samples_left: (self.settings.slide_seconds * sample_rate) as u32,
                ..self.pitch
            },
            gate: note.gate,
            slide: note.slide,
            ..self
        })
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let dt = 1.0 / sample_rate;
        let held = self.gate > 0;
        let pitch = self.pitch.step();
        let (tone, phase) = if settings.square {
            pulse_step(self.phase, pitch.hz, sample_rate, 0.5)
        } else {
            saw_step(self.phase, pitch.hz, sample_rate)
        };
        let boost = if self.accent { settings.accent } else { 1.0 };
        let (open, filter_level) = adsr_step(self.filter_level, &settings.filter, held, dt);
        let peak = (settings.cutoff + settings.sweep) * boost;
        let cutoff = settings.cutoff + (peak - settings.cutoff) * open;
        let (filtered, filter) = svf_step(self.filter, tone, cutoff, settings.q, sample_rate);
        let (gain, amp_level) = adsr_step(self.amp_level, &settings.amp, held, dt);
        let next = Self {
            settings: self.settings,
            pitch,
            phase,
            filter,
            filter_level,
            amp_level,
            gate: self.gate.saturating_sub(1),
            accent: self.accent,
            slide: self.slide,
        };
        let ended = has_ended(&amp_level);
        (filtered.low * gain * boost, (!ended).then_some(next))
    }
}
