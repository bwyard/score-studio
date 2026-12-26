//! Filters and the equaliser.
//!
//! All of them are one state-variable filter whose outputs are mixed in other proportions, solved with trapezoidal
//! integration (Andrew Simper, "Solving the continuous SVF equations using trapezoidal integration", 2013).

use crate::params::Params;
use score_voices::Frame;
use score_voices::engine::louder;
use std::f32::consts::{FRAC_1_SQRT_2, PI};

const LOWEST: f32 = 20.0;
const HIGHEST: f32 = 20_000.0;
const NARROWEST: f32 = 0.01;
const MOST_DECIBELS: f32 = 40.0;

/// Where the bands of the equaliser turn, in Hz.
const LOW: f32 = 320.0;
const MID: f32 = 1_000.0;
const HIGH: f32 = 3_200.0;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    LowPass,
    HighPass,
    BandPass,
    Notch,
    AllPass,
    Peak,
    LowShelf,
    HighShelf,
}

/// What a filter does, whatever the sample rate.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Band {
    kind: Kind,
    hz: f32,
    q: f32,
    /// Square root of the change in level.
    boost: f32,
}

/// Square root of a change in level that is given in decibels.
fn boost(decibels: f32) -> f32 {
    10.0_f32.powf(decibels / 40.0)
}

/// Resonance that songs give in decibels, as Web Audio does.
fn resonance(decibels: f32) -> f32 {
    10.0_f32.powf(decibels / 20.0)
}

/// The decibels of a resonance.
fn decibels(resonance: f32) -> f32 {
    20.0 * resonance.log10()
}

impl Band {
    pub fn read(params: Params) -> Self {
        let kinds = [
            ("lowpass", Kind::LowPass),
            ("highpass", Kind::HighPass),
            ("bandpass", Kind::BandPass),
            ("notch", Kind::Notch),
            ("allpass", Kind::AllPass),
            ("peaking", Kind::Peak),
            ("lowshelf", Kind::LowShelf),
            ("highshelf", Kind::HighShelf),
        ];
        let kind = params.one_of_or("type", &kinds, Kind::LowPass);
        let hz = params.number_or("frequency", LOWEST..=HIGHEST, 1_000.0);
        let q = |usual| params.number_like("Q", 0.0..=30.0, usual);
        let gain = || boost(params.number_or("gain", -MOST_DECIBELS..=MOST_DECIBELS, 0.0));
        Self {
            kind,
            hz,
            q: match kind {
                Kind::LowPass | Kind::HighPass => {
                    q(decibels(FRAC_1_SQRT_2)).map_or(FRAC_1_SQRT_2, resonance)
                }
                Kind::LowShelf | Kind::HighShelf => FRAC_1_SQRT_2,
                _ => q(1.0).unwrap_or(1.0).max(0.01),
            },
            boost: match kind {
                Kind::Peak | Kind::LowShelf | Kind::HighShelf => gain(),
                _ => 1.0,
            },
        }
    }

    /// Lows, mids and highs, each louder or quieter by some decibels.
    pub fn equaliser(params: Params) -> [Self; 3] {
        let band = |kind, name, hz, q| Self {
            kind,
            hz,
            q,
            boost: boost(params.number_or(name, -MOST_DECIBELS..=MOST_DECIBELS, 0.0)),
        };
        [
            band(Kind::LowShelf, "low", LOW, FRAC_1_SQRT_2),
            band(Kind::Peak, "mid", MID, 1.0),
            band(Kind::HighShelf, "high", HIGH, FRAC_1_SQRT_2),
        ]
    }

    /// The same filter, `times` higher and with `resonance` times the decibels, or the ratio where it has one.
    pub fn moved(self, times: f32, resonance: f32) -> Self {
        Self {
            hz: (self.hz * times).clamp(LOWEST, HIGHEST),
            q: match self.kind {
                Kind::LowPass | Kind::HighPass => louder(self.q, resonance),
                _ => (self.q * resonance).max(NARROWEST),
            },
            ..self
        }
    }

