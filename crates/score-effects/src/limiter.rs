//! A limiter without delay.

use crate::glide::Pace;
use crate::{Frame, NOTHING, clean, mix, narrow, playable, within};

/// Decibels.
const LOWEST_CEILING: f32 = -60.0;
/// Seconds.
const LONGEST_RELEASE: f32 = 5.0;

/// How the limiter works. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LimiterSettings {
    /// How much of the sound is limited, from 0 for none of it to 1 for all of it. Below 1 the sound can pass the
    /// ceiling.
    pub amount: f32,
    /// The highest level to let through, from -60 to 0 decibels, where 0 is full level.
    pub ceiling: f32,
    /// Seconds until two thirds of what was turned down is back, from 0 to 5. A longer one is cleaner, above all for
    /// bass. A shorter one keeps the rest of the sound louder after a peak, so that it pumps less.
    pub release: f32,
}

impl Default for LimiterSettings {
    fn default() -> Self {
        Self {
            amount: 1.0,
            ceiling: -0.3,
            release: 0.1,
        }
    }
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    /// The highest level, where 1 is full.
    ceiling: f32,
    /// How much of what is turned down still is one sample later.
    hold: f64,
}

impl Shape {
    fn of(settings: LimiterSettings, sample_rate: f32) -> Self {
        let release = within(settings.release, 0.0, LONGEST_RELEASE);
        Self {
            amount: within(settings.amount, 0.0, 1.0),
            ceiling: 10.0_f32.powf(within(settings.ceiling, LOWEST_CEILING, 0.0) / 20.0),
            hold: if release > 0.0 {
                (-1.0 / (f64::from(release) * f64::from(sample_rate))).exp()
            } else {
                0.0
            },
        }
    }
}

/// Turns the sound down the moment it would pass the ceiling, and lets it come back slowly. Left and right always
/// change together, so the sound stays in its place.
///
/// At an `amount` of 1 no sample ever passes a ceiling that stands still, and the sound is not delayed. While the
/// ceiling goes down, nothing passes the older one, and after a fifth of a second it is within 1 dB of the new one.
/// While the amount is on its way, the sound itself comes through. So end with a limiter at an amount of 1 that nobody
/// turns.
///
/// It follows the sound while it is off, and begins turned down when there was a peak just before.
///
/// Between two samples the wave can be higher than both, often by 2 to 5 dB. In front of a converter or an MP3, a
/// ceiling of -1 to -3 dB leaves room for that.
#[derive(Clone, Debug)]
pub struct Limiter {
    sample_rate: f32,
    pace: Pace,
    settings: LimiterSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    ceiling: f32,
    /// How much of the level is taken away, from 0 to 1. What a very loud sound has left is too little for `f32`.
    taken: f64,
}

impl Limiter {
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: LimiterSettings, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let wanted = Shape::of(settings, sample_rate);
        Self {
            sample_rate,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            amount: wanted.amount,
            ceiling: wanted.ceiling,
            taken: 0.0,
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead,
    /// or the next sound begins with the old settings. The sound in it stays. Call [`Limiter::silence`] too if it
    /// should not.
    pub fn jump_to(&mut self, settings: LimiterSettings) {
        self.want(settings);
        self.amount = self.wanted.amount;
        self.ceiling = self.wanted.ceiling;
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks. Nothing is turned down any
    /// more.
    ///
    /// Settings still glide. Call `jump_to` too for a fresh start.
    pub fn silence(&mut self) {
        self.taken = 0.0;
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: LimiterSettings) {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings, self.sample_rate);
        }
    }

    /// The next frame.
    pub fn step(&mut self, input: Frame, settings: LimiterSettings) -> Frame {
        self.want(settings);
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.ceiling = self.pace.toward(self.ceiling, self.wanted.ceiling);
        let input = clean(input);
        let [left, right] = input;
        let level = left.abs().max(right.abs());
        let over = if level > self.ceiling {
            1.0 - f64::from(self.ceiling) / f64::from(level)
        } else {
            0.0
        };
        let taken = over.max(self.taken * self.wanted.hold);
        self.taken = if taken < f64::from(NOTHING) {
            0.0
        } else {
            taken
        };
        let left = narrow(1.0 - self.taken);
        // Rounding can leave a very loud sound a little above the ceiling.
        let limited = input.map(|x| (x * left).clamp(-self.ceiling, self.ceiling));
        mix(input, limited, self.amount)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_turn, sound};

