//! Chorus.

use crate::glide::{Fade, Pace, has_arrived};
use crate::sweep::{Clock, FASTEST, turn};
use crate::{Frame, Past, clean, mix, playable, samples, within};
use prime_osc::lfo_sine;

/// Seconds that a voice is late, and how far that moves at full depth.
const LATE: (f32, f32) = (0.012, 0.003);
const FEWEST_VOICES: f32 = 2.0;
const MOST_VOICES: u8 = 4;

/// How the chorus sounds. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChorusSettings {
    /// How much is heard of the copies, from 0 for none to 1 for nothing else. At 1, where the copies fall together, a
    /// tone gets up to 3 dB louder with two voices and 6 with four.
    pub amount: f32,
    /// How often the pitch goes up and down in a second, from 0 to 50.
    pub rate: f32,
    /// How far it goes, from 0 to 1. While it is turned, the pitch bends for a moment.
    pub depth: f32,
    /// How many copies there are, from 2 to 4. Rounded to a whole number.
    pub voices: f32,
}

impl Default for ChorusSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            rate: 0.8,
            depth: 0.5,
            voices: 3.0,
        }
    }
}

/// The copies, and how fast they move.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Voices {
    count: f32,
    rate: f32,
}

/// The copies at one moment.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Copies {
    count: f32,
    /// How far into its turn the first one is.
    turn: f32,
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    depth: f32,
    voices: Voices,
}

impl Shape {
    fn of(settings: ChorusSettings) -> Self {
        Self {
            amount: within(settings.amount, 0.0, 1.0),
            depth: within(settings.depth, 0.0, 1.0),
            voices: Voices {
                count: within(settings.voices, FEWEST_VOICES, f32::from(MOST_VOICES)).round(),
                rate: within(settings.rate, 0.0, FASTEST),
            },
        }
    }
}

/// Copies whose pitch goes slowly up and down, each at another moment. They are at other places on the left than on the
/// right, which makes them wide.
#[derive(Clone, Debug)]
pub struct Chorus {
    past: Past<Frame>,
    clock: Clock,
    sample_rate: f32,
    pace: Pace,
    settings: ChorusSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    depth: f32,
    voices: Fade<Voices>,
}

impl Chorus {
    /// The longest it looks back, in seconds.
    pub const REACH: f32 = LATE.0 + LATE.1;

    /// Silence, with all the memory it will need.
    ///
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: ChorusSettings, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let wanted = Shape::of(settings);
        Self {
            // One for the value on the other side of a place between two samples, and one for rounding.
            past: Past::silent(samples(Self::REACH, sample_rate) + 2),
            clock: Clock::at(wanted.voices.rate),
            sample_rate,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            amount: wanted.amount,
            depth: wanted.depth,
            voices: Fade::still(wanted.voices),
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead,
    /// or the next sound begins with the old settings. The sound in it stays. Call [`Chorus::silence`] too if it should
    /// not.
    pub fn jump_to(&mut self, settings: ChorusSettings) {
        self.want(settings);
        self.clock.rate = self.wanted.voices.rate;
        self.amount = self.wanted.amount;
        self.depth = self.wanted.depth;
        self.voices = Fade::still(self.wanted.voices);
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks. The clock of
    /// [`Chorus::step`] starts over.
    ///
    /// Settings still glide. Call `jump_to` too for a fresh start.
    pub fn silence(&mut self) {
        self.clock.place = 0.0;
        self.past.silence();
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: ChorusSettings) {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings);
        }
    }

    /// The next frame. It moves by a clock of its own, so `rate` can be turned at any time.
    pub fn step(&mut self, input: Frame, settings: ChorusSettings) -> Frame {
        self.want(settings);
        self.voices.toward(self.wanted.voices, self.pace);
        let rate = self.wanted.voices.rate;
        let turn = self.clock.tick(rate, self.pace, self.sample_rate);
        self.play(
            input,
            self.voices
                .map(|Voices { count, .. }| Copies { count, turn }),
        )
    }

    /// The next frame at a moment of a song: the same time gives the same place in the movement.
    ///
    /// `seconds` has to be exact and new for every frame, not for every block. Work it out from the number of samples
    /// so far, in `f64`. A jump in time clicks. A new `rate` changes the place, and more so the later it is, which
    /// fades over 50 ms. To turn `rate` by hand, use [`Chorus::step`].
    pub fn step_at(&mut self, input: Frame, settings: ChorusSettings, seconds: f64) -> Frame {
        self.want(settings);
        self.voices.toward(self.wanted.voices, self.pace);
        let copies = self.voices.map(|Voices { count, rate }| Copies {
            count,
            turn: turn(seconds, rate),
        });
        self.play(input, copies)
    }

