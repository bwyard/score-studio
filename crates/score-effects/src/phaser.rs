//! Phaser.

use crate::glide::{Fade, Pace};
use crate::sweep::{Clock, FASTEST, height, turn};
use crate::{Frame, clean, heard, mix, playable, tame, within};
use prime_osc::lfo_sine;

/// The lowest place of the notches in Hz, and how many octaves they move at full depth.
const PLACE: (f32, f32) = (200.0, 4.0);
const FEWEST_STAGES: f32 = 2.0;
const MOST_STAGES: usize = 12;
const MOST_FEEDBACK: f32 = 0.95;
/// Seconds in which most of a peak is forgotten.
const RECENT: f32 = 0.3;

/// How the phaser sounds. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PhaserSettings {
    /// How much is heard of the turned sound, from 0 for none of it to 1 for nothing else. It is strongest at 0.5.
    pub amount: f32,
    /// How often it sweeps up and down in a second, from 0 to 50.
    pub rate: f32,
    /// How far it sweeps, from 0 to 1.
    pub depth: f32,
    /// How many filters there are in a row, from 2 to 12. Every two of them make a notch. Rounded to a whole number.
    pub stages: f32,
    /// How much of the turned sound goes in again, from 0 to 0.95. More makes it sharper. Past a half the sound that
    /// goes in is turned down, so that the loop stays below twice its level.
    pub feedback: f32,
}

impl Default for PhaserSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            rate: 1.0,
            depth: 0.5,
            stages: 4.0,
            feedback: 0.3,
        }
    }
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    rate: f32,
    depth: f32,
    stages: usize,
    feedback: f32,
}

impl Shape {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_precision_loss,
        clippy::cast_sign_loss,
        reason = "a whole number from 2 to 12"
    )]
    fn of(settings: PhaserSettings) -> Self {
        Self {
            amount: within(settings.amount, 0.0, 1.0),
            rate: within(settings.rate, 0.0, FASTEST),
            depth: within(settings.depth, 0.0, 1.0),
            stages: within(settings.stages, FEWEST_STAGES, MOST_STAGES as f32).round() as usize,
            feedback: within(settings.feedback, 0.0, MOST_FEEDBACK),
        }
    }
}

/// A row of filters that turn the phase and keep the level. Mixed with the sound itself, they leave notches that sweep.
#[derive(Clone, Debug)]
pub struct Phaser {
    clock: Clock,
    is_tame: bool,
    sample_rate: f32,
    pace: Pace,
    settings: PhaserSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    depth: f32,
    feedback: f32,
    rate: Fade<f32>,
    stages: Fade<usize>,
    /// What each stage remembers.
    charges: [Frame; MOST_STAGES],
    /// The loudest that came in lately, and how much of that is left one sample later.
    recent: f32,
    hold: f32,
    /// What came out last.
    last: Frame,
}

