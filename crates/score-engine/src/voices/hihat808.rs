use super::{has_ended, hit_envelope, resonance};
use crate::params::Params;
use prime_osc::{adsr_step, pulse_step, AdsrParams, AdsrState};
use prime_signal::{svf_step, SvfState};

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

/// Six square waves that do not share a key, filtered down to their top end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat808 {
    settings: Hihat808Settings,
    phases: [f32; SQUARES.len()],
    band: SvfState,
    high: SvfState,
    level: AdsrState,
}

impl Hihat808 {
    pub fn start(settings: Hihat808Settings) -> Self {
        Self {
            settings,
            phases: [0.0; SQUARES.len()],
            band: SvfState::REST,
            high: SvfState::REST,
            level: AdsrState::IDLE,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let steps: [(f32, f32); SQUARES.len()] =
            std::array::from_fn(|i| pulse_step(self.phases[i], SQUARES[i], sample_rate, 0.5));
        let metal = steps.iter().map(|(sample, _)| sample).sum::<f32>() / SQUARES.len() as f32;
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
            phases: steps.map(|(_, phase)| phase),
            band,
            high,
            level,
        };
        (sharp.high * gain, (!has_ended(&level)).then_some(next))
    }
}