    fn play(&mut self, input: Frame, copies: Fade<Copies>) -> Frame {
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.depth = self.pace.toward(self.depth, self.wanted.depth);
        let input = clean(input);
        let output = if has_arrived(self.amount, 0.0) {
            input
        } else {
            mix(
                input,
                copies.hear_frame(|copies| self.sum(*copies)),
                self.amount,
            )
        };
        self.past.append(input);
        output
    }

    fn sum(&self, Copies { count, turn: now }: Copies) -> Frame {
        let late =
            |turn: f32| (LATE.0 + LATE.1 * self.depth * lfo_sine(turn.fract())) * self.sample_rate;
        let sum = (0..MOST_VOICES)
            .map(f32::from)
            .take_while(|voice| *voice < count)
            .fold([0.0; 2], |[left, right], voice| {
                let turn = now + voice / count;
                [
                    left + self.past.between(late(turn))[0],
                    right + self.past.between(late(turn + 0.25))[1],
                ]
            });
        sum.map(|x| x / count.sqrt())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_sweep, sharpest_turn, sound};

    const WET: ChorusSettings = ChorusSettings {
        amount: 1.0,
        rate: 1.0,
        depth: 1.0,
        voices: 2.0,
    };
    const OFF: ChorusSettings = ChorusSettings { amount: 0.0, ..WET };

    /// Where the copies of a click come out on one side, and how loud, while the clock stands still.
    fn copies(settings: ChorusSettings, seconds: f64, side: usize) -> Vec<(i32, f32)> {
        let mut chorus = Chorus::new(settings, RATE);
        (0..1_000)
            .map(|n| {
                let click = if n == 0 { 1.0 } else { 0.0 };
                (n, chorus.step_at([click; 2], settings, seconds)[side])
            })
            .filter(|(_, x)| *x > 0.01)
            .collect()
    }

    fn assert_copies(heard: &[(i32, f32)], expected: &[(i32, f32)]) {
        let is_near =
            |((n, x), (at, level)): (&(i32, f32), &(i32, f32))| n == at && (x - level).abs() < 0.01;
        assert!(
            heard.len() == expected.len() && heard.iter().zip(expected).all(is_near),
            "{heard:?} is not {expected:?}"
        );
    }

    #[test]
    fn its_copies_are_12_milliseconds_late_and_move_3_either_way() {
        let (one, both) = (0.5_f32.sqrt(), 2.0_f32.sqrt());
        assert_copies(&copies(WET, 0.0, 0), &[(576, both)]);
        assert_copies(&copies(WET, 0.0, 1), &[(432, one), (720, one)]);
        // A quarter of a turn later, this side has come to where the other one was.
        assert_copies(&copies(WET, 7.25, 0), &[(432, one), (720, one)]);
        let half = ChorusSettings { depth: 0.5, ..WET };
        assert_copies(&copies(half, 7.25, 0), &[(504, one), (648, one)]);
        // A twelfth of a turn in, two of three voices are half way up and one is at its lowest.
        let three = ChorusSettings { voices: 3.0, ..WET };
        let third = 3.0_f32.sqrt().recip();
        assert_copies(
            &copies(three, 1.0 / 12.0, 0),
            &[(432, third), (648, 2.0 * third)],
        );
        assert_copies(&copies(three, 0.0, 1), &[(504, 2.0 * third), (720, third)]);
        let four = ChorusSettings { voices: 4.4, ..WET };
        assert_copies(&copies(four, 0.0, 0), &[(432, 0.5), (576, 1.0), (720, 0.5)]);
    }

    #[test]
    fn the_amount_goes_from_the_sound_to_its_copies() {
        for (amount, dry) in [(0.0, 1.0), (0.25, 0.75), (1.0, 0.0)] {
            let settings = ChorusSettings { amount, ..WET };
            let heard = Chorus::new(settings, RATE).step_at([1.0, -1.0], settings, 0.0);
            assert_eq!(heard, [dry, -dry]);
        }
        let quarter = ChorusSettings {
            amount: 0.25,
            ..WET
        };
        let both = 2.0_f32.sqrt() / 4.0;
        assert_copies(&copies(quarter, 0.0, 0), &[(0, 0.75), (576, both)]);
    }

