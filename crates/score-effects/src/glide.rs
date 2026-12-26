//! How a changed setting gets to its new value.

use crate::{Frame, mix};

/// Seconds in which a level covers about two thirds of the way.
const LEVEL: f32 = 0.02;
/// Seconds to fade from one length to another.
const LENGTH: f32 = 0.05;
/// A level moves at least this far in one sample. Smaller steps are lost in rounding, and it would never arrive.
const SMALLEST: f32 = 1e-6;

/// How fast things change at a sample rate.
#[derive(Clone, Copy, Debug)]
pub struct Pace {
    /// Part of the way that a level goes in one sample.
    level: f32,
    /// Part of a fade that one sample is.
    length: f32,
}

impl Pace {
    pub fn at(sample_rate: f32) -> Self {
        Self {
            level: 1.0 / (LEVEL * sample_rate),
            length: 1.0 / (LENGTH * sample_rate),
        }
    }

    /// One sample closer.
    pub fn toward(self, now: f32, wanted: f32) -> f32 {
        let left = wanted - now;
        if left.abs() <= SMALLEST {
            wanted
        } else {
            now + (left.abs() * self.level).max(SMALLEST).copysign(left)
        }
    }
}

/// True when a level is exactly where it should be, which is how a glide ends.
#[expect(clippy::float_cmp, reason = "a glide ends at the very value")]
pub fn has_arrived(now: f32, wanted: f32) -> bool {
    now == wanted
}

/// Lengths that fade into others. To slide from one to the other would bend the pitch of all echoes.
#[derive(Clone, Copy, Debug)]
pub struct Fade<T> {
    from: T,
    to: T,
    /// How much is heard of `to`.
    share: f32,
}

impl<T: Copy + PartialEq> Fade<T> {
    pub fn still(at: T) -> Self {
        Self {
            from: at,
            to: at,
            share: 1.0,
        }
    }

    /// One sample on. A fade that has begun ends before the next one begins.
    pub fn toward(&mut self, wanted: T, pace: Pace) {
        if self.share < 1.0 {
            self.share = (self.share + pace.length).min(1.0);
        } else if self.to != wanted {
            *self = Self {
                from: self.to,
                to: wanted,
                share: pace.length,
            };
        }
    }

    /// The same fade between other values.
    pub fn map<U>(self, change: impl Fn(T) -> U) -> Fade<U> {
        Fade {
            from: change(self.from),
            to: change(self.to),
            share: self.share,
        }
    }

    /// True when it has nothing left to do.
    pub fn is_at(&self, wanted: T) -> bool {
        self.share >= 1.0 && self.to == wanted
    }

    /// As [`Fade::hear`], for left and right.
    pub fn hear_frame(&self, at: impl Fn(&T) -> Frame) -> Frame {
        let new = at(&self.to);
        if self.share < 1.0 {
            mix(at(&self.from), new, self.share)
        } else {
            new
        }
    }

    /// The larger of the two it is between, or the one it is at.
    pub fn most(&self) -> T
    where
        T: Ord,
    {
        if self.share < 1.0 {
            self.from.max(self.to)
        } else {
            self.to
        }
    }

    /// What is heard at these lengths.
    pub fn hear(&self, at: impl Fn(&T) -> f32) -> f32 {
        let new = at(&self.to);
        if self.share < 1.0 {
            let old = at(&self.from);
            old + (new - old) * self.share
        } else {
            new
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    #[test]
    fn a_level_covers_two_thirds_of_the_way_in_20_ms_and_arrives() {
        let pace = Pace::at(RATE);
        let after = |samples: usize| (0..samples).fold(0.0, |now, _| pace.toward(now, 1.0));
        assert!((after(960) - 0.632).abs() < 0.001, "{}", after(960));
        assert!((after(48_000) - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn a_fade_is_there_only_when_it_has_ended_at_what_is_wanted() {
        let pace = Pace::at(RATE);
        let mut fade = Fade::still(1);
        assert!(fade.is_at(1) && !fade.is_at(2));
        fade.toward(2, pace);
        assert!(!fade.is_at(1) && !fade.is_at(2));
        for _ in 0..2_401 {
            fade.toward(2, pace);
        }
        assert!(fade.is_at(2) && !fade.is_at(1));
    }

    #[test]
    fn a_fade_needs_the_larger_one_until_it_has_ended() {
        let pace = Pace::at(RATE);
        let mut fade = Fade::still(7);
        assert_eq!(fade.most(), 7);
        fade.toward(3, pace);
        assert_eq!(fade.most(), 7);
        for _ in 0..2_401 {
            fade.toward(3, pace);
        }
        assert_eq!(fade.most(), 3);
        fade.toward(9, pace);
        assert_eq!(fade.most(), 9);
    }

    #[test]
    fn a_fade_ends_before_the_next_one_begins() {
        let pace = Pace::at(RATE);
        let mut fade = Fade::still(0.0_f32);
        let mut after = |samples: usize, wanted: f32| {
            for _ in 0..samples {
                fade.toward(wanted, pace);
            }
            fade.hear(|x| *x)
        };
        assert!((after(1_200, 1.0) - 0.5).abs() < 1e-3);
        assert!((after(600, 5.0) - 0.75).abs() < 1e-3);
        assert!((after(3_100, 5.0) - 5.0).abs() < f32::EPSILON);
    }
}