    /// A ceiling of a tenth of full level.
    const LOW: LimiterSettings = LimiterSettings {
        amount: 1.0,
        ceiling: -20.0,
        release: 0.05,
    };
    const OFF: LimiterSettings = LimiterSettings { amount: 0.0, ..LOW };

    fn ceiling(settings: LimiterSettings) -> f32 {
        Shape::of(settings, RATE).ceiling
    }

    /// Loud and soft by turns, never the same twice in a row.
    fn wild_sound() -> impl Iterator<Item = Frame> {
        (0..50_000_u16).map(|n| {
            let loud = [0.01, 0.2, 1.0, 40.0, 1e6][usize::from(n / 7 % 5)];
            let x = (f32::from(n) * 0.77).sin();
            [x * loud, -0.3 * x * loud]
        })
    }

    #[test]
    fn nothing_ever_passes_the_ceiling() {
        for (decibels, release) in [(0.0, 0.1), (-0.3, 0.0), (-20.0, 0.02), (-60.0, 5.0)] {
            let settings = LimiterSettings {
                amount: 1.0,
                ceiling: decibels,
                release,
            };
            let mut limiter = Limiter::new(settings, RATE);
            let most = wild_sound()
                .flat_map(|frame| limiter.step(frame, settings))
                .fold(0.0_f32, |most, x| most.max(x.abs()));
            assert!(most <= ceiling(settings), "{most} at {decibels} dB");
            assert!(most > 0.999 * ceiling(settings), "{most} at {decibels} dB");
        }
    }

    #[test]
    fn nothing_passes_a_ceiling_that_was_lowered_half_a_second_ago() {
        let mut limiter = Limiter::new(LimiterSettings::default(), RATE);
        for frame in wild_sound().take(24_000) {
            limiter.step(frame, LOW);
        }
        for frame in wild_sound() {
            let [left, right] = limiter.step(frame, LOW);
            assert!(left.abs().max(right.abs()) <= ceiling(LOW));
        }
    }

    #[test]
    fn a_sound_below_the_ceiling_stays_as_it_is_and_is_not_late() {
        let mut limiter = Limiter::new(LOW, RATE);
        for x in [0.05, -0.09, 0.02, 0.0, 0.099] {
            assert_eq!(limiter.step([x, -x / 2.0], LOW), [x, -x / 2.0]);
        }
    }

    #[test]
    fn both_sides_are_turned_down_together() {
        let [left, right] = Limiter::new(LOW, RATE).step([0.4, -0.2], LOW);
        assert!((left - 0.1).abs() < 1e-6 && (right + 0.05).abs() < 1e-6);
    }

    #[test]
    fn two_thirds_are_back_after_the_release() {
        let mut limiter = Limiter::new(LOW, RATE);
        limiter.step([1.0; 2], LOW);
        for _ in 0..2_399 {
            limiter.step([0.0; 2], LOW);
        }
        // Nine tenths were taken away, and 37% of those are left.
        let [left, _] = limiter.step([0.01; 2], LOW);
        assert!((left / 0.01 - (1.0 - 0.9 * 0.367_9)).abs() < 1e-3, "{left}");
    }

