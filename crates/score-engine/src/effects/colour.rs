//! Effects that need little or no past.

use crate::params::Params;
use crate::sound::Frame;

/// Rounds the sound to the levels that fit in a number of bits.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Crusher {
    step: f32,
}

impl Crusher {
    pub fn read(params: Params) -> Self {
        let bits = params.number("bits", 1.0..=32.0).unwrap_or(8.0);
        Self {
            // The full range is 2, from -1 to 1.
            step: (1.0 - bits.round()).exp2(),
        }
    }

    pub fn at(self, input: Frame) -> Frame {
        input.map(|x| (x / self.step).round() * self.step)
    }
}

/// 0 is mono, 1 leaves the sound alone, and 2 is as wide as it gets.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Width(f32);

impl Width {
    /// Seconds between the sound and the copy that makes it wider.
    pub const REACH: f32 = 0.013;

    pub fn read(params: Params) -> Self {
        Self(params.number("width", 0.0..=2.0).unwrap_or(1.0))
    }

    /// `late` is the sound a moment ago. A track that is the same on both sides has no width to grow, so above 1 a
    /// late copy is added on the left and taken away on the right. In mono that copy is gone.
    pub fn at(self, [left, right]: Frame, late: Frame) -> Frame {
        let middle = f32::midpoint(left, right);
        let copy = f32::midpoint(late[0], late[1]) * (self.0 - 1.0).max(0.0) * 0.7;
        let side = (left - right) / 2.0 * self.0 + copy;
        [middle + side, middle - side]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn width(width: f32) -> Width {
        let params = json!({ "width": width });
        Width::read(Params::new(params.as_object().expect("settings")))
    }

    fn assert_near(frame: Frame, [left, right]: Frame) {
        assert!(
            (frame[0] - left).abs() < 1e-6 && (frame[1] - right).abs() < 1e-6,
            "{frame:?} is not {left}, {right}"
        );
    }

    #[test]
    fn a_crusher_keeps_only_the_levels_that_fit() {
        let crush = |bits: u8, x: f32| {
            let params = json!({ "bits": bits });
            Crusher::read(Params::new(params.as_object().expect("settings"))).at([x, -x])
        };
        assert_near(crush(1, 0.4), [0.0, 0.0]);
        assert_near(crush(1, 0.6), [1.0, -1.0]);
        assert_near(crush(2, 0.3), [0.5, -0.5]);
        assert_near(crush(3, 0.3), [0.25, -0.25]);
        assert!((crush(16, 0.3)[0] - 0.3).abs() < 1e-4);
    }

    #[test]
    fn width_goes_from_mono_to_wide() {
        let (now, late) = ([0.5, 0.1], [0.2, 0.2]);
        assert_near(width(0.0).at(now, late), [0.3, 0.3]);
        assert_near(width(1.0).at(now, late), now);
        assert_near(width(2.0).at(now, late), [0.84, -0.24]);
    }

    #[test]
    fn a_wide_sound_is_the_same_in_mono() {
        let [left, right] = width(1.6).at([0.4, 0.4], [0.3, 0.1]);
        assert!(left > right);
        assert!((left + right - 0.8).abs() < 1e-6);
    }
}
