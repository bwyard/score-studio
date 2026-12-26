//! Keeps what a loop rings up near the level of the sound that goes into it.

use crate::{Frame, heard};

/// How many seconds of sound a level is taken from: a long span that leaves held tones clean and drums alone, and a
/// short one that catches the swell of a sweep.
const SPAN: (f32, f32) = (0.3, 0.001);
/// How many times as loud as the sound its copy may get, over the long and the short span. The short one is higher, so
/// that it leaves a held tone to the long one.
const MOST: (f32, f32) = (2.1, 2.5);

/// Follows the level of a sound and of what became of it, as the average of the squares.
#[derive(Clone, Copy, Debug)]
pub struct Hold {
    /// How far a level moves in a sample, over the long and the short span.
    pace: (f32, f32),
    sound: (f32, f32),
    copy: (f32, f32),
}

impl Hold {
    pub fn at(sample_rate: f32) -> Self {
        let pace = |span: f32| 1.0 - (-1.0 / (span * sample_rate)).exp();
        Self {
            pace: (pace(SPAN.0), pace(SPAN.1)),
            sound: (0.0, 0.0),
            copy: (0.0, 0.0),
        }
    }

    pub fn silence(&mut self) {
        self.sound = (0.0, 0.0);
        self.copy = (0.0, 0.0);
    }

    /// What to turn the copy down by, from 0 to 1. It is exactly 1 as long as the copy is not too loud.
    pub fn next(&mut self, sound: Frame, copy: Frame) -> f32 {
        let (long, short) = self.pace;
        let [sound, copy] = [sound, copy].map(|[left, right]| left * left + right * right);
        self.sound.0 = near(self.sound.0, sound, long);
        self.copy.0 = near(self.copy.0, copy, long);
        let slow = share(self.sound.0, self.copy.0, MOST.0);

        // It rises fast and falls slowly. Otherwise the copy of a click would count as louder than the click, because
        // it comes later.
        self.sound.1 = near(self.sound.1, sound, long).max(near(self.sound.1, sound, short));
        self.copy.1 = near(self.copy.1, copy * slow * slow, short);
        slow * share(self.sound.1, self.copy.1, MOST.1)
    }
}

fn near(level: f32, now: f32, pace: f32) -> f32 {
    heard(level + (now - level) * pace)
}

fn share(sound: f32, copy: f32, most: f32) -> f32 {
    let limit = most * most * sound;
    if copy > limit {
        (limit / copy).sqrt()
    } else {
        1.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    /// The last share after so many frames of a steady sound and copy.
    fn after(hold: &mut Hold, frames: u32, sound: Frame, copy: Frame) -> f32 {
        (0..frames).fold(1.0, |_, _| hold.next(sound, copy))
    }

    #[test]
    fn a_copy_up_to_twice_as_loud_is_left_alone() {
        let mut hold = Hold::at(RATE);
        for _ in 0..96_000 {
            assert_eq!(hold.next([0.3, -0.1], [-0.6, 0.2]), 1.0);
        }
    }

    #[test]
    fn a_louder_copy_ends_at_a_little_over_twice_the_sound() {
        for copy in [[0.0, 2.0], [-2.0, 0.0], [-1.2, 1.6]] {
            let share = after(&mut Hold::at(RATE), 192_000, [0.0, 0.2], copy);
            assert!((share - 0.21).abs() < 1e-3, "{share}");
        }
    }

    #[test]
    fn a_swell_is_caught_within_milliseconds() {
        let mut hold = Hold::at(RATE);
        after(&mut hold, 48_000, [0.1; 2], [0.1; 2]);
        let shares = [24, 216].map(|frames| after(&mut hold, frames, [0.1; 2], [1.0; 2]));
        let [early, late] = shares;
        assert!(early > 0.35 && early < 0.45, "{early}");
        assert!((late - 0.25).abs() < 0.01, "{late}");
    }

    #[test]
    fn a_click_that_comes_back_later_is_not_a_swell() {
        let mut hold = Hold::at(RATE);
        hold.next([1.0; 2], [0.0; 2]);
        after(&mut hold, 350, [0.0; 2], [0.0; 2]);
        assert_eq!(hold.next([0.0; 2], [1.0; 2]), 1.0);
    }

    #[test]
    fn it_forgets_in_silence_and_when_told() {
        let mut told = Hold::at(RATE);
        after(&mut told, 1_000, [0.1; 2], [1.0; 2]);
        told.silence();
        let mut waited = Hold::at(RATE);
        after(&mut waited, 1_000, [0.1; 2], [1.0; 2]);
        after(&mut waited, 1_000_000, [0.0; 2], [0.0; 2]);
        for hold in [told, waited] {
            assert_eq!([hold.sound, hold.copy], [(0.0, 0.0); 2]);
        }
    }
}
