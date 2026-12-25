use super::hihat::{LEVEL, fade};
use super::strike::Strike;
use super::{mean, tuned};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::pulse_step;
use prime_signal::{SvfState, svf_step};

/// Pitches and pulse width of the oscillators in the TR-808, from Werner, Abel and Smith (2014).
const SQUARES: [f32; 6] = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
const WIDTH: f32 = 0.4798;
/// Centre and resonance of the filters, fitted to recordings of the machine.
const BAND: (f32, f32) = (12_000.0, 2.0);
const HIGH: (f32, f32) = (6_250.0, 5.0);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat808Settings {
    level: Strike,
}

impl Hihat808Settings {
    pub fn read(params: Params, always_open: bool) -> Self {
        Self {
            level: fade(params, always_open),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Square {
    hz: f32,
    phase: f32,
}

impl Square {
    fn step(self, sample_rate: f32, motion: Motion) -> (f32, Self) {
        let hz = tuned(self.hz, motion);
        let (sample, phase) = pulse_step(self.phase, hz, sample_rate, WIDTH);
        (sample, Self { phase, ..self })
    }
}

/// Six square waves that do not share a key, filtered down to their top end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat808 {
    settings: Hihat808Settings,
    age: u32,
    squares: [Square; SQUARES.len()],
    band: SvfState,
    high: SvfState,
}

impl Hihat808 {
    pub fn start(settings: Hihat808Settings) -> Self {
        Self {
            settings,
            age: 0,
            squares: SQUARES.map(|hz| Square { hz, phase: 0.0 }),
            band: SvfState::REST,
            high: SvfState::REST,
        }
    }

    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let level = self.settings.level;
        let age = approximate(self.age) / sample_rate;
        let steps = self.squares.map(|square| square.step(sample_rate, motion));
        let metal = mean(steps.map(|(sample, _)| sample));
        let (band_hz, band_q) = BAND;
        let (banded, band) = svf_step(
            self.band,
            metal,
            tuned(band_hz, motion),
            band_q,
            sample_rate,
        );
        // Divided by q so the band's centre passes at its own level, as in Web Audio.
        let (high_hz, high_q) = HIGH;
        let (sharp, high) = svf_step(
            self.high,
            banded.band / band_q,
            tuned(high_hz, motion),
            high_q,
            sample_rate,
        );
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            squares: steps.map(|(_, square)| square),
            band,
            high,
        };
        (
            sharp.high * level.level(age) * LEVEL,
            (!level.is_over(age)).then_some(next),
        )
    }
}
