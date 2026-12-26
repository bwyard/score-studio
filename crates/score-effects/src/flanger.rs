//! Flanger.

use crate::glide::{Fade, Pace};
use crate::sweep::{FASTEST, height, turn};
use crate::{Frame, Past, clean, heard, mix, playable, samples, within};
use prime_osc::lfo_triangle;

/// The shortest delay in seconds, and how much longer it gets at full depth.
const LATE: (f32, f32) = (0.000_3, 0.007);
const MOST_FEEDBACK: f32 = 0.95;

/// How the flanger sounds. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FlangerSettings {
    /// How much is heard of the copy, from 0 for none of it to 1 for nothing else. It is strongest at 0.5.
    pub amount: f32,
    /// How often it sweeps up and down in a second, from 0 to 50.
    pub rate: f32,
    /// How far it sweeps, from 0 to 1.
    pub depth: f32,
    /// How much of the copy goes in again, from 0 to 0.95. More rings more, like a pipe.
    pub feedback: f32,
}

impl Default for FlangerSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            rate: 0.25,
            depth: 0.5,
            feedback: 0.5,
        }
    }
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    rate: f32,
    depth: f32,
    feedback: f32,
}

impl Shape {
    fn of(settings: FlangerSettings) -> Self {
        Self {
            amount: within(settings.amount, 0.0, 1.0),
            rate: within(settings.rate, 0.0, FASTEST),
            depth: within(settings.depth, 0.0, 1.0),
            feedback: within(settings.feedback, 0.0, MOST_FEEDBACK),
        }
    }
}

/// A copy so close behind that the two cancel each other at evenly spaced pitches, which sweep.
#[derive(Clone, Debug)]
pub struct Flanger {
    past: Past<Frame>,
    sample_rate: f32,
    pace: Pace,
    settings: FlangerSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    depth: f32,
    feedback: f32,
    rate: Fade<f32>,
}

impl Flanger {
    /// The longest it looks back, in seconds.
    pub const REACH: f32 = LATE.0 + LATE.1;

    /// Silence, with all the memory it will need.
    ///
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: FlangerSettings, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let wanted = Shape::of(settings);
        Self {
            // One for the value on the other side of a place between two samples, and one for rounding.
            past: Past::silent(samples(Self::REACH, sample_rate) + 2),
            sample_rate,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            amount: wanted.amount,
            depth: wanted.depth,
            feedback: wanted.feedback,
            rate: Fade::still(wanted.rate),
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead, or
    /// the next sound begins with the old settings. The sound in it stays. Call [`Flanger::silence`] too if it should not.
    pub fn jump_to(&mut self, settings: FlangerSettings) {
        self.want(settings);
        self.amount = self.wanted.amount;
        self.depth = self.wanted.depth;
        self.feedback = self.wanted.feedback;
        self.rate = Fade::still(self.wanted.rate);
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks.
    pub fn silence(&mut self) {
        self.past.silence();
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: FlangerSettings) {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings);
        }
    }

    /// The next frame. `seconds` is the time on any clock that runs on evenly, such as the samples so far divided by the
    /// sample rate. The same time gives the same place in the sweep, and a jump in time clicks.
    pub fn step(&mut self, input: Frame, settings: FlangerSettings, seconds: f64) -> Frame {
        self.want(settings);
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.depth = self.pace.toward(self.depth, self.wanted.depth);
        self.feedback = self.pace.toward(self.feedback, self.wanted.feedback);
        self.rate.toward(self.wanted.rate, self.pace);
        let input = clean(input);
        let copy = self.rate.hear_frame(|rate| self.copy(*rate, seconds));
        self.past.append([
            heard(input[0] + copy[0] * self.feedback),
            heard(input[1] + copy[1] * self.feedback),
        ]);
        mix(input, copy, self.amount)
    }

