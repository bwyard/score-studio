use super::strike::CURVED;
use super::{Note, has_ended, moved, resonance};
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{
    AdsrParams, AdsrState, adsr_curve_step, lfo_sine, osc_step, pulse_step, saw_step, triangle_step,
};
use prime_signal::{SvfState, svf_step};

const SYNTH: AdsrParams = AdsrParams {
    attack: 0.005,
    decay: 0.08,
    sustain: 0.7,
    release: 0.05,
};
const SAX: AdsrParams = AdsrParams {
    attack: 0.015,
    decay: 0.1,
    sustain: 0.6,
    release: 0.08,
};

#[derive(Clone, Copy, Debug, PartialEq)]
enum Wave {
    Sine,
    Triangle,
    Square,
    Saw,
}

impl Wave {
    fn read(params: Params) -> Self {
        params
            .one_of(
                "wave",
                &[
                    ("sine", Self::Sine),
                    ("triangle", Self::Triangle),
                    ("square", Self::Square),
                    ("sawtooth", Self::Saw),
                ],
            )
            .unwrap_or(Self::Saw)
    }

    fn step(self, phase: f32, hz: f32, sample_rate: f32) -> (f32, f32) {
        match self {
            Self::Sine => osc_step(phase, hz, sample_rate, lfo_sine),
            Self::Triangle => triangle_step(phase, hz, sample_rate),
            Self::Square => pulse_step(phase, hz, sample_rate, 0.5),
            Self::Saw => saw_step(phase, hz, sample_rate),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Keep {
    Low,
    Band,
    High,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Filter {
    keep: Keep,
    hz: f32,
    q: f32,
}

impl Filter {
    /// `Q` is in decibels for low-pass and high-pass, and a plain ratio for band-pass, as in Web Audio.
    fn read(params: Params) -> Self {
        let keep = params
            .one_of(
                "type",
                &[
                    ("lowpass", Keep::Low),
                    ("bandpass", Keep::Band),
                    ("highpass", Keep::High),
                ],
            )
            .unwrap_or(Keep::Low);
        let q = match keep {
            Keep::Band => params.number("Q", 0.01..=100.0).unwrap_or(1.0),
            Keep::Low | Keep::High => resonance(params.number("Q", -30.0..=30.0).unwrap_or(1.0)),
        };
        Self {
            keep,
            hz: params
                .number("frequency", 1.0..=20_000.0)
                .unwrap_or(2_000.0),
            q,
        }
    }

    fn step(&self, state: SvfState, input: f32, hz: f32, sample_rate: f32) -> (f32, SvfState) {
        let (out, state) = svf_step(state, input, hz, self.q, sample_rate);
        let kept = match self.keep {
            Keep::Low => out.low,
            // Divided by q so the centre passes at its own level.
            Keep::Band => out.band / self.q,
            Keep::High => out.high,
        };
        (kept, state)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SynthSettings {
    pub level: AdsrParams,
    wave: Wave,
    hz: f32,
    filter: Option<Filter>,
}

impl SynthSettings {
    pub fn synth(params: Params) -> Self {
        Self {
            level: params.group("envelope").envelope(SYNTH),
            wave: Wave::read(params),
            hz: params.number("frequency", 1.0..=20_000.0).unwrap_or(440.0),
            filter: params
                .has("filter")
                .then(|| Filter::read(params.group("filter"))),
        }
    }

    pub fn has_filter(&self) -> bool {
        self.filter.is_some()
    }

    pub fn sax(params: Params) -> Self {
        Self {
            level: params.group("envelope").envelope(SAX),
            wave: Wave::Saw,
            hz: 440.0,
            filter: Some(Filter {
                keep: Keep::Band,
                hz: 1_200.0,
                q: 2.0,
            }),
        }
    }
}

/// One oscillator, an optional filter and an envelope.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Synth {
    settings: SynthSettings,
    hz: f32,
    phase: f32,
    filter: SvfState,
    level: AdsrState,
    gate: u32,
}

impl Synth {
    pub fn start(settings: SynthSettings, note: Note) -> Self {
        Self {
            settings,
            hz: note.frequency.unwrap_or(settings.hz),
            phase: 0.0,
            filter: SvfState::REST,
            level: AdsrState::IDLE,
            gate: note.gate,
        }
    }

    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let (tone, phase) =
            settings
                .wave
                .step(self.phase, moved(self.hz, motion.pitch), sample_rate);
        let (filtered, filter) = match &settings.filter {
            Some(filter) => {
                let hz = moved(filter.hz, motion.filter);
                filter.step(self.filter, tone, hz, sample_rate)
            }
            None => (tone, self.filter),
        };
        let held = self.gate > 0;
        let (gain, level) =
            adsr_curve_step(self.level, &settings.level, CURVED, held, 1.0 / sample_rate);
        let next = Self {
            phase,
            filter,
            level,
            gate: self.gate.saturating_sub(1),
            ..self
        };
        (filtered * gain, (!has_ended(&level)).then_some(next))
    }
}
