use crate::glide::{Fade, Pace};
use crate::{Frame, Past, clean, heard, mix, playable, samples, within};

const MOST_REPEATS: f32 = 0.95;
/// Seconds.
const LONGEST: f32 = 60.0;

/// Seconds that some beats take.
///
/// ```
/// // A dotted eighth at 120 beats a minute.
/// assert_eq!(score_effects::beats(0.75, 120.0), 0.375);
/// ```
#[must_use]
pub fn beats(count: f32, per_minute: f32) -> f32 {
    count * 60.0 / per_minute
}

/// How the echoes sound. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EchoSettings {
    /// How much is heard of the echoes, from 0 to 1. At 1 the sound itself is gone.
    pub amount: f32,
    /// Seconds between two echoes. [`beats`] gives them for a tempo.
    pub time: f32,
    /// How loud each echo is next to the one before, from 0 for a single echo to 0.95.
    pub repeats: f32,
}

impl Default for EchoSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            time: 0.25,
            repeats: 0.3,
        }
    }
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    repeats: f32,
    length: usize,
}

impl Shape {
    fn of(settings: EchoSettings, longest: usize, sample_rate: f32) -> Self {
        let time = within(settings.time, 0.0, LONGEST);
        Self {
            amount: within(settings.amount, 0.0, 1.0),
            repeats: within(settings.repeats, 0.0, MOST_REPEATS),
            length: samples(time, sample_rate).clamp(1, longest),
        }
    }
}

/// Echoes: `y(t) = x(t) + repeats * y(t - time)`.
#[derive(Clone, Debug)]
pub struct Echo {
    past: Past<Frame>,
    sample_rate: f32,
    pace: Pace,
    settings: EchoSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    repeats: f32,
    length: Fade<usize>,
}

impl Echo {
    /// Silence, with memory for echoes that are at least `longest` seconds apart, up to a minute.
    #[must_use]
    pub fn new(settings: EchoSettings, longest: f32, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let longest = samples(within(longest, 0.0, LONGEST), sample_rate).max(1);
        let past = Past::silent(longest);
        let wanted = Shape::of(settings, past.longest(), sample_rate);
        Self {
            past,
            sample_rate,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            amount: wanted.amount,
            repeats: wanted.repeats,
            length: Fade::still(wanted.length),
        }
    }

    /// True when it has the memory for echoes this many seconds apart. Longer ones come as late as it can.
    #[must_use]
    pub fn reaches(&self, seconds: f32) -> bool {
        samples(seconds, self.sample_rate) <= self.past.longest()
    }

    /// The next frame.
    pub fn step(&mut self, input: Frame, settings: EchoSettings) -> Frame {
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings, self.past.longest(), self.sample_rate);
        }
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        self.repeats = self.pace.toward(self.repeats, self.wanted.repeats);
        self.length.toward(self.wanted.length, self.pace);
        let input = clean(input);
        let echo = [
            self.length.hear(|length| self.past.ago(*length)[0]),
            self.length.hear(|length| self.past.ago(*length)[1]),
        ];
        let [left, right] = input;
        self.past.append([
            heard(left + echo[0] * self.repeats),
            heard(right + echo[1] * self.repeats),
        ]);
        mix(input, echo, self.amount)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_bend};

    const ALL_WET: EchoSettings = EchoSettings {
        amount: 1.0,
        time: 0.01,
        repeats: 0.5,
    };

    /// What comes after one click.
    fn answer(echo: &mut Echo, settings: EchoSettings, frames: usize) -> Vec<Frame> {
        (0..frames)
            .map(|n| echo.step(if n == 0 { [1.0, -0.5] } else { [0.0; 2] }, settings))
            .collect()
    }

    #[test]
    fn each_echo_is_as_much_softer_as_repeats_says() {
        let heard = answer(&mut Echo::new(ALL_WET, 1.0, RATE), ALL_WET, 2_000);
        let loud: Vec<_> = heard
            .iter()
            .enumerate()
            .filter(|(_, frame)| **frame != [0.0; 2])
            .collect();
        let expected = [
            (480, [1.0, -0.5]),
            (960, [0.5, -0.25]),
            (1_440, [0.25, -0.125]),
            (1_920, [0.125, -0.062_5]),
        ];
        assert_eq!(
            loud,
            expected
                .iter()
                .map(|(n, frame)| (*n, frame))
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn amount_goes_from_the_sound_to_the_echoes() {
        for (amount, dry, wet) in [(0.0, 1.0, 0.0), (0.25, 0.75, 0.25), (1.0, 0.0, 1.0)] {
            let settings = EchoSettings { amount, ..ALL_WET };
            let heard = answer(&mut Echo::new(settings, 1.0, RATE), settings, 481);
            assert_eq!(
                [heard[0][0], heard[480][0]].map(f32::to_bits),
                [dry, wet].map(f32::to_bits)
            );
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned() {
        let still = EchoSettings {
            amount: 0.3,
            time: 0.5,
            repeats: 0.3,
        };
        for turned in [
            EchoSettings {
                amount: 0.9,
                ..still
            },
            EchoSettings {
                time: 0.31,
                ..still
            },
            EchoSettings {
                repeats: 0.9,
                ..still
            },
        ] {
            let mut echo = Echo::new(still, 1.0, RATE);
            let bend = sharpest_bend(|input, is_turned| {
                echo.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 3.0, "{turned:?}: {bend}");
        }
    }

    #[test]
    fn a_new_time_is_reached_in_a_twentieth_of_a_second() {
        let mut echo = Echo::new(ALL_WET, 1.0, RATE);
        let later = EchoSettings {
            time: 0.02,
            ..ALL_WET
        };
        for _ in 0..2_401 {
            echo.step([0.0; 2], later);
        }
        let heard = answer(&mut echo, later, 1_000);
        assert_eq!(heard.iter().position(|frame| *frame != [0.0; 2]), Some(960));
    }

    #[test]
    fn echoes_come_no_later_than_there_is_memory_for() {
        let far = EchoSettings {
            time: 30.0,
            ..ALL_WET
        };
        let mut echo = Echo::new(far, 0.01, RATE);
        assert!(echo.reaches(0.01) && !echo.reaches(30.0));
        assert_eq!(answer(&mut echo, far, 600)[511], [1.0, -0.5]);
    }

    #[test]
    fn nothing_grows_whatever_the_settings() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = EchoSettings {
                amount: wild,
                time: wild,
                repeats: wild,
            };
            let mut echo = Echo::new(settings, 0.1, RATE);
            for input in [f32::NAN, f32::INFINITY, 1.0].repeat(20_000) {
                let frame = echo.step([input; 2], settings);
                assert!(frame.iter().all(|x| x.abs() <= 20.0), "{wild}: {frame:?}");
            }
        }
    }

    #[test]
    fn in_the_end_it_is_silent() {
        let mut echo = Echo::new(ALL_WET, 0.1, RATE);
        let heard = answer(&mut echo, ALL_WET, 48_000);
        assert!(heard[47_000..].iter().all(|frame| *frame == [0.0; 2]));
    }
}
