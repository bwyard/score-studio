//! A room.
//!
//! Eight delays feed back into each other through a matrix that keeps the energy (a feedback delay network, after
//! Jot and Chaigne, "Digital delay networks for designing artificial reverberators", 1991). Each loop loses just
//! enough for the sound to fall by 60 dB in the time that `length` says.

use crate::glide::{Fade, Pace, has_arrived};
use crate::{Frame, Past, clean, heard, mix, playable, samples, within};

/// For left and right.
type Pair<T> = [T; 2];

const PAIRS: usize = 4;
/// Seconds each delay takes in the largest room. Unrelated lengths, so that few echoes fall together.
const SECONDS: [Pair<f32>; PAIRS] = [
    [0.040_1, 0.046_9],
    [0.053_3, 0.059_3],
    [0.067_9, 0.073_7],
    [0.083_9, 0.090_7],
];
/// How each pair enters the room and is heard. Other signs, so that the sides are not alike.
const SIGNS: [f32; PAIRS] = [0.5, -0.5, 0.5, -0.5];
/// Seconds of the filters that smear the sound before it enters the room.
const SMEAR: [Pair<f32>; 2] = [[0.004_77, 0.003_59], [0.012_73, 0.009_31]];
const SMEARED: f32 = 0.6;
const LONGEST_WAIT: f32 = 0.5;
/// A third of the highs is left in each loop at no brightness.
const MOST_DAMPING: f32 = 0.7;

/// How the room sounds. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ReverbSettings {
    /// How much is heard of the room, from 0 to 1. At 1 the sound itself is gone.
    pub amount: f32,
    /// Seconds until the sound has fallen by 60 dB, from 0.05 to 30.
    ///
    /// A long room adds up what is held. At 30 seconds and full brightness and amount, a chord can get 6 times as loud,
    /// and a single tone that fits the room 80 times (38 dB), or 160 times (44 dB) at a `size` of 0. Put a
    /// [`Limiter`](crate::Limiter) behind it.
    pub length: f32,
    /// How long the highs stay, from 0, where they go first, to 1, where they go with the rest.
    pub brightness: f32,
    /// From 0 for a small room to 1 for a hall. Says how close the echoes are, not how long they last.
    pub size: f32,
    /// Seconds before the room answers, up to 0.5.
    pub wait: f32,
}

impl Default for ReverbSettings {
    fn default() -> Self {
        Self {
            amount: 0.3,
            length: 2.0,
            brightness: 0.6,
            size: 0.5,
            wait: 0.0,
        }
    }
}

impl ReverbSettings {
    fn within_reach(self) -> Self {
        Self {
            amount: within(self.amount, 0.0, 1.0),
            length: within(self.length, 0.05, 30.0),
            brightness: within(self.brightness, 0.0, 1.0),
            size: within(self.size, 0.0, 1.0),
            wait: within(self.wait, 0.0, LONGEST_WAIT),
        }
    }

    /// How long the loops are next to those of the largest room.
    fn scale(self) -> f32 {
        0.3 + 0.7 * self.size
    }

    /// The most samples that the room can be silent before it sounds again.
    #[must_use]
    pub fn longest_silence(self, sample_rate: f32) -> usize {
        let (settings, sample_rate) = (self.within_reach(), playable(sample_rate));
        let longest = |seconds: &Pair<f32>| seconds[0].max(seconds[1]);
        let line = SECONDS.iter().map(longest).fold(0.0, f32::max) * settings.scale();
        let smears = SMEAR.iter().map(longest).sum::<f32>();
        samples(settings.wait + line + smears, sample_rate)
    }
}

/// How one line goes around.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Loop {
    /// How much of the sound is left after it.
    left: f32,
    length: usize,
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    /// How much of the highs each loop lets through.
    bright: f32,
    wait: usize,
    loops: [Pair<Loop>; PAIRS],
}

