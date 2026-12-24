//! Distortion and saturation.

use crate::params::Params;

/// How distortion bends the wave.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Curve {
    Clean,
    /// `(1 + k) x / (1 + k |x|)`
    Soft(f64),
    /// Cut off at this level, then brought back up to 1.
    Hard(f64),
    /// Reflected back at this level.
    Fold(f64),
    /// `tanh(k x) / tanh(k)`, rounder than the others.
    Warm(f64),
}

impl Curve {
    pub fn read(params: Params) -> Self {
        let amount = f64::from(params.number("amount", 0.0..=1.0).unwrap_or(0.5));
        let soft = Self::Soft(amount * 100.0);
        let curve = params
            .one_of(
                "mode",
                &[
                    ("soft", soft),
                    ("hard", Self::Hard(1.0 - amount * 0.9)),
                    ("foldback", Self::Fold(1.0 - amount * 0.8)),
                ],
            )
            .unwrap_or(soft);
        if amount < 1e-4 { Self::Clean } else { curve }
    }

    /// Soft overdrive, driven from 0 to 1.
    pub fn warm(drive: f32) -> Self {
        Self::Warm(1.0 + 4.0 * f64::from(drive))
    }

    fn bend(self, x: f64) -> f64 {
        match self {
            Self::Clean => x,
            Self::Soft(k) => (1.0 + k) * x / (1.0 + k * x.abs()),
            Self::Warm(k) => (k * x).tanh() / k.tanh(),
            Self::Hard(most) => x.clamp(-most, most) / most,
            Self::Fold(most) => {
                let place = (x + most).rem_euclid(4.0 * most) - most;
                if place <= most {
                    place
                } else {
                    2.0 * most - place
                }
            }
        }
    }

    /// The area under [`Curve::bend`] from 0 to `x`.
    fn area(self, x: f64) -> f64 {
        match self {
            Self::Clean => x * x / 2.0,
            Self::Soft(k) => (1.0 + k) / k * (x.abs() - (k * x.abs()).ln_1p() / k),
            // ln(cosh(z)), written so that a loud z does not overflow.
            Self::Warm(k) => {
                let z = (k * x).abs();
                (z + (-2.0 * z).exp().ln_1p() - std::f64::consts::LN_2) / (k * k.tanh())
            }
            Self::Hard(most) if x.abs() <= most => x * x / (2.0 * most),
            Self::Hard(most) => x.abs() - most / 2.0,
            Self::Fold(most) => {
                let place = (x + most).rem_euclid(4.0 * most) - most;
                if place <= most {
                    place * place / 2.0
                } else {
                    most * most - (place - 2.0 * most).powi(2) / 2.0
                }
            }
        }
    }

    /// The average of the curve between two samples. Bending each sample by itself would add
    /// false tones (antiderivative anti-aliasing).
    fn between(self, from: f64, to: f64) -> f64 {
        let step = to - from;
        if step.abs() < 1e-5 {
            self.bend(f64::midpoint(from, to))
        } else {
            (self.area(to) - self.area(from)) / step
        }
    }