    pub fn at(self, sample_rate: f32) -> Filter {
        let turn = (PI * (self.hz / sample_rate).min(0.49)).tan();
        let a = self.boost;
        let g = match self.kind {
            Kind::LowShelf => turn / a.sqrt(),
            Kind::HighShelf => turn * a.sqrt(),
            _ => turn,
        };
        let k = match self.kind {
            Kind::Peak => 1.0 / (self.q * a),
            _ => 1.0 / self.q,
        };
        let first = 1.0 / (1.0 + g * (g + k));
        Filter {
            first,
            second: g * first,
            third: g * g * first,
            shares: match self.kind {
                Kind::LowPass => [0.0, 0.0, 1.0],
                Kind::HighPass => [1.0, -k, -1.0],
                Kind::BandPass => [0.0, k, 0.0],
                Kind::Notch => [1.0, -k, 0.0],
                Kind::AllPass => [1.0, -2.0 * k, 0.0],
                Kind::Peak => [1.0, k * (a * a - 1.0), 0.0],
                Kind::LowShelf => [1.0, k * (a - 1.0), a * a - 1.0],
                Kind::HighShelf => [a * a, k * (1.0 - a) * a, 1.0 - a * a],
            },
        }
    }
}

/// Charge of the two integrators, for left and right.
pub type Charge = [[f32; 2]; 2];

/// A band at one sample rate.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Filter {
    first: f32,
    second: f32,
    third: f32,
    /// How much of the input, the band-pass and the low-pass is heard.
    shares: [f32; 3],
}

impl Filter {
    fn side(self, [band, low]: [f32; 2], input: f32) -> (f32, [f32; 2]) {
        let rest = input - low;
        let through_band = self.first * band + self.second * rest;
        let through_low = low + self.second * band + self.third * rest;
        let [dry, middle, bottom] = self.shares;
        (
            dry * input + middle * through_band + bottom * through_low,
            [2.0 * through_band - band, 2.0 * through_low - low],
        )
    }