    #[test]
    fn it_sounds_the_same_at_the_same_time_whatever_came_before() {
        let other = ChorusSettings {
            amount: 0.2,
            rate: 3.1,
            depth: 0.3,
            voices: 4.0,
        };
        let (mut turned, mut still) = (Chorus::new(other, RATE), Chorus::new(WET, RATE));
        for (n, input) in sound(60_000) {
            let seconds = f64::from(n) / f64::from(RATE);
            let asked = if n < 10_000 { other } else { WET };
            let heard = turned.step_at(input, asked, seconds);
            let expected = still.step_at(input, WET, seconds);
            assert!(n < 40_000 || heard == expected, "{n}");
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned_at_any_rate() {
        for rate in [8_000.0, 48_000.0, 192_000.0] {
            for (still, turned) in [
                (OFF, WET),
                (WET, OFF),
                (WET, ChorusSettings { depth: 0.0, ..WET }),
                (WET, ChorusSettings { rate: 0.3, ..WET }),
                (WET, ChorusSettings { voices: 4.0, ..WET }),
            ] {
                let mut chorus = Chorus::new(still, rate);
                let bend = sharpest_sweep(rate, |input, is_turned, _, seconds| {
                    chorus.step_at(input, if is_turned { turned } else { still }, seconds)
                });
                assert!(bend < 2.0, "{still:?} to {turned:?} at {rate}: {bend}");
            }
        }
    }

    #[test]
    fn settings_turned_on_every_sample_do_not_click() {
        let mut chorus = Chorus::new(WET, RATE);
        let bend = sharpest_sweep(RATE, |input, is_turned, n, seconds| {
            let turned = ChorusSettings {
                amount: f32::from(n % 2),
                rate: f32::from(n % 97) / 20.0,
                depth: f32::from(n % 3) / 2.0,
                voices: f32::from(2 + n % 3),
            };
            chorus.step_at(input, if is_turned { turned } else { WET }, seconds)
        });
        assert!(bend < 3.0, "{bend}");
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let far = ChorusSettings {
            rate: 3.0,
            depth: 0.0,
            voices: 4.0,
            ..OFF
        };
        let mut chorus = Chorus::new(far, RATE);
        chorus.jump_to(WET);
        let mut other = Chorus::new(WET, RATE);
        for (_, input) in sound(2_000) {
            assert_eq!(
                chorus.step_at(input, WET, 0.3),
                other.step_at(input, WET, 0.3)
            );
        }
    }

    #[test]
    fn it_recovers_from_any_sound_any_setting_and_any_time() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = ChorusSettings {
                amount: wild,
                rate: wild,
                depth: wild,
                voices: wild,
            };
            let mut chorus = Chorus::new(WET, RATE);
            for x in [f32::NAN, f32::MAX, f32::NEG_INFINITY, 1.0].repeat(5_000) {
                let frame = chorus.step_at([x; 2], settings, f64::from(wild));
                assert!(frame.iter().all(|x| x.abs() < 3e6), "{wild}: {frame:?}");
            }
            for _ in 0..800 {
                chorus.step_at([0.0; 2], WET, 0.0);
            }
            assert_eq!(chorus.step_at([0.0; 2], WET, 0.0), [0.0; 2]);
        }
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = WET;
        let mut used = Chorus::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings);
        }
        used.silence();
        let mut new = Chorus::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings);
            assert_eq!(heard, new.step(input, settings), "{n}");
        }
    }

    #[test]
    fn its_own_clock_goes_like_one_from_outside() {
        let (mut own, mut told) = (Chorus::new(WET, RATE), Chorus::new(WET, RATE));
        for (n, input) in sound(96_000) {
            let [heard, _] = own.step(input, WET);
            let [expected, _] = told.step_at(input, WET, f64::from(n) / f64::from(RATE));
            assert!(
                (heard - expected).abs() < 1e-4,
                "{heard} is not {expected} at {n}"
            );
        }
    }

    #[test]
    fn nothing_clicks_by_its_own_clock_either() {
        let faster = ChorusSettings { rate: 7.0, ..WET };
        for (still, turned) in [(OFF, WET), (WET, OFF), (WET, faster), (faster, WET)] {
            let mut effect = Chorus::new(still, RATE);
            let bend = sharpest_turn(RATE, |input, is_turned, _| {
                effect.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 2.0, "{still:?} to {turned:?}: {bend}");
        }
    }
}
