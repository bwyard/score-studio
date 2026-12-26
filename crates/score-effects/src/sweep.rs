//! Slow movements back and forth. Where one is depends on nothing but the time, so nothing can drift.

use crate::glide::Pace;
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

/// The clock of an effect that is not part of a song. A new rate changes how fast it goes on, not where it is.
#[derive(Clone, Copy, Debug)]
pub struct Clock {
    /// Turns a second.
    pub rate: f32,
    pub place: f64,
}

impl Clock {
    pub fn at(rate: f32) -> Self {
        Self { rate, place: 0.0 }
    }

    /// The place in the turn, which moves on by one sample.
    pub fn tick(&mut self, wanted: f32, pace: Pace, sample_rate: f32) -> f32 {
        self.rate = pace.toward(self.rate, wanted);
        let now = narrow(self.place);
        self.place = (self.place + f64::from(self.rate) / f64::from(sample_rate)).fract();
        now
    }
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

    #[test]
    fn a_clock_goes_on_from_where_it_is_when_its_rate_is_turned() {
        let pace = Pace::at(1_000.0);
        let mut clock = Clock::at(2.0);
        let mut last = clock.tick(2.0, pace, 1_000.0);
        assert_eq!(last, 0.0);
        for n in 1..600_000_u32 {
            let rate = if n % 1_000 < 500 { 2.0 } else { FASTEST };
            let now = clock.tick(rate, pace, 1_000.0);
            let moved = (now - last).rem_euclid(1.0);
            assert!((0.001_9..0.050_1).contains(&moved), "{moved} at {n}");
            last = now;
        }
    }

    #[test]
    fn a_slow_clock_does_not_stand_still() {
        let (pace, rate) = (Pace::at(768_000.0), 0.01);
        let mut clock = Clock::at(rate);
        let places = (0..768_001).map(|_| clock.tick(rate, pace, 768_000.0));
        let last = places.last().expect("a place");
        assert!((last - 0.01).abs() < 1e-6, "{last}");
    }
}
