//! Flanger.

use crate::glide::{Fade, Pace};
use crate::sweep::{Clock, FASTEST, height, turn};
use crate::{Frame, Past, clean, heard, mix, playable, samples, tame, within};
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
    /// How far it sweeps, from 0 to 1. While it is turned, the pitch bends for a moment.
    pub depth: f32,
    /// How much of the copy goes in again, from 0 to 0.95. More rings more, like a pipe. Past a half the sound that
    /// goes in is turned down, so that the loop stays below twice its level.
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
    clock: Clock,
    is_tame: bool,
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
            clock: Clock::at(wanted.rate),
            is_tame: true,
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

    /// As loud as the feedback makes it: up to 20 times the sound (26 dB) at a feedback of 0.95. Songs count on this
    /// level.
    ///
    /// Without it, what enters the loop gets softer as `feedback` goes past a half, so that nothing comes out more than
    /// twice as loud at most.
    #[must_use]
    pub fn at_full_level(self) -> Self {
        Self {
            is_tame: false,
            ..self
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead,
    /// or the next sound begins with the old settings. The sound in it stays. Call [`Flanger::silence`] too if it
    /// should not.
    pub fn jump_to(&mut self, settings: FlangerSettings) {
        self.want(settings);
        self.clock.rate = self.wanted.rate;
        self.amount = self.wanted.amount;
        self.depth = self.wanted.depth;
        self.feedback = self.wanted.feedback;
        self.rate = Fade::still(self.wanted.rate);
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks. The clock of
    /// [`Flanger::step`] starts over.
    pub fn silence(&mut self) {
        self.clock.place = 0.0;
        self.past.silence();
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: FlangerSettings) {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings);
        }
    }

    /// The next frame. It moves by a clock of its own, so `rate` can be turned at any time.
    pub fn step(&mut self, input: Frame, settings: FlangerSettings) -> Frame {
        self.want(settings);
        let turn = self
            .clock
            .tick(self.wanted.rate, self.pace, self.sample_rate);
        self.play(input, Fade::still(turn))
    }

    /// The next frame at a moment of a song: the same time gives the same place in the sweep.
    ///
    /// `seconds` has to be exact and new for every frame, not for every block. Work it out from the number of samples
    /// so far, in `f64`. A jump in time clicks. A new `rate` changes the place, and more so the later it is, which
    /// fades over 50 ms. To turn `rate` by hand, use [`Flanger::step`].
    pub fn step_at(&mut self, input: Frame, settings: FlangerSettings, seconds: f64) -> Frame {
        self.want(settings);
        self.rate.toward(self.wanted.rate, self.pace);
        self.play(input, self.rate.map(|rate| turn(seconds, rate)))
    }

    /// The next frame this far into the sweep.
    fn play(&mut self, input: Frame, turn: Fade<f32>) -> Frame {
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.depth = self.pace.toward(self.depth, self.wanted.depth);
        self.feedback = self.pace.toward(self.feedback, self.wanted.feedback);
        let input = clean(input);
        let copy = turn.hear_frame(|turn| self.copy(*turn));
        let level = if self.is_tame {
            tame(self.feedback)
        } else {
            1.0
        };
        self.past.append([
            heard(input[0] * level + copy[0] * self.feedback),
            heard(input[1] * level + copy[1] * self.feedback),
        ]);
        mix(input, copy, self.amount)
    }

    fn copy(&self, turn: f32) -> Frame {
        let height = height(lfo_triangle(turn));
        let late = (LATE.0 + LATE.1 * self.depth * height) * self.sample_rate;
        self.past.between(late.max(1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_sweep, sharpest_turn, sound};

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

    impl Flanger {
        /// As if it had played for so long.
        fn play_until(&mut self, seconds: f64) {
            self.clock.place = (seconds * f64::from(self.clock.rate)).fract();
        }
    }

    /// How many samples late the copy is while the clock stands still: the middle of what comes back of a click.
    fn late(settings: FlangerSettings, seconds: f64) -> f32 {
        let mut flanger = Flanger::new(settings, RATE);
        (0_u16..500)
            .map(|n| {
                let click = if n == 0 { 1.0 } else { 0.0 };
                f32::from(n) * flanger.step_at([click; 2], settings, seconds)[0]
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
                flanger.step_at(click, settings, 0.25)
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
            let heard = Flanger::new(settings, RATE).step_at([1.0, -1.0], settings, 0.0);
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
            let [heard, _] = turned.step_at(input, asked, seconds);
            let [expected, _] = still.step_at(input, HALF, seconds);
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
                    flanger.step_at(input, if is_turned { turned } else { still }, seconds)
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
            flanger.step_at(input, if is_turned { turned } else { HALF }, seconds)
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
            assert_eq!(
                flanger.step_at(input, HALF, 0.3),
                other.step_at(input, HALF, 0.3)
            );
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
                let frame = flanger.step_at([x; 2], settings, f64::from(wild));
                assert!(frame.iter().all(|x| x.abs() < 3e7), "{wild}: {frame:?}");
            }
            let after = (0..400_000).map(|_| flanger.step_at([0.0; 2], HALF, 0.25));
            assert_eq!(after.last(), Some([0.0; 2]));
        }
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = HALF;
        let mut used = Flanger::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings);
        }
        used.silence();
        let mut new = Flanger::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings);
            assert_eq!(heard, new.step(input, settings), "{n}");
        }
    }

    #[test]
    fn its_own_clock_goes_like_one_from_outside() {
        let (mut own, mut told) = (Flanger::new(HALF, RATE), Flanger::new(HALF, RATE));
        for (n, input) in sound(96_000) {
            let [heard, _] = own.step(input, HALF);
            let [expected, _] = told.step_at(input, HALF, f64::from(n) / f64::from(RATE));
            assert!(
                (heard - expected).abs() < 1e-4,
                "{heard} is not {expected} at {n}"
            );
        }
    }

    #[test]
    fn nothing_clicks_by_its_own_clock_either() {
        let faster = FlangerSettings { rate: 7.0, ..HALF };
        for (still, turned) in [(OFF, HALF), (HALF, OFF), (HALF, faster), (faster, HALF)] {
            let mut effect = Flanger::new(still, RATE);
            let bend = sharpest_turn(RATE, |input, is_turned, _| {
                effect.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 2.0, "{still:?} to {turned:?}: {bend}");
        }
    }

    /// The lowest and the highest pitch of a tone of 440 Hz, from one wave to the next.
    fn pitches(heard: &[f32]) -> (f32, f32) {
        let starts = heard
            .windows(2)
            .zip(0_u16..)
            .filter(|(x, _)| x[0] < 0.0 && x[1] >= 0.0);
        let starts: Vec<f32> = starts
            .map(|(x, n)| f32::from(n) - x[1] / (x[1] - x[0]))
            .collect();
        starts
            .windows(2)
            .map(|x| RATE / (x[1] - x[0]))
            .fold((f32::MAX, 0.0), |(low, high), hz| {
                (hz.min(low), hz.max(high))
            })
    }

    #[test]
    fn a_rate_turned_after_ten_minutes_hardly_bends_the_pitch() {
        let mut flanger = Flanger::new(FlangerSettings { rate: 0.25, ..WET }, RATE);
        flanger.play_until(600.0);
        let heard: Vec<f32> = (0_u16..48_000)
            .map(|n| {
                let tone = (std::f32::consts::TAU * (f32::from(n) * 440.0 / RATE).fract()).sin();
                let rate = 0.25 + f32::from(n) / 4_800_000.0;
                flanger.step([tone; 2], FlangerSettings { rate, ..WET })[0]
            })
            .collect();
        let (low, high) = pitches(&heard[1_000..]);
        assert!(low > 437.0 && high < 443.0, "{low} to {high} Hz");
    }

    #[test]
    fn probe_pitch() {
        for (from, by) in [
            (0.5, 0.1),
            (0.25, 0.1),
            (0.25, 0.25),
            (0.25, 0.01),
            (0.25, 0.003),
            (0.25, 0.03),
            (0.8, 0.05),
            (1.0, 0.5),
        ] {
            for step in [false, true] {
                let mut flanger = Flanger::new(FlangerSettings { rate: from, ..WET }, RATE);
                flanger.play_until(600.0);
                let heard: Vec<f32> = (0_u16..48_000)
                    .map(|n| {
                        let tone =
                            (std::f32::consts::TAU * (f32::from(n) * 440.0 / RATE).fract()).sin();
                        let part = f32::from(n) / 48_000.0;
                        let part = if step {
                            (part * 10.0).floor() / 10.0
                        } else {
                            part
                        };
                        flanger.step(
                            [tone; 2],
                            FlangerSettings {
                                rate: from + by * part,
                                ..WET
                            },
                        )[0]
                    })
                    .collect();
                println!(
                    "PITCH {from} {by} {step} {:?} level {}",
                    pitches(&heard[1_000..]),
                    heard[1000..]
                        .chunks(110)
                        .map(|c| c.iter().fold(0.0_f32, |m, x| m.max(x.abs())))
                        .fold(9.0_f32, f32::min)
                );
            }
        }
    }
}
