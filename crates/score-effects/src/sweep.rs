//! Slow movements back and forth. Where one is depends on nothing but the time, so nothing can drift.

use crate::narrow;

/// Times a second.
pub const FASTEST: f32 = 50.0;

/// How far into its turn a movement is, from 0 to 1. A time that is not a number counts as 0.
pub fn turn(seconds: f64, rate: f32) -> f32 {
    let part = (seconds * f64::from(rate)).fract();
    if part.is_nan() {
        0.0
    } else if part < 0.0 {
        narrow(part + 1.0)
    } else {
        narrow(part)
    }
}

/// From -1 to 1, as from 0 to 1.
pub fn height(value: f32) -> f32 {
    f32::midpoint(value, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_turn_starts_over_and_works_at_any_time() {
        for (seconds, rate, expected) in [
            (0.25, 1.0, 0.25),
            (10.25, 2.0, 0.5),
            (-0.25, 1.0, 0.75),
            (3.7, 0.0, 0.0),
            (f64::NAN, 1.0, 0.0),
            (f64::INFINITY, 1.0, 0.0),
        ] {
            assert_eq!(turn(seconds, rate), expected, "{seconds} at {rate}");
        }
    }

    #[test]
    fn a_height_goes_from_0_to_1() {
        assert_eq!([-1.0, 0.0, 1.0].map(height), [0.0, 0.5, 1.0]);
    }
}
