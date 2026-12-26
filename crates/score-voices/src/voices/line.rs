//! Envelopes and filters change slowly next to the sound itself. Voices with many parts work them out for every 16th
//! sample, a third of a millisecond, and go in a straight line in between.

/// Samples between two looks at an envelope.
pub const EVERY: u32 = 16;
const STEPS: f32 = 16.0;

/// A value on its way to the next one.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Line {
    now: f32,
    step: f32,
}

impl Line {
    #[inline]
    pub fn at(now: f32) -> Self {
        Self { now, step: 0.0 }
    }

    /// Be at `target` after [`EVERY`] samples.
    pub fn towards(self, target: f32) -> Self {
        Self {
            step: (target - self.now) / STEPS,
            ..self
        }
    }

    #[inline]
    pub fn next(self) -> Self {
        Self {
            now: self.now + self.step,
            ..self
        }
    }

    #[inline]
    pub fn now(self) -> f32 {
        self.now
    }

    /// How far it goes in one sample.
    #[inline]
    pub fn step(self) -> f32 {
        self.step
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_is_straight_and_arrives_on_time() {
        let start = Line::at(2.0).towards(4.0);
        let half = (0..EVERY / 2).fold(start, |line, _| line.next());
        assert!((half.now() - 3.0).abs() < 1e-6);
        let there = (0..EVERY / 2).fold(half, |line, _| line.next());
        assert!((there.now() - 4.0).abs() < 1e-6);
    }
}