    #[test]
    fn the_amount_goes_from_the_sound_to_the_limited_sound() {
        for (amount, expected) in [(0.0, 0.5), (0.5, 0.3), (1.0, 0.1)] {
            let settings = LimiterSettings { amount, ..LOW };
            let [left, _] = Limiter::new(settings, RATE).step([0.5; 2], settings);
            assert!((left - expected).abs() < 1e-6, "{left} at {amount}");
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned_at_any_rate() {
        let higher = LimiterSettings {
            ceiling: -12.0,
            ..LOW
        };
        let slower = LimiterSettings {
            release: 1.0,
            ..LOW
        };
        for rate in [8_000.0, 48_000.0, 192_000.0] {
            for (still, turned) in [
                (OFF, LOW),
                (LOW, OFF),
                (LOW, higher),
                (higher, LOW),
                (LOW, slower),
            ] {
                let mut limiter = Limiter::new(still, rate);
                let bend = sharpest_turn(rate, |input, is_turned, _| {
                    limiter.step(input, if is_turned { turned } else { still })
                });
                assert!(bend < 3.0, "{still:?} to {turned:?} at {rate}: {bend}");
            }
        }
    }

    #[test]
    fn settings_turned_on_every_sample_do_not_click() {
        let mut limiter = Limiter::new(OFF, RATE);
        let bend = sharpest_turn(RATE, |input, is_turned, n| {
            let turned = LimiterSettings {
                amount: f32::from(n % 2),
                ceiling: -f32::from(n % 31),
                release: f32::from(n % 97) / 97.0,
            };
            limiter.step(input, if is_turned { turned } else { OFF })
        });
        assert!(bend < 3.0, "{bend}");
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let mut limiter = Limiter::new(
            LimiterSettings {
                ceiling: 0.0,
                ..OFF
            },
            RATE,
        );
        limiter.jump_to(LOW);
        let mut other = Limiter::new(LOW, RATE);
        for frame in wild_sound().take(1_000) {
            assert_eq!(limiter.step(frame, LOW), other.step(frame, LOW));
        }
    }

    #[test]
    fn it_recovers_from_any_sound_and_any_settings() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = LimiterSettings {
                amount: wild,
                ceiling: wild,
                release: wild,
            };
            let mut limiter = Limiter::new(LOW, RATE);
            for x in [f32::NAN, f32::MAX, f32::NEG_INFINITY, 1.0].repeat(5_000) {
                assert!(limiter.step([x; 2], settings)[0].is_finite());
            }
            for _ in 0..48_000 {
                limiter.step([0.0; 2], LOW);
            }
            let [left, _] = limiter.step([0.05; 2], LOW);
            assert!((left - 0.05).abs() < 1e-4, "{left} after {wild}");
            assert!(limiter.taken < 1e-3);
        }
    }

    #[test]
    fn in_the_end_nothing_is_turned_down() {
        let mut limiter = Limiter::new(LOW, 8_000.0);
        limiter.step([1.0; 2], LOW);
        for _ in 0..24_000 {
            limiter.step([0.0; 2], LOW);
        }
        assert_eq!(limiter.taken, 0.0);
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = LOW;
        let mut used = Limiter::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings);
        }
        used.silence();
        let mut new = Limiter::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings);
            assert_eq!(heard, new.step(input, settings), "{n}");
        }
    }

    #[test]
    fn a_sound_far_above_the_ceiling_comes_out_at_the_ceiling() {
        let lowest = LimiterSettings {
            ceiling: -60.0,
            ..LOW
        };
        for level in [1.0, 1e3, 1e5, 1e6] {
            let [left, _] = Limiter::new(lowest, RATE).step([level; 2], lowest);
            assert!(
                (left / ceiling(lowest) - 1.0).abs() < 1e-3,
                "{left} at {level}"
            );
        }
    }

    #[test]
    fn a_long_release_is_as_long_at_the_highest_rate() {
        let slow = LimiterSettings {
            release: 5.0,
            ..LOW
        };
        let mut limiter = Limiter::new(slow, 768_000.0);
        limiter.step([1.0; 2], slow);
        for _ in 0..3_840_000 {
            limiter.step([0.0; 2], slow);
        }
        // Nine tenths were taken away, and 37% of those are left.
        let [left, _] = limiter.step([0.01; 2], slow);
        assert!((left / 0.01 - (1.0 - 0.9 * 0.367_9)).abs() < 1e-3, "{left}");
    }

    #[test]
    fn a_ceiling_on_its_way_down_stays_below_the_older_one_and_is_there_in_a_fifth_of_a_second() {
        let (high, low) = (
            LimiterSettings {
                ceiling: 0.0,
                ..LOW
            },
            LimiterSettings {
                ceiling: -60.0,
                ..LOW
            },
        );
        for rate in [8_000.0, 48_000.0, 192_000.0] {
            let mut limiter = Limiter::new(high, rate);
            for (n, frame) in (0_u16..).zip(wild_sound()) {
                let [left, right] = limiter.step(frame, low);
                let most = left.abs().max(right.abs());
                assert!(most <= 1.0, "{most}");
                let is_there = f32::from(n) > 0.2 * rate;
                assert!(!is_there || most <= 1.122 * ceiling(low), "{most} at {n}");
            }
        }
    }
}