impl Shape {
    fn of(settings: ReverbSettings, sample_rate: f32) -> Self {
        let around = |seconds: f32| {
            let seconds = seconds * settings.scale();
            Loop {
                left: 10.0_f32.powf(-3.0 * seconds / settings.length),
                length: samples(seconds, sample_rate).max(1),
            }
        };
        Self::with(settings, sample_rate, SECONDS.map(|pair| pair.map(around)))
    }

    fn with(settings: ReverbSettings, sample_rate: f32, loops: [Pair<Loop>; PAIRS]) -> Self {
        Self {
            amount: settings.amount,
            bright: 1.0 - (1.0 - settings.brightness) * MOST_DAMPING,
            wait: samples(settings.wait, sample_rate) + 1,
            loops,
        }
    }
}

/// One of the delays, on its way to its settings.
#[derive(Clone, Debug)]
struct Line {
    past: Past<f32>,
    /// What it gave last, without some of its highs.
    dull: f32,
    left: f32,
    length: Fade<usize>,
}

impl Line {
    fn silent(longest: usize, Loop { left, length }: Loop) -> Self {
        Self {
            past: Past::silent(longest),
            dull: 0.0,
            left,
            length: Fade::still(length),
        }
    }

    /// What comes out of it now.
    fn leaving(&mut self, bright: f32) -> f32 {
        let late = self.length.hear(|length| self.past.ago(*length));
        self.dull = heard(self.dull + (late - self.dull) * bright);
        self.dull * self.left
    }

    /// One sample closer to where it should be. True when it is there.
    fn turn(&mut self, wanted: Loop, pace: Pace) -> bool {
        self.left = pace.toward(self.left, wanted.left);
        self.length.toward(wanted.length, pace);
        self.length.is_at(wanted.length) && has_arrived(self.left, wanted.left)
    }
}

/// A room, and the sound that is still in it.
#[derive(Clone, Debug)]
pub struct Reverb {
    sample_rate: f32,
    pace: Pace,
    settings: ReverbSettings,
    /// Where the settings lead.
    wanted: Shape,
    /// False when everything has arrived there.
    is_moving: bool,
    amount: f32,
    bright: f32,
    wait: Fade<usize>,
    waits: Pair<Past<f32>>,
    smears: [Pair<(Past<f32>, usize)>; 2],
    lines: [Pair<Line>; PAIRS],
}