    /// The copy as it is at this rate.
    fn copy(&self, rate: f32, seconds: f64) -> Frame {
        let height = height(lfo_triangle(turn(seconds, rate)));
        let late = (LATE.0 + LATE.1 * self.depth * height) * self.sample_rate;
        self.past.between(late.max(1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_sweep, sound};

    const WET: FlangerSettings = FlangerSettings {
        amount: 1.0,
        rate: 1.0,
        depth: 1.0,
        feedback: 0.0,
    };
    const HALF: FlangerSettings = FlangerSettings {
        amount: 0.5,
        feedback: 0.7,
        ..WET
    };
    const OFF: FlangerSettings = FlangerSettings {
        amount: 0.0,
        ..HALF
    };

    /// How many samples late the copy is while the clock stands still: the middle of what comes back of a click.
    fn late(settings: FlangerSettings, seconds: f64) -> f32 {
        let mut flanger = Flanger::new(settings, RATE);
        (0_u16..500)
            .map(|n| {
                let click = if n == 0 { 1.0 } else { 0.0 };
                f32::from(n) * flanger.step([click; 2], settings, seconds)[0]
            })
            .sum()
    }

    #[test]
    fn it_sweeps_between_its_shortest_and_longest_delay() {
        let half = FlangerSettings { depth: 0.5, ..WET };
        let still = FlangerSettings { depth: 0.0, ..WET };
        for (settings, seconds, milliseconds) in [
            (WET, 0.25, 7.3),
            (WET, 0.75, 0.3),
            (WET, 5.0, 3.8),
            (half, 0.25, 3.8),
            (still, 0.25, 0.3),
        ] {
            let late = late(settings, seconds);
            let expected = milliseconds * RATE / 1_000.0;
            assert!((late - expected).abs() < 0.1, "{late} is not {expected}");
        }
        assert!((Flanger::REACH - 0.007_3).abs() < 1e-6);
    }

    #[test]
    fn what_goes_in_again_comes_back_softer_each_time() {
        // The longest delay at this sample rate is a whole number of samples, 73.
        let settings = FlangerSettings {
            feedback: 0.5,
            ..WET
        };
        let mut flanger = Flanger::new(settings, 10_000.0);
        let heard: Vec<Frame> = (0..300)
            .map(|n| {
                let click = if n == 0 { [1.0, -0.5] } else { [0.0; 2] };
                flanger.step(click, settings, 0.25)
            })
            .collect();
        for (n, level) in [(73, 1.0), (146, 0.5), (219, 0.25)] {
            let [left, right] = heard[n];
            assert!((left - level).abs() < 0.01, "{left} at {n}");
            assert!((right + level / 2.0).abs() < 0.01, "{right} at {n}");
        }
    }

    #[test]
    fn the_amount_goes_from_the_sound_to_its_copy() {
        for (amount, dry) in [(0.0, 1.0), (0.25, 0.75), (1.0, 0.0)] {
            let settings = FlangerSettings { amount, ..WET };
            let heard = Flanger::new(settings, RATE).step([1.0, -1.0], settings, 0.0);
            assert_eq!(heard, [dry, -dry]);
        }
    }

    #[test]
    fn it_sounds_the_same_at_the_same_time_whatever_came_before() {
        let other = FlangerSettings {
            amount: 0.2,
            rate: 3.1,
            depth: 0.3,
            feedback: 0.1,
        };
        let (mut turned, mut still) = (Flanger::new(other, RATE), Flanger::new(HALF, RATE));
        for (n, input) in sound(80_000) {
            let seconds = f64::from(n) / f64::from(RATE);
            let asked = if n < 10_000 { other } else { HALF };
            let [heard, _] = turned.step(input, asked, seconds);
            let [expected, _] = still.step(input, HALF, seconds);
            assert!(n < 60_000 || (heard - expected).abs() < 1e-6, "{n}");
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned_at_any_rate() {
        let dry = FlangerSettings {
            feedback: 0.0,
            ..HALF
        };
        for rate in [8_000.0, 48_000.0, 192_000.0] {
            for (still, turned) in [
                (OFF, HALF),
                (HALF, OFF),
                (HALF, FlangerSettings { depth: 0.0, ..HALF }),
                (HALF, FlangerSettings { rate: 0.3, ..HALF }),
                (HALF, dry),
            ] {
                let mut flanger = Flanger::new(still, rate);
                let bend = sharpest_sweep(rate, |input, is_turned, _, seconds| {
                    flanger.step(input, if is_turned { turned } else { still }, seconds)
                });
                assert!(bend < 2.0, "{still:?} to {turned:?} at {rate}: {bend}");
            }
        }
    }

    #[test]
    fn settings_turned_on_every_sample_do_not_click() {
        let mut flanger = Flanger::new(HALF, RATE);
        let bend = sharpest_sweep(RATE, |input, is_turned, n, seconds| {
            let turned = FlangerSettings {
                amount: f32::from(n % 2),
                rate: f32::from(n % 97) / 20.0,
                depth: f32::from(n % 3) / 2.0,
                feedback: f32::from(n % 5) / 5.0,
            };
            flanger.step(input, if is_turned { turned } else { HALF }, seconds)
        });
        assert!(bend < 3.0, "{bend}");
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let far = FlangerSettings {
            rate: 3.0,
            depth: 0.0,
            feedback: 0.0,
            ..OFF
        };
        let mut flanger = Flanger::new(far, RATE);
        flanger.jump_to(HALF);
        let mut other = Flanger::new(HALF, RATE);
        for (_, input) in sound(2_000) {
            assert_eq!(flanger.step(input, HALF, 0.3), other.step(input, HALF, 0.3));
        }
    }

    #[test]
    fn it_recovers_from_any_sound_any_setting_and_any_time() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = FlangerSettings {
                amount: wild,
                rate: wild,
                depth: wild,
                feedback: wild,
            };
            let mut flanger = Flanger::new(HALF, RATE);
            for x in [f32::NAN, f32::MAX, f32::NEG_INFINITY, 1.0].repeat(5_000) {
                let frame = flanger.step([x; 2], settings, f64::from(wild));
                assert!(frame.iter().all(|x| x.abs() < 3e7), "{wild}: {frame:?}");
            }
            let after = (0..400_000).map(|_| flanger.step([0.0; 2], HALF, 0.25));
            assert_eq!(after.last(), Some([0.0; 2]));
        }
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = HALF;
        let mut used = Flanger::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings, 0.3);
        }
        used.silence();
        let mut new = Flanger::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings, 0.3);
            assert_eq!(heard, new.step(input, settings, 0.3), "{n}");
        }
    }
}
