use super::{has_ended, hit_envelope, mean, resonance};
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_step, pulse_step};
use prime_signal::{SvfState, svf_step};

const SQUARES: [f32; 6] = [205.0, 285.0, 365.0, 450.0, 535.0, 620.0];
const BAND: (f32, f32) = (8_000.0, 0.5);
const HIGH_CUTOFF: f32 = 7_000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat808Settings {
    level: AdsrParams,
    high_q: f32,
}

impl Hihat808Settings {
    pub fn read(params: Params, always_open: bool) -> Self {
        let open = always_open || params.flag("open");
        let decay = params
            .seconds("decay")
            .unwrap_or(if open { 0.3 } else { 0.06 });
        Self {
            level: hit_envelope(0.001, decay),
            high_q: resonance(0.7),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Square {
    hz: f32,
    phase: f32,
}

impl Square {
    fn step(self, sample_rate: f32) -> (f32, Self) {
        let (sample, phase) = pulse_step(self.phase, self.hz, sample_rate, 0.5);
        (sample, Self { phase, ..self })
    }
}

/// Six square waves that do not share a key, filtered down to their top end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat808 {
    settings: Hihat808Settings,
    squares: [Square; SQUARES.len()],
    band: SvfState,
    high: SvfState,
    level: AdsrState,
}

impl Hihat808 {
    pub fn start(settings: Hihat808Settings) -> Self {
        Self {
            settings,
            squares: SQUARES.map(|hz| Square { hz, phase: 0.0 }),
            band: SvfState::REST,
            high: SvfState::REST,
            level: AdsrState::IDLE,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let steps = self.squares.map(|square| square.step(sample_rate));
        let metal = mean(steps.map(|(sample, _)| sample));
        let (band_hz, band_q) = BAND;
        let (banded, band) = svf_step(self.band, metal, band_hz, band_q, sample_rate);
        // Divided by q so the band's centre passes at its own level, as in Web Audio.
        let (sharp, high) = svf_step(
            self.high,
            banded.band / band_q,
            HIGH_CUTOFF,
            settings.high_q,
            sample_rate,
        );
        let (gain, level) = adsr_step(self.level, &settings.level, true, 1.0 / sample_rate);
        let next = Self {
            settings: self.settings,
            squares: steps.map(|(_, square)| square),
            band,
            high,
            level,
        };
        (sharp.high * gain, (!has_ended(&level)).then_some(next))
    }
}
