//! Distortion and saturation.

use crate::glide::{Fade, Pace, has_arrived};
use crate::{Frame, clean, mix, narrow, playable, within};

/// A drive below this bends nothing.
const LEAST_DRIVE: f32 = 1e-4;

/// How a distortion bends the wave.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Curve {
    /// Quiet sounds get louder and loud ones are rounded off.
    Soft,
    /// Cut off at a level, then brought back up.
    Hard,
    /// Reflected back at a level.
    Fold,
    /// Rounder than the others, like a tape or a valve. Without drive it still bends a little.
    Warm,
}

/// How the distortion sounds. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DistortionSettings {
    /// How much is heard of the bent sound, from 0 for none of it to 1 for nothing else.
    pub amount: f32,
    /// How far the wave is bent, from 0 to 1.
    ///
    /// This makes quiet sounds louder, and noise with them. At an `amount` of 1, `Soft` lifts them by 21 dB at a drive
    /// of 0.1, by 34 at 0.5 and by 40 at 1. `Hard` lifts by 5 dB at 0.5 and by 20 at 1, `Warm` by 2 dB at 0 and by 14
    /// at 1, and `Fold` by none. The default settings lift by 4 dB.
    ///
    /// Without drive the highest tones still get softer, by 12 dB at 20 kHz when played at 48 kHz. Only an `amount` of
    /// 0 leaves the sound as it is.
    pub drive: f32,
    /// The way it is bent.
    pub curve: Curve,
}

impl Default for DistortionSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            drive: 0.3,
            curve: Curve::Warm,
        }
    }
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    drive: f32,
    /// Nothing is bent without one.
    curve: Option<Curve>,
}

impl Shape {
    fn of(settings: DistortionSettings) -> Self {
        let drive = within(settings.drive, 0.0, 1.0);
        let bends = drive >= LEAST_DRIVE || settings.curve == Curve::Warm;
        Self {
            amount: within(settings.amount, 0.0, 1.0),
            drive,
            curve: bends.then_some(settings.curve),
        }
    }
}

/// Bends the wave, which adds overtones. It adds few false tones, because it uses the average of the curve between two
/// samples (antiderivative anti-aliasing).
#[derive(Clone, Debug)]
pub struct Distortion {
    pace: Pace,
    settings: DistortionSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    drive: f32,
    curve: Fade<Option<Curve>>,
    before: [f64; 2],
}

impl Distortion {
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: DistortionSettings, sample_rate: f32) -> Self {
        let wanted = Shape::of(settings);
        Self {
            pace: Pace::at(playable(sample_rate)),
            settings,
            wanted,
            amount: wanted.amount,
            drive: wanted.drive,
            curve: Fade::still(wanted.curve),
            before: [0.0; 2],
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead,
    /// or the next sound begins with the old settings. The sound in it stays. Call [`Distortion::silence`] too if it
    /// should not.
    pub fn jump_to(&mut self, settings: DistortionSettings) {
        self.want(settings);
        self.amount = self.wanted.amount;
        self.drive = self.wanted.drive;
        self.curve = Fade::still(self.wanted.curve);
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks.
    ///
    /// Settings still glide. Call `jump_to` too for a fresh start.
    pub fn silence(&mut self) {
        self.before = [0.0; 2];
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: DistortionSettings) {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings);
        }
    }

    /// The next frame.
    pub fn step(&mut self, input: Frame, settings: DistortionSettings) -> Frame {
        self.want(settings);
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.drive = self.pace.toward(self.drive, self.wanted.drive);
        self.curve.toward(self.wanted.curve, self.pace);
        let input = clean(input);
        let now = input.map(f64::from);
        let before = std::mem::replace(&mut self.before, now);
        if has_arrived(self.amount, 0.0) {
            return input;
        }
        let bent = self
            .curve
            .hear_frame(|curve| Bend::of(*curve, self.drive).between_frames(before, now));
        mix(input, bent, self.amount)
    }
}

/// A curve with its drive worked in.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Bend {
    Clean,
    /// `(1 + k) x / (1 + k |x|)`
    Soft(f64),
    /// Cut off at this level, then brought back up to 1.
    Hard(f64),
    /// Reflected back at this level.
    Fold(f64),
    /// `tanh(k x) / tanh(k)`
    Warm(f64),
}