impl Reverb {
    /// An empty room. It has memory for every setting, about a quarter of a megabyte at 48 kHz, so that a change while
    /// it plays needs none.
    ///
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: ReverbSettings, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let longest = |seconds: f32| samples(seconds, sample_rate) + 1;
        let settings = settings.within_reach();
        let wanted = Shape::of(settings, sample_rate);
        let [first, second, third, fourth] = SECONDS;
        let [one, two, three, four] = wanted.loops;
        let line = |seconds: f32, around: Loop| Line::silent(longest(seconds), around);
        let pair = |[a, b]: Pair<f32>, [x, y]: Pair<Loop>| [line(a, x), line(b, y)];
        Self {
            sample_rate,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            is_moving: false,
            amount: wanted.amount,
            bright: wanted.bright,
            wait: Fade::still(wanted.wait),
            waits: [LONGEST_WAIT; 2].map(|seconds| Past::silent(longest(seconds))),
            smears: SMEAR.map(|pair| {
                pair.map(|seconds| {
                    let length = samples(seconds, sample_rate).max(1);
                    (Past::silent(longest(seconds)), length)
                })
            }),
            lines: [
                pair(first, one),
                pair(second, two),
                pair(third, three),
                pair(fourth, four),
            ],
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead,
    /// or the next sound begins with the old settings. The sound in it stays. Call [`Reverb::silence`] too if it should
    /// not.
    pub fn jump_to(&mut self, settings: ReverbSettings) {
        self.want(settings);
        self.is_moving = false;
        self.amount = self.wanted.amount;
        self.bright = self.wanted.bright;
        self.wait = Fade::still(self.wanted.wait);
        let loops = self.wanted.loops.iter().flatten();
        for (line, wanted) in self.lines.iter_mut().flatten().zip(loops) {
            line.left = wanted.left;
            line.length = Fade::still(wanted.length);
        }
    }

    /// The next frame.
    pub fn step(&mut self, input: Frame, settings: ReverbSettings) -> Frame {
        self.want(settings);
        if self.is_moving {
            self.turn();
        }
        let input = clean(input);
        let entering = self.enter(input);
        let bright = self.bright;
        let leaving = self
            .lines
            .each_mut()
            .map(|pair| pair.each_mut().map(|line| line.leaving(bright)));
        // A Householder matrix: every line hears all the others, and no energy is lost or added.
        let shared = leaving.iter().flatten().sum::<f32>() * 2.0 / 8.0;
        let mut room = [0.0; 2];
        for ((lines, leaving), sign) in self.lines.iter_mut().zip(leaving).zip(SIGNS) {
            for (((line, leaving), entering), room) in
                lines.iter_mut().zip(leaving).zip(entering).zip(&mut room)
            {
                line.past.append(heard(leaving - shared + entering * sign));
                *room += leaving * sign;
            }
        }
        mix(input, room, self.amount)
    }

    /// Forget all sound, which is as quick as a step. While something is heard, that clicks.
    ///
    /// Settings still glide. Call `jump_to` too for a fresh start.
    pub fn silence(&mut self) {
        self.waits.iter_mut().for_each(Past::silence);
        for (past, _) in self.smears.iter_mut().flatten() {
            past.silence();
        }
        for line in self.lines.iter_mut().flatten() {
            line.past.silence();
            line.dull = 0.0;
        }
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: ReverbSettings) {
        if self.settings == settings {
            return;
        }
        let settings = settings.within_reach();
        if self.settings == settings {
            return;
        }
        let loops_stay = has_arrived(self.settings.length, settings.length)
            && has_arrived(self.settings.size, settings.size);
        self.wanted = if loops_stay {
            Shape::with(settings, self.sample_rate, self.wanted.loops)
        } else {
            Shape::of(settings, self.sample_rate)
        };
        self.settings = settings;
        self.is_moving = true;
    }

    /// Bring everything one sample closer to the settings.
    fn turn(&mut self) {
        let (wanted, pace) = (&self.wanted, self.pace);
        self.amount = pace.toward(self.amount, wanted.amount);
        self.bright = pace.toward(self.bright, wanted.bright);
        self.wait.toward(wanted.wait, pace);
        let mut is_there = self.wait.is_at(wanted.wait)
            && has_arrived(self.amount, wanted.amount)
            && has_arrived(self.bright, wanted.bright);
        let loops = wanted.loops.iter().flatten();
        for (line, wanted) in self.lines.iter_mut().flatten().zip(loops) {
            is_there &= line.turn(*wanted, pace);
        }
        self.is_moving = !is_there;
    }

    /// The sound as it enters the room: later, and smeared.
    fn enter(&mut self, input: Frame) -> Frame {
        let mut sides = input;
        for (side, line) in sides.iter_mut().zip(&mut self.waits) {
            line.append(*side);
            *side = self.wait.hear(|wait| line.ago(*wait));
        }
        for smears in &mut self.smears {
            for (side, (line, length)) in sides.iter_mut().zip(smears) {
                // An all-pass filter: every pitch stays as loud, but not at once.
                let late = line.ago(*length);
                let fed = heard(*side - SMEARED * late);
                line.append(fed);
                *side = late + SMEARED * fed;
            }
        }
        sides
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_bend, sound};

    const ROOM: ReverbSettings = ReverbSettings {
        amount: 1.0,
        length: 2.0,
        brightness: 0.5,
        size: 0.5,
        wait: 0.0,
    };

    /// What the room answers to one click.
    fn answer(settings: ReverbSettings, seconds: f32) -> Vec<Frame> {
        let mut room = Reverb::new(settings, RATE);
        (0..samples(seconds, RATE))
            .map(|n| room.step([if n == 0 { 1.0 } else { 0.0 }; 2], settings))
            .collect()
    }

    fn energy(frames: &[Frame]) -> f32 {
        frames.iter().flatten().map(|x| x * x).sum()
    }

    #[test]
    fn the_sound_falls_by_60_decibels_in_the_time_given() {
        for seconds in [0.5_f32, 2.0, 6.0] {
            let params = ReverbSettings {
                length: seconds,
                brightness: 1.0,
                ..ROOM
            };
            let heard = answer(params, seconds + 0.2);
            let at = |moment: f32| {
                let start = samples(moment * seconds, RATE);
                energy(&heard[start..start + 4_800])
            };
            let fallen = 10.0 * (at(0.1) / at(0.8)).log10();
            let measured = 60.0 * 0.7 / fallen;
            assert!((measured - 1.0).abs() < 0.08, "{measured} of {seconds} s");
        }
    }

    #[test]
    fn it_knows_how_long_it_can_be_silent() {
        // The wait, the longest delay in a room of this size, and the longest of each smear.
        for (size, wait, seconds) in [
            (1.0, 0.5, 0.5 + 0.090_7 + 0.004_77 + 0.012_73),
            (0.5, 0.0, 0.65 * 0.090_7 + 0.004_77 + 0.012_73),
        ] {
            let settings = ReverbSettings { size, wait, ..ROOM };
            assert!(
                settings
                    .longest_silence(RATE)
                    .abs_diff(samples(seconds, RATE))
                    <= 1
            );
        }
    }

    /// An all-pass filter gives back all the energy that enters it.
    #[test]
    fn smearing_neither_adds_nor_takes_energy() {
        let mut room = Reverb::new(ROOM, RATE);
        let heard: Vec<Frame> = (0..samples(0.5, RATE))
            .map(|n| room.enter(if n == 0 { [1.0, -0.5] } else { [0.0; 2] }))
            .collect();
        let side = |side: usize| heard.iter().map(|frame| frame[side].powi(2)).sum::<f32>();
        assert!((side(0) - 1.0).abs() < 1e-3, "{}", side(0));
        assert!((side(1) - 0.25).abs() < 1e-3, "{}", side(1));
    }

    #[test]
    fn the_room_is_as_loud_as_its_loops_say() {
        for (decay, seconds) in [(0.5_f32, 1.0), (2.0, 3.0)] {
            // On the way round, about 42 ms in a room of this size, a click loses this much of its energy.
            let lost = 1.0 - 10.0_f32.powf(-6.0 * 0.65 * 0.064_5 / decay);
            // Each side hears its four lines at half their level: a quarter of the energy.
            // Echoes that fall together make it a little more or less.
            let expected = 2.0 * 0.25 * (1.0 - lost) / lost;
            let heard = energy(&answer(
                ReverbSettings {
                    length: decay,
                    brightness: 1.0,
                    ..ROOM
                },
                seconds,
            ));
            assert!(
                (0.67..1.5).contains(&(heard / expected)),
                "{heard}, not {expected}"
            );
        }
    }

    #[test]
    fn a_shorter_length_is_heard_at_once() {
        let long = ReverbSettings {
            length: 10.0,
            ..ROOM
        };
        let short = ReverbSettings {
            length: 0.1,
            ..ROOM
        };
        let mut room = Reverb::new(long, RATE);
        let mut left_over = |settings: ReverbSettings| {
            (0..samples(0.3, RATE))
                .map(|n| room.step(if n == 0 { [1.0; 2] } else { [0.0; 2] }, settings))
                .collect::<Vec<_>>()
        };
        left_over(long);
        let heard = left_over(short);
        let end = &heard[samples(0.25, RATE)..];
        assert!(energy(end) < 1e-6, "{}", energy(end));
    }

    #[test]
    fn highs_go_first() {
        let bright = |brightness: f32| {
            let heard = answer(ReverbSettings { brightness, ..ROOM }, 1.0);
            let late = &heard[samples(0.6, RATE)..];
            let changes = late.windows(2).map(|two| (two[1][0] - two[0][0]).powi(2));
            changes.sum::<f32>() / energy(late)
        };
        assert!(bright(0.0) < 0.3 * bright(1.0));
    }

    #[test]
    fn the_room_answers_after_the_wait_and_not_before() {
        let first = |params: ReverbSettings| {
            let heard = answer(params, 0.5);
            let first = heard.iter().position(|frame| energy(&[*frame]) > 1e-9);
            first.expect("a sound")
        };
        let soon = first(ReverbSettings { size: 0.0, ..ROOM });
        let later = first(ReverbSettings {
            size: 0.0,
            wait: 0.1,
            ..ROOM
        });
        assert_eq!(later - soon, 4_800);
        assert!(soon > 400 && soon < 1_500, "{soon}");
    }

    #[test]
    fn echoes_become_too_dense_to_tell_apart() {
        let heard = answer(
            ReverbSettings {
                brightness: 1.0,
                ..ROOM
            },
            0.5,
        );
        let window = &heard[samples(0.3, RATE)..samples(0.35, RATE)];
        let usual = energy(window) / 4_800.0;
        // Noise has about a third of its samples beyond its usual level. Separate echoes have far fewer.
        let beyond = window.iter().flatten().filter(|x| x.powi(2) > usual);
        let beyond = beyond.count();
        assert!(beyond > 1_100, "{beyond} of 4800");
    }

    #[test]
    fn left_and_right_are_not_alike() {
        let heard = answer(ROOM, 1.0);
        let together: f32 = heard.iter().map(|[a, b]| a * b).sum();
        assert!((2.0 * together / energy(&heard)).abs() < 0.2);
    }

    #[test]
    fn nothing_grows_whatever_the_settings() {
        for params in [
            ReverbSettings {
                length: 30.0,
                size: 1.0,
                brightness: 1.0,
                ..ROOM
            },
            ReverbSettings {
                length: 0.0,
                size: 0.0,
                brightness: 0.0,
                ..ROOM
            },
        ] {
            let heard = answer(params, 3.0);
            assert!(heard.iter().flatten().all(|x| x.abs() < 1.0));
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned() {
        let still = ReverbSettings {
            amount: 0.3,
            ..ROOM
        };
        for turned in [
            ReverbSettings {
                amount: 0.8,
                ..still
            },
            ReverbSettings {
                length: 6.0,
                ..still
            },
            ReverbSettings {
                brightness: 1.0,
                ..still
            },
            ReverbSettings { size: 0.9, ..still },
            ReverbSettings { wait: 0.1, ..still },
        ] {
            let mut room = Reverb::new(still, RATE);
            let bend = sharpest_bend(|input, is_turned| {
                room.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 3.0, "{turned:?}: {bend}");
        }
    }

    /// A room that was turned to its settings is the same as one that began with them.
    #[test]
    fn a_turned_setting_arrives() {
        let turned = ReverbSettings {
            amount: 0.7,
            length: 1.0,
            brightness: 0.9,
            size: 0.8,
            wait: 0.05,
        };
        let mut room = Reverb::new(ROOM, RATE);
        for _ in 0..48_000 {
            room.step([0.0; 2], turned);
        }
        let heard: Vec<Frame> = (0..samples(0.5, RATE))
            .map(|n| room.step([if n == 0 { 1.0 } else { 0.0 }; 2], turned))
            .collect();
        assert!(heard == answer(turned, 0.5));
    }

    #[test]
    fn a_wait_turned_by_itself_arrives_and_then_nothing_moves() {
        let later = ReverbSettings { wait: 0.1, ..ROOM };
        let mut room = Reverb::new(ROOM, RATE);
        for _ in 0..2_402 {
            room.step([0.0; 2], later);
        }
        assert!(!room.is_moving);
        assert!(room.wait.is_at(samples(0.1, RATE) + 1));
    }

    /// The signs of the lines cancel in the matrix, all but the little by which the loops differ. So for a steady push
    /// every line rings almost as if it were alone.
    #[test]
    fn a_steady_push_goes_around_each_line_by_itself() {
        let settings = ReverbSettings {
            length: 0.5,
            ..ROOM
        };
        let heard = answer(settings, 2.0);
        for side in [0, 1] {
            let sum: f32 = heard.iter().map(|frame| frame[side]).sum();
            let expected: f32 = SECONDS
                .iter()
                .map(|pair| {
                    let left =
                        10.0_f32.powf(-3.0 * pair[side] * settings.scale() / settings.length);
                    0.25 * left / (1.0 - left)
                })
                .sum();
            assert!((sum / expected - 1.0).abs() < 0.03, "{sum}, not {expected}");
        }
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let turned = ReverbSettings {
            amount: 0.7,
            length: 1.0,
            brightness: 0.9,
            size: 0.8,
            wait: 0.05,
        };
        let mut room = Reverb::new(ROOM, RATE);
        room.jump_to(turned);
        assert!(!room.is_moving);
        let heard: Vec<Frame> = (0..samples(0.5, RATE))
            .map(|n| room.step([if n == 0 { 1.0 } else { 0.0 }; 2], turned))
            .collect();
        assert!(heard == answer(turned, 0.5));
    }

    #[test]
    fn turned_on_every_sample_it_neither_clicks_nor_grows() {
        let sizes = |n: u16| ReverbSettings {
            amount: 0.5,
            length: 30.0,
            size: f32::from(n % 97) / 97.0,
            ..ROOM
        };
        for rate in [8_000.0, RATE, 192_000.0] {
            let mut room = Reverb::new(sizes(0), rate);
            let mut n = 0_u16;
            let bend = sharpest_bend(|input, is_turned| {
                n = n.wrapping_add(u16::from(is_turned));
                let frame = room.step(input, sizes(n));
                assert!(frame[0].abs() < 3.0);
                frame
            });
            assert!(bend < 4.0, "{bend} at {rate}");
        }
    }

    #[test]
    fn no_sound_is_too_loud_to_recover_from() {
        let mut room = Reverb::new(
            ReverbSettings {
                length: 0.3,
                ..ROOM
            },
            RATE,
        );
        for _ in 0..20_000 {
            assert!(room.step([f32::MAX; 2], room.settings)[0].is_finite());
        }
        let after: Vec<Frame> = (0..samples(5.0, RATE))
            .map(|_| room.step([0.0; 2], room.settings))
            .collect();
        assert!(after.iter().flatten().all(|x| x.is_finite()));
        assert_eq!(after.last(), Some(&[0.0; 2]));
    }

    #[test]
    fn values_that_are_no_numbers_do_no_harm() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = ReverbSettings {
                amount: wild,
                length: wild,
                brightness: wild,
                size: wild,
                wait: wild,
            };
            let mut room = Reverb::new(settings, RATE);
            for input in [f32::NAN, f32::INFINITY, 0.1].repeat(5_000) {
                let frame = room.step([input; 2], settings);
                assert!(frame.iter().all(|x| x.abs() < 20.0), "{wild}: {frame:?}");
            }
        }
    }

    #[test]
    fn in_the_end_it_is_silent() {
        let heard = answer(
            ReverbSettings {
                length: 0.3,
                ..ROOM
            },
            4.0,
        );
        assert!(
            heard[samples(3.5, RATE)..]
                .iter()
                .all(|frame| *frame == [0.0; 2])
        );
    }

    #[test]
    fn after_silence_it_is_as_good_as_new() {
        let settings = ReverbSettings {
            amount: 1.0,
            ..ReverbSettings::default()
        };
        let mut used = Reverb::new(settings, RATE);
        for (_, input) in sound(30_000) {
            used.step(input, settings);
        }
        used.silence();
        let mut new = Reverb::new(settings, RATE);
        for (n, input) in sound(20_000) {
            let heard = used.step(input, settings);
            assert_eq!(heard, new.step(input, settings), "{n}");
        }
    }
}