    /// Most tracks are the same left and right, and then only one side has to be worked out.
    #[expect(clippy::float_cmp, reason = "only skips work when it cannot matter")]
    pub fn between_frames(self, from: [f64; 2], to: [f64; 2]) -> [f64; 2] {
        let left = self.between(from[0], to[0]);
        if from[0] == from[1] && to[0] == to[1] {
            [left; 2]
        } else {
            [left, self.between(from[1], to[1])]
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn assert_close(a: f64, b: f64, what: &str) {
        assert!((a - b).abs() < 1e-6, "{what}: {a} is not {b}");
    }

    const CURVES: [Curve; 7] = [
        Curve::Clean,
        Curve::Soft(3.0),
        Curve::Soft(50.0),
        Curve::Hard(0.4),
        Curve::Fold(0.3),
        Curve::Fold(0.8),
        Curve::Warm(3.0),
    ];

    /// Between and beyond the places where a curve turns.
    fn inputs() -> impl Iterator<Item = f64> {
        (-37..=37).map(|n| f64::from(n) * 0.0613)
    }

    #[test]
    fn warmth_makes_quiet_sounds_up_to_five_times_as_loud() {
        for (drive, times) in [(0.0, 1.0_f64), (0.5, 3.0), (1.0, 5.0)] {
            let warm = Curve::warm(drive);
            assert_close(warm.bend(1.0), 1.0, "a loud sound");
            // A loud sound stays as it is, which adds a little to the quiet ones.
            assert_close(warm.bend(1e-6) * 1e6 * times.tanh(), times, "a quiet one");
        }
    }

    #[test]
    fn curves_bend_as_described() {
        let cases = [
            (Curve::Clean, 0.7, 0.7),
            (Curve::Soft(3.0), 1.0, 1.0),
            (Curve::Soft(3.0), 0.5, 0.8),
            (Curve::Soft(3.0), -0.5, -0.8),
            (Curve::Hard(0.4), 0.1, 0.25),
            (Curve::Hard(0.4), 0.4, 1.0),
            (Curve::Hard(0.4), 0.9, 1.0),
            (Curve::Hard(0.4), -0.9, -1.0),
            (Curve::Warm(2.0), 1.0, 1.0),
            (Curve::Warm(2.0), -0.5, -0.790_012_8),
            (Curve::Fold(0.3), 0.2, 0.2),
            (Curve::Fold(0.3), 0.5, 0.1),
            (Curve::Fold(0.3), -0.5, -0.1),
            (Curve::Fold(0.3), 1.0, -0.2),
            (Curve::Fold(0.3), 1.3, 0.1),
        ];
        for (curve, x, bent) in cases {
            assert_close(curve.bend(x), bent, &format!("{curve:?} at {x}"));
        }
    }

    #[test]
    fn the_area_is_the_sum_of_thin_slices_under_the_curve() {
        const SLICES: i32 = 20_000;
        for curve in CURVES {
            for x in inputs() {
                let width = x / f64::from(SLICES);
                let sum: f64 = (0..SLICES)
                    .map(|n| curve.bend((f64::from(n) + 0.5) * width) * width)
                    .sum();
                assert_close(curve.area(x), sum, &format!("{curve:?} up to {x}"));
            }
        }
    }

    #[test]
    fn a_held_input_gives_the_curve_itself() {
        for curve in CURVES {
            for x in inputs() {
                let what = format!("{curve:?} at {x}");
                assert_close(curve.between(x, x), curve.bend(x), &what);
                assert!(
                    (curve.between(x, x + 2e-5) - curve.bend(x)).abs() < 2e-3,
                    "{what}"
                );
            }
        }
    }

    #[test]
    fn each_side_is_bent_by_itself() {
        let frames = [[0.1, 0.1], [0.1, 0.5], [0.3, 0.3], [0.3, -0.2]];
        for curve in CURVES {
            for from in frames {
                for to in frames {
                    let sides = [0, 1].map(|side| curve.between(from[side], to[side]));
                    assert_eq!(
                        curve.between_frames(from, to),
                        sides,
                        "{curve:?} {from:?} {to:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn the_amount_and_mode_choose_the_curve() {
        let read = |params: serde_json::Value| {
            Curve::read(Params::new(params.as_object().expect("settings")))
        };
        let cases = [
            (json!({}), Curve::Soft(50.0)),
            (json!({ "amount": 0 }), Curve::Clean),
            (json!({ "amount": 0, "mode": "hard" }), Curve::Clean),
            (json!({ "amount": 0.25 }), Curve::Soft(25.0)),
            (json!({ "amount": 0.5, "mode": "hard" }), Curve::Hard(0.55)),
            (
                json!({ "amount": 0.5, "mode": "foldback" }),
                Curve::Fold(0.6),
            ),
            (json!({ "amount": 0.5, "mode": "fuzz" }), Curve::Soft(50.0)),
        ];
        for (params, curve) in cases {
            assert_eq!(read(params.clone()), curve, "{params}");
        }
    }
}