impl Phaser {
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: PhaserSettings, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let wanted = Shape::of(settings);
        Self {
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
            stages: Fade::still(wanted.stages),
            charges: Default::default(),
            recent: 0.0,
            hold: (-1.0 / (RECENT * sample_rate)).exp(),
            last: [0.0; 2],
        }
    }

    /// As loud as the feedback makes it: up to 20 times the sound (26 dB) at a feedback of 0.95. Songs count on this
    /// level.
    ///
    /// Without it, what enters the loop gets softer as `feedback` goes past a half, and nothing comes out more than
    /// twice as loud as what came in lately.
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
    /// or the next sound begins with the old settings. The sound in it stays. Call [`Phaser::silence`] too if it should
    /// not.
    pub fn jump_to(&mut self, settings: PhaserSettings) {
        self.want(settings);
        self.clock.rate = self.wanted.rate;
        self.amount = self.wanted.amount;
        self.depth = self.wanted.depth;
        self.feedback = self.wanted.feedback;
        self.rate = Fade::still(self.wanted.rate);
        self.stages = Fade::still(self.wanted.stages);
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks. The clock of
    /// [`Phaser::step`] starts over.
    pub fn silence(&mut self) {
        self.clock.place = 0.0;
        self.charges = Default::default();
        self.last = [0.0; 2];
        self.recent = 0.0;
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: PhaserSettings) {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings);
        }
    }

    /// The next frame. It moves by a clock of its own, so `rate` can be turned at any time.
    pub fn step(&mut self, input: Frame, settings: PhaserSettings) -> Frame {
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
    /// fades over 50 ms. To turn `rate` by hand, use [`Phaser::step`].
    pub fn step_at(&mut self, input: Frame, settings: PhaserSettings, seconds: f64) -> Frame {
        self.want(settings);
        self.rate.toward(self.wanted.rate, self.pace);
        self.play(input, self.rate.map(|rate| turn(seconds, rate)))
    }

    /// The next frame this far into the sweep.
    fn play(&mut self, input: Frame, turn: Fade<f32>) -> Frame {
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.depth = self.pace.toward(self.depth, self.wanted.depth);
        self.feedback = self.pace.toward(self.feedback, self.wanted.feedback);
        self.stages.toward(self.wanted.stages, self.pace);
        let input = clean(input);
        let bend = self.bend(turn);

        let level = if self.is_tame {
            tame(self.feedback)
        } else {
            1.0
        };
        let mut frame = [
            input[0] * level + self.last[0] * self.feedback,
            input[1] * level + self.last[1] * self.feedback,
        ];
        let mut after = [[0.0; 2]; MOST_STAGES];
        let used = self.stages.most();
        // Whatever a stage at rest remembers would be heard when it comes back.
        self.charges
            .iter_mut()
            .skip(used)
            .for_each(|charge| *charge = [0.0; 2]);
        for (charge, after) in self.charges.iter_mut().zip(&mut after).take(used) {
            let out = [bend * frame[0] + charge[0], bend * frame[1] + charge[1]];
            *charge = [
                heard(frame[0] - bend * out[0]),
                heard(frame[1] - bend * out[1]),
            ];
            *after = out;
            frame = out;
        }
        self.last = self
            .stages
            .hear_frame(|stages| after.get(stages - 1).copied().unwrap_or_default());
        if self.is_tame {
            // Filters that sweep fast push a sound together, which makes it louder without any feedback.
            self.recent = heard(self.recent * self.hold)
                .max(input[0].abs())
                .max(input[1].abs());
            let most = 2.0 * self.recent;
            self.last = self.last.map(|x| x.clamp(-most, most));
        }
        mix(input, self.last, self.amount)
    }

    /// How far each stage turns the phase at this moment.
    fn bend(&self, turn: Fade<f32>) -> f32 {
        let height = turn.hear(|turn| height(lfo_sine(*turn)));
        let hz = PLACE.0 * (PLACE.1 * self.depth * height).exp2();
        let turn = (std::f32::consts::PI * (hz / self.sample_rate).min(0.49)).tan();
        (turn - 1.0) / (turn + 1.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_sweep, sharpest_turn, sound};
    use std::f32::consts::TAU;

    const ON: PhaserSettings = PhaserSettings {
        amount: 0.5,
        rate: 1.0,
        depth: 1.0,
        stages: 6.0,
        feedback: 0.6,
    };
    const OFF: PhaserSettings = PhaserSettings { amount: 0.0, ..ON };
    const PLAIN: PhaserSettings = PhaserSettings {
        amount: 1.0,
        stages: 4.0,
        feedback: 0.0,
        ..ON
    };

    /// The loudest that comes out of a steady tone while the clock stands still.
    fn level(settings: PhaserSettings, hz: f32, seconds: f64) -> f32 {
        let mut phaser = Phaser::new(settings, RATE);
        (0_u16..20_000).fold(0.0, |most, n| {
            let x = (TAU * (hz * f32::from(n) / RATE).fract()).sin();
            let [left, right] = phaser.step_at([x, -x], settings, seconds);
            assert!((left + right).abs() < 1e-5);
            if n > 10_000 { left.max(most) } else { most }
        })
    }

    #[test]
    fn by_itself_it_keeps_the_level() {
        for hz in [100.0, 440.0, 5_000.0] {
            let level = level(PLAIN, hz, 0.0);
            assert!((level - 1.0).abs() < 0.01, "{level} at {hz} Hz");
        }
    }

    /// Each stage turns the phase by a quarter at the phaser's place. Two of them cancel the sound there.
    #[test]
    fn it_leaves_its_notch_where_its_depth_and_the_time_put_it() {
        for (depth, seconds, hz) in [
            (1.0, 0.0, 800.0),
            (0.5, 0.0, 400.0),
            (0.5, 3.25, 800.0),
            (1.0, 0.75, 200.0),
        ] {
            let settings = PhaserSettings {
                amount: 0.5,
                stages: 2.0,
                depth,
                ..PLAIN
            };
            let heard = |hz: f32| level(settings, hz, seconds);
            assert!(heard(hz) < 0.01, "{} at {hz} Hz", heard(hz));
            assert!(heard(hz * 4.0) > 0.5 && heard(hz / 4.0) > 0.5);
        }
    }

    #[test]
    fn every_stage_turns_the_phase() {
        // At its place, two stages turn it by half a turn and four by a whole one, which adds to the sound itself.
        for (stages, expected) in [(2.0, 0.0), (4.4, 1.0), (6.0, 0.0), (12.0, 1.0)] {
            let settings = PhaserSettings {
                amount: 0.5,
                stages,
                ..PLAIN
            };
            let level = level(settings, 800.0, 0.0);
            assert!((level - expected).abs() < 0.02, "{level} with {stages}");
        }
    }

    #[test]
    fn it_feeds_its_sound_back_on_both_sides() {
        let settings = PhaserSettings {
            feedback: 0.5,
            ..PLAIN
        };
        let mut phaser = Phaser::new(settings, RATE);
        // A steady level passes every stage as it is, so what is fed back adds up to 1 / (1 - 0.5).
        let heard = (0..20_000).map(|_| phaser.step_at([0.1, -0.2], settings, 0.0));
        let [left, right] = heard.last().expect("a frame");
        assert!((left - 0.2).abs() < 1e-3 && (right + 0.4).abs() < 1e-3);
    }

    #[test]
    fn the_amount_goes_from_the_sound_to_the_turned_sound() {
        let turned = Phaser::new(PLAIN, RATE).step_at([1.0; 2], PLAIN, 0.0)[0];
        assert!(turned < 0.9, "{turned}");
        for amount in [0.0, 0.25, 1.0] {
            let settings = PhaserSettings { amount, ..PLAIN };
            let [left, _] = Phaser::new(settings, RATE).step_at([1.0; 2], settings, 0.0);
            assert!((left - (1.0 - amount + amount * turned)).abs() < 1e-6);
        }
    }

    #[test]
    fn it_sounds_the_same_at_the_same_time_whatever_came_before() {
        let other = PhaserSettings {
            amount: 0.2,
            rate: 3.1,
            depth: 0.3,
            stages: 12.0,
            feedback: 0.1,
        };
        let (mut turned, mut still) = (Phaser::new(other, RATE), Phaser::new(ON, RATE));
        for (n, input) in sound(80_000) {
            let seconds = f64::from(n) / f64::from(RATE);
            let asked = if n < 10_000 { other } else { ON };
            let [heard, _] = turned.step_at(input, asked, seconds);
            let [expected, _] = still.step_at(input, ON, seconds);
            assert!(n < 60_000 || (heard - expected).abs() < 1e-5, "{n}");
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned_at_any_rate() {
        let dry = PhaserSettings {
            feedback: 0.0,
            ..ON
        };
        for rate in [8_000.0, 48_000.0, 192_000.0] {
            for (still, turned) in [
                (OFF, ON),
                (ON, OFF),
                (ON, PhaserSettings { depth: 0.0, ..ON }),
                (ON, PhaserSettings { rate: 0.3, ..ON }),
                (ON, PhaserSettings { stages: 2.0, ..ON }),
                (ON, PhaserSettings { stages: 12.0, ..ON }),
                (ON, dry),
            ] {
                let mut phaser = Phaser::new(still, rate);
                let bend = sharpest_sweep(rate, |input, is_turned, _, seconds| {
                    phaser.step_at(input, if is_turned { turned } else { still }, seconds)
                });
                assert!(bend < 2.0, "{still:?} to {turned:?} at {rate}: {bend}");
            }
        }
    }

    #[test]
    fn settings_turned_on_every_sample_do_not_click() {
        let mut phaser = Phaser::new(ON, RATE);
        let bend = sharpest_sweep(RATE, |input, is_turned, n, seconds| {
            let turned = PhaserSettings {
                amount: f32::from(n % 2),
                rate: f32::from(n % 97) / 20.0,
                depth: f32::from(n % 3) / 2.0,
                stages: f32::from(2 + n % 11),
                feedback: f32::from(n % 5) / 5.0,
            };
            phaser.step_at(input, if is_turned { turned } else { ON }, seconds)
        });
        assert!(bend < 3.0, "{bend}");
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let far = PhaserSettings {
            rate: 3.0,
            depth: 0.0,
            stages: 12.0,
            feedback: 0.0,
            ..OFF
        };
        let mut phaser = Phaser::new(far, RATE);
        phaser.jump_to(ON);
        let mut other = Phaser::new(ON, RATE);
        for (_, input) in sound(2_000) {
            assert_eq!(
                phaser.step_at(input, ON, 0.3),
                other.step_at(input, ON, 0.3)
            );
        }
    }

    #[test]
    fn it_recovers_from_any_sound_any_setting_and_any_time() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = PhaserSettings {
                amount: wild,
                rate: wild,
                depth: wild,
                stages: wild,
                feedback: wild,
            };
            let mut phaser = Phaser::new(ON, RATE);
            for x in [f32::NAN, f32::MAX, f32::NEG_INFINITY, 1.0].repeat(5_000) {
                let frame = phaser.step_at([x; 2], settings, f64::from(wild));
                assert!(frame.iter().all(|x| x.abs() < 1e8), "{wild}: {frame:?}");
            }
            let after = (0..200_000).map(|_| phaser.step_at([0.0; 2], ON, 0.75));
            assert_eq!(after.last(), Some([0.0; 2]));
        }
    }

    /// How loud the silence is when stages that rested for a while come back.
    fn after_a_rest(turn: impl Fn(&mut Phaser, PhaserSettings)) -> f32 {
        let twelve = PhaserSettings {
            stages: 12.0,
            rate: 0.0,
            feedback: 0.0,
            amount: 1.0,
            ..ON
        };
        let two = PhaserSettings {
            stages: 2.0,
            ..twelve
        };
        let mut phaser = Phaser::new(twelve, RATE);
        for (_, input) in sound(48_000) {
            phaser.step_at(input, twelve, 0.0);
        }
        turn(&mut phaser, two);
        for (_, input) in sound(24_000) {
            phaser.step_at(input, two, 0.0);
        }
        for _ in 0..48_000 {
            phaser.step_at([0.0; 2], two, 0.0);
        }
        turn(&mut phaser, twelve);
        (0..48_000)
            .flat_map(|_| phaser.step_at([0.0; 2], twelve, 0.0))
            .fold(0.0, |most, x| most.max(x.abs()))
    }

    #[test]
    fn stages_that_come_back_bring_no_old_sound() {
        let loudest = [after_a_rest(|_, _| {}), after_a_rest(Phaser::jump_to)];
        assert_eq!(loudest, [0.0; 2]);
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = ON;
        let mut used = Phaser::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings);
        }
        used.silence();
        let mut new = Phaser::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings);
            assert_eq!(heard, new.step(input, settings), "{n}");
        }
    }

    #[test]
    fn its_own_clock_goes_like_one_from_outside() {
        let (mut own, mut told) = (Phaser::new(ON, RATE), Phaser::new(ON, RATE));
        for (n, input) in sound(96_000) {
            let [heard, _] = own.step(input, ON);
            let [expected, _] = told.step_at(input, ON, f64::from(n) / f64::from(RATE));
            assert!(
                (heard - expected).abs() < 1e-4,
                "{heard} is not {expected} at {n}"
            );
        }
    }

    #[test]
    fn nothing_clicks_by_its_own_clock_either() {
        let faster = PhaserSettings { rate: 7.0, ..ON };
        for (still, turned) in [(OFF, ON), (ON, OFF), (ON, faster), (faster, ON)] {
            let mut effect = Phaser::new(still, RATE);
            let bend = sharpest_turn(RATE, |input, is_turned, _| {
                effect.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 2.0, "{still:?} to {turned:?}: {bend}");
        }
    }

    #[test]
    fn less_goes_in_when_much_goes_in_again_unless_the_full_level_is_wanted() {
        for (feedback, share) in [(0.0, 1.0), (0.5, 1.0), (0.8, 0.4), (0.95, 0.1)] {
            let settings = PhaserSettings { feedback, ..PLAIN };
            let phaser = || Phaser::new(settings, RATE);
            let tame = phaser().step([0.5, -0.3], settings);
            let full = phaser().at_full_level().step([0.5, -0.3], settings);
            for (tame, full) in tame.into_iter().zip(full) {
                assert!(
                    (tame / full - share).abs() < 1e-5,
                    "{tame} of {full} at {feedback}"
                );
            }
        }
    }
}