impl Bend {
    fn of(curve: Option<Curve>, drive: f32) -> Self {
        let drive = f64::from(drive);
        match curve {
            None => Self::Clean,
            // It divides by this, also on the way to no drive at all.
            Some(Curve::Soft) => Self::Soft((drive * 100.0).max(1e-4)),
            Some(Curve::Hard) => Self::Hard(1.0 - drive * 0.9),
            Some(Curve::Fold) => Self::Fold(1.0 - drive * 0.8),
            Some(Curve::Warm) => Self::Warm(1.0 + 4.0 * drive),
        }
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

    /// The area under [`Bend::bend`] from 0 to `x`.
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
    fn between_frames(self, from: [f64; 2], to: [f64; 2]) -> Frame {
        let left = narrow(self.between(from[0], to[0]));
        if from[0] == from[1] && to[0] == to[1] {
            [left; 2]
        } else {
            [left, narrow(self.between(from[1], to[1]))]
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::LOUDEST;
    use crate::test_support::{RATE, sharpest_turn, sound};

    fn assert_close(a: f64, b: f64, what: &str) {
        assert!((a - b).abs() < 1e-6, "{what}: {a} is not {b}");
    }

    const CURVES: [Bend; 7] = [
        Bend::Clean,
        Bend::Soft(3.0),
        Bend::Soft(50.0),
        Bend::Hard(0.4),
        Bend::Fold(0.3),
        Bend::Fold(0.8),
        Bend::Warm(3.0),
    ];

    /// Between and beyond the places where a curve turns.
    fn inputs() -> impl Iterator<Item = f64> {
        (-37..=37).map(|n| f64::from(n) * 0.0613)
    }

    #[test]
    fn warmth_makes_quiet_sounds_up_to_five_times_as_loud() {
        for (drive, times) in [(0.0, 1.0_f64), (0.5, 3.0), (1.0, 5.0)] {
            let warm = Bend::of(Some(Curve::Warm), drive);
            assert_close(warm.bend(1.0), 1.0, "a loud sound");
            // A loud sound stays as it is, which adds a little to the quiet ones.
            assert_close(warm.bend(1e-6) * 1e6 * times.tanh(), times, "a quiet one");
        }
    }

    #[test]
    fn curves_bend_as_described() {
        let cases = [
            (Bend::Clean, 0.7, 0.7),
            (Bend::Soft(3.0), 1.0, 1.0),
            (Bend::Soft(3.0), 0.5, 0.8),
            (Bend::Soft(3.0), -0.5, -0.8),
            (Bend::Hard(0.4), 0.1, 0.25),
            (Bend::Hard(0.4), 0.4, 1.0),
            (Bend::Hard(0.4), 0.9, 1.0),
            (Bend::Hard(0.4), -0.9, -1.0),
            (Bend::Warm(2.0), 1.0, 1.0),
            (Bend::Warm(2.0), -0.5, -0.790_012_8),
            (Bend::Fold(0.3), 0.2, 0.2),
            (Bend::Fold(0.3), 0.5, 0.1),
            (Bend::Fold(0.3), -0.5, -0.1),
            (Bend::Fold(0.3), 1.0, -0.2),
            (Bend::Fold(0.3), 1.3, 0.1),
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
                    let sides = [0, 1].map(|side| narrow(curve.between(from[side], to[side])));
                    assert_eq!(
                        curve.between_frames(from, to),
                        sides,
                        "{curve:?} {from:?} {to:?}"
                    );
                }
            }
        }
    }

    const HARD: DistortionSettings = DistortionSettings {
        amount: 1.0,
        drive: 0.8,
        curve: Curve::Hard,
    };
    const OFF: DistortionSettings = DistortionSettings {
        amount: 0.0,
        ..HARD
    };
    const ALL: [Curve; 4] = [Curve::Soft, Curve::Hard, Curve::Fold, Curve::Warm];

    /// A sound that stands still, as it comes out.
    fn held(distortion: &mut Distortion, x: f32, settings: DistortionSettings) -> f32 {
        distortion.step([x; 2], settings);
        distortion.step([x; 2], settings)[0]
    }

    #[test]
    fn the_drive_sets_how_far_each_curve_bends() {
        for (curve, drive, bent) in [
            (Curve::Soft, 0.03, 0.8),
            (Curve::Hard, 0.5, 0.909_091),
            (Curve::Fold, 0.75, 0.3),
            (Curve::Warm, 0.25, 0.790_013),
        ] {
            let settings = DistortionSettings {
                amount: 1.0,
                drive,
                curve,
            };
            let mut distortion = Distortion::new(settings, RATE);
            let heard = held(&mut distortion, 0.5, settings);
            assert!((heard - bent).abs() < 1e-5, "{settings:?}: {heard}");
        }
    }

    #[test]
    fn without_drive_or_amount_the_sound_stays_as_it_is() {
        for curve in ALL {
            let settings = DistortionSettings { curve, ..OFF };
            let heard = Distortion::new(settings, RATE).step([0.3, 1.7], settings);
            assert_eq!(heard, [0.3, 1.7], "{curve:?}");
        }
        for curve in [Curve::Soft, Curve::Hard, Curve::Fold] {
            let settings = DistortionSettings {
                amount: 1.0,
                drive: 0.0,
                curve,
            };
            let heard = held(&mut Distortion::new(settings, RATE), 1.7, settings);
            assert_eq!(heard, 1.7, "{curve:?}");
        }
    }

    #[test]
    fn half_the_amount_is_half_of_each() {
        let half = DistortionSettings {
            amount: 0.5,
            ..HARD
        };
        let heard = held(&mut Distortion::new(half, RATE), 0.5, half);
        assert!((heard - 0.75).abs() < 1e-6, "{heard}");
    }

    #[test]
    fn nothing_clicks_when_it_is_turned_on_or_off_at_any_rate() {
        for rate in [8_000.0, 48_000.0, 192_000.0] {
            for curve in ALL {
                let on = DistortionSettings { curve, ..HARD };
                let off = DistortionSettings { curve, ..OFF };
                for (still, turned) in [(off, on), (on, off)] {
                    let mut distortion = Distortion::new(still, rate);
                    let bend = sharpest_turn(rate, |input, is_turned, _| {
                        distortion.step(input, if is_turned { turned } else { still })
                    });
                    assert!(bend < 2.0, "{still:?} to {turned:?} at {rate}: {bend}");
                }
            }
        }
    }

    #[test]
    fn nothing_clicks_when_the_drive_or_the_curve_is_turned() {
        let turn = |still: DistortionSettings, turned| {
            let mut distortion = Distortion::new(still, RATE);
            let bend = sharpest_turn(RATE, |input, is_turned, _| {
                distortion.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 2.0, "{still:?} to {turned:?}: {bend}");
        };
        for curve in ALL {
            for drive in [0.0, 0.3] {
                turn(
                    HARD,
                    DistortionSettings {
                        drive,
                        curve,
                        ..HARD
                    },
                );
                turn(
                    DistortionSettings {
                        drive,
                        curve,
                        ..HARD
                    },
                    HARD,
                );
            }
        }
    }

    #[test]
    fn settings_turned_on_every_sample_do_not_click() {
        let mut distortion = Distortion::new(OFF, RATE);
        let bend = sharpest_turn(RATE, |input, is_turned, n| {
            let turned = DistortionSettings {
                amount: f32::from(n % 2),
                drive: f32::from(n % 97) / 97.0,
                curve: ALL[usize::from(n % 4)],
            };
            distortion.step(input, if is_turned { turned } else { OFF })
        });
        assert!(bend < 2.0, "{bend}");
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let mut distortion = Distortion::new(OFF, RATE);
        distortion.jump_to(HARD);
        let mut other = Distortion::new(HARD, RATE);
        for x in [0.1, 0.5, -0.4, 0.9] {
            assert_eq!(distortion.step([x; 2], HARD), other.step([x; 2], HARD));
        }
    }

    #[test]
    fn nothing_grows_whatever_the_settings_and_the_sound() {
        for curve in ALL {
            for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
                let settings = DistortionSettings {
                    amount: wild,
                    drive: wild,
                    curve,
                };
                let mut distortion = Distortion::new(HARD, RATE);
                for x in [f32::NAN, f32::MAX, 1.0, f32::NEG_INFINITY].repeat(5_000) {
                    let frame = distortion.step([x; 2], settings);
                    assert!(frame.iter().all(|x| x.abs() <= LOUDEST * 1.01), "{frame:?}");
                }
                for _ in 0..2 {
                    distortion.step([0.0; 2], settings);
                }
                assert_eq!(distortion.step([0.0; 2], settings), [0.0; 2]);
            }
        }
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = HARD;
        let mut used = Distortion::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings);
        }
        used.silence();
        let mut new = Distortion::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings);
            assert_eq!(heard, new.step(input, settings), "{n}");
        }
    }

    /// How loud a high tone is that goes through without drive.
    #[test]
    fn without_drive_the_highest_tones_get_softer_unless_it_is_off() {
        for (amount, expected) in [(1.0, 0.259), (0.0, 1.0)] {
            let settings = DistortionSettings {
                amount,
                drive: 0.0,
                curve: Curve::Soft,
            };
            let mut distortion = Distortion::new(settings, RATE);
            let square: f32 = (0_u16..4_800)
                .map(|n| {
                    let tone =
                        (std::f32::consts::TAU * (20_000.0 * f32::from(n) / RATE).fract()).sin();
                    distortion.step([tone; 2], settings)[0].powi(2)
                })
                .sum();
            let level = (square / 2_400.0).sqrt();
            assert!((level - expected).abs() < 0.01, "{level} at {amount}");
        }
    }
}