    pub fn step(self, [left, right]: Charge, [a, b]: Frame) -> (Frame, Charge) {
        let (a, left) = self.side(left, a);
        let (b, right) = self.side(right, b);
        ([a, b], [left, right])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::f32::consts::TAU;

    const RATE: f32 = 48_000.0;

    /// How much louder a tone comes out, in decibels.
    fn gain(bands: &[Band], hz: f32) -> f32 {
        let tone = |n: u16| (TAU * (hz * f32::from(n) / RATE).fract()).sin();
        let heard = bands.iter().map(|band| band.at(RATE)).fold(
            (0..48_000).map(tone).collect::<Vec<f32>>(),
            |input, filter| {
                input
                    .iter()
                    .scan([[0.0; 2]; 2], |charge, x| {
                        let (frame, next) = filter.step(*charge, [*x, -*x]);
                        *charge = next;
                        assert!((frame[0] + frame[1]).abs() < 1e-4, "the sides differ");
                        Some(frame[0])
                    })
                    .collect()
            },
        );
        let loudest = heard
            .iter()
            .skip(24_000)
            .fold(0.0_f32, |most, x| most.max(x.abs()));
        20.0 * loudest.log10()
    }

    #[expect(
        clippy::needless_pass_by_value,
        reason = "settings read better without a borrow"
    )]
    fn band(params: Value) -> Band {
        Band::read(Params::new(params.as_object().expect("settings")))
    }

    #[expect(
        clippy::needless_pass_by_value,
        reason = "settings read better without a borrow"
    )]
    fn equaliser(params: Value) -> [Band; 3] {
        Band::equaliser(Params::new(params.as_object().expect("settings")))
    }

    fn assert_gains(bands: &[Band], expected: &[(f32, f32)]) {
        for (hz, decibels) in expected {
            let heard = gain(bands, *hz);
            assert!(
                (heard - decibels).abs() < 0.4,
                "{heard} dB at {hz} Hz, not {decibels}: {bands:?}"
            );
        }
    }

    #[test]
    fn each_kind_lets_through_what_it_should() {
        let at_1000 = |kind: &str| [band(json!({ "type": kind, "gain": 12 }))];
        // 12 dB for every octave away from 1 kHz.
        let low = [(100.0, 0.0), (1_000.0, -3.0), (4_000.0, -24.5)];
        assert_gains(&[band(json!({}))], &low);
        assert_gains(&at_1000("highpass"), &[(10_000.0, 0.0), (250.0, -24.1)]);
        assert_gains(&at_1000("bandpass"), &[(1_000.0, 0.0), (100.0, -20.0)]);
        assert_gains(&at_1000("notch"), &[(50.0, 0.0), (15_000.0, 0.0)]);
        assert!(gain(&at_1000("notch"), 1_000.0) < -40.0);
        let same = [(100.0, 0.0), (1_000.0, 0.0), (9_000.0, 0.0)];
        assert_gains(&at_1000("allpass"), &same);
        assert_gains(&at_1000("peaking"), &[(1_000.0, 12.0), (50.0, 0.0)]);
        let lows = [(40.0, 12.0), (1_000.0, 6.0), (15_000.0, 0.0)];
        assert_gains(&at_1000("lowshelf"), &lows);
        let highs = [(40.0, 0.0), (1_000.0, 6.0), (15_000.0, 12.0)];
        assert_gains(&at_1000("highshelf"), &highs);
    }

    #[test]
    fn a_peak_is_as_narrow_as_its_q() {
        // The curve of the "Audio EQ Cookbook" (Bristow-Johnson), an octave below the peak.
        let peak = |q: u8, gain: i8| [band(json!({ "type": "peaking", "gain": gain, "Q": q }))];
        for (q, decibels) in [(1, 3.96), (2, 1.47)] {
            assert_gains(&peak(q, 12), &[(1_000.0, 12.0), (500.0, decibels)]);
            assert_gains(&peak(q, -12), &[(1_000.0, -12.0), (500.0, -decibels)]);
        }
    }

    #[test]
    fn an_allpass_keeps_every_pitch_as_loud_whatever_its_q() {
        let narrow = band(json!({ "type": "allpass", "Q": 4 }));
        assert_gains(&[narrow], &[(500.0, 0.0), (1_000.0, 0.0), (1_300.0, 0.0)]);
    }

    #[test]
    fn a_shelf_has_no_q() {
        for kind in ["lowshelf", "highshelf"] {
            let shelf = |q: u8| band(json!({ "type": kind, "gain": 6, "Q": q }));
            assert_eq!(shelf(1), shelf(9));
        }
    }

    #[test]
    fn resonance_lifts_the_cutoff_by_its_decibels() {
        assert_gains(&[band(json!({ "Q": 12 }))], &[(1_000.0, 12.0)]);
    }

    #[test]
    fn a_moved_filter_is_the_same_filter_elsewhere() {
        let at = |hz: f32| band(json!({ "frequency": hz }));
        assert_eq!(at(1_000.0).moved(2.0, 1.0), at(2_000.0));
        assert_eq!(at(1_000.0).moved(100.0, 1.0), at(20_000.0));
    }

    #[test]
    fn the_equaliser_changes_lows_mids_and_highs_apart() {
        let low = equaliser(json!({ "low": -12 }));
        assert_gains(&low, &[(30.0, -12.0), (5_000.0, 0.0)]);
        let mid = equaliser(json!({ "mid": 6 }));
        assert_gains(&mid, &[(1_000.0, 6.0), (30.0, 0.0), (18_000.0, 0.0)]);
        let high = equaliser(json!({ "high": 9 }));
        assert_gains(&high, &[(100.0, 0.0), (18_000.0, 9.0)]);
    }
}
