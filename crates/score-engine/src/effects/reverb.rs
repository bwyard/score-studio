//! A room.
//!
//! Eight delays feed back into each other through a matrix that keeps the energy (a feedback delay network, after
//! Jot and Chaigne, "Digital delay networks for designing artificial reverberators", 1991). Each loop loses just
//! enough for the sound to fall by 60 dB in the time that `decay` says.

use crate::convert::whole;
use crate::params::Params;
use crate::sound::Frame;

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
/// A third of the highs is left in each loop at full damping.
const MOST_DAMPING: f32 = 0.7;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reverb {
    /// Seconds until the sound has fallen by 60 dB.
    decay: f32,
    /// Seconds before the room answers.
    wait: f32,
    size: f32,
    /// How much faster the highs go, from 0 to 1.
    damp: f32,
}

impl Reverb {
    pub fn read(params: Params) -> Self {
        let size = params
            .number("size", 0.0..=1.0)
            .or_else(|| params.number("roomSize", 0.0..=1.0))
            .unwrap_or(0.5);
        Self {
            // Without a time, a larger room rings for longer.
            decay: params
                .number("decay", 0.05..=30.0)
                .unwrap_or(0.4 + 3.2 * size),
            wait: params.number("preDelay", 0.0..=LONGEST_WAIT).unwrap_or(0.0),
            size: 0.3 + 0.7 * size,
            damp: params.number("damp", 0.0..=1.0).unwrap_or(0.4),
        }
    }

    /// Samples it can stay silent before sounding again.
    pub fn longest_gap(&self, sample_rate: f32) -> usize {
        let longest = |seconds: &Pair<f32>| seconds[0].max(seconds[1]);
        let line = SECONDS.iter().map(longest).fold(0.0, f32::max) * self.size;
        let smears = SMEAR.iter().map(longest).sum::<f32>();
        samples(self.wait + line + smears, sample_rate)
    }
}

fn samples(seconds: f32, sample_rate: f32) -> usize {
    whole(f64::from(seconds * sample_rate).round()) as usize
}

/// The recent past of one side.
#[derive(Clone, Debug)]
struct Line {
    values: Box<[f32]>,
    now: usize,
}

impl Line {
    fn silent(longest: usize) -> Self {
        Self {
            values: vec![0.0; (longest + 1).next_power_of_two()].into(),
            now: 0,
        }
    }

    fn at(&self, time: usize) -> usize {
        time & (self.values.len() - 1)
    }

    /// The value `samples` before the next one.
    fn ago(&self, samples: usize) -> f32 {
        let place = self.at(self.now.wrapping_sub(samples));
        self.values.get(place).copied().unwrap_or(0.0)
    }

    fn append(&mut self, value: f32) {
        let place = self.at(self.now);
        if let Some(oldest) = self.values.get_mut(place) {
            *oldest = value;
        }
        self.now = self.now.wrapping_add(1);
    }
}

/// One delay, as the settings make it.
#[derive(Clone, Copy, Debug)]
struct Loop {
    length: usize,
    /// How much of the sound is left after it.
    left: f32,
}

/// Everything that depends only on the settings.
#[derive(Clone, Copy, Debug)]
struct Shape {
    loops: [Pair<Loop>; PAIRS],
    smears: [Pair<usize>; 2],
    wait: usize,
    /// How much of the highs each loop lets through.
    bright: f32,
}

impl Shape {
    fn of(settings: Reverb, sample_rate: f32) -> Self {
        let around = |seconds: f32| {
            let seconds = seconds * settings.size;
            Loop {
                length: samples(seconds, sample_rate).max(1),
                left: 10.0_f32.powf(-3.0 * seconds / settings.decay),
            }
        };
        let smear = |seconds: f32| samples(seconds, sample_rate).max(1);
        Self {
            loops: SECONDS.map(|pair| pair.map(around)),
            smears: SMEAR.map(|pair| pair.map(smear)),
            wait: samples(settings.wait, sample_rate),
            bright: 1.0 - settings.damp * MOST_DAMPING,
        }
    }
}

/// The sound that is still in the room.
#[derive(Clone, Debug)]
pub struct Room {
    settings: Reverb,
    shape: Shape,
    lines: [Pair<Line>; PAIRS],
    smears: [Pair<Line>; 2],
    waits: Pair<Line>,
    /// What each line gave last, without some of its highs.
    dull: [Pair<f32>; PAIRS],
}

impl Room {
    /// Has memory for every setting, so that a change while it plays needs none.
    pub fn new(settings: Reverb, sample_rate: f32) -> Self {
        let line = |seconds: f32| Line::silent(samples(seconds, sample_rate));
        Self {
            settings,
            shape: Shape::of(settings, sample_rate),
            lines: SECONDS.map(|pair| pair.map(line)),
            smears: SMEAR.map(|pair| pair.map(line)),
            waits: [LONGEST_WAIT; 2].map(line),
            dull: [[0.0; 2]; PAIRS],
        }
    }

    /// Only the room, without the dry sound. In place, because a room is too large to copy for every sample.
    pub fn step(&mut self, settings: Reverb, input: Frame, sample_rate: f32) -> Frame {
        if self.settings != settings {
            self.settings = settings;
            self.shape = Shape::of(settings, sample_rate);
        }
        let entering = self.enter(input);
        let shape = self.shape;
        let mut heard = [[0.0; 2]; PAIRS];
        for (((heard, lines), dull), loops) in heard
            .iter_mut()
            .zip(&self.lines)
            .zip(&mut self.dull)
            .zip(shape.loops)
        {
            for (((heard, line), dull), Loop { length, left }) in
                heard.iter_mut().zip(lines).zip(dull).zip(loops)
            {
                *dull += (line.ago(length) - *dull) * shape.bright;
                *heard = *dull * left;
            }
        }
        // A Householder matrix: every line hears all the others, and no energy is lost or added.
        let shared = heard.iter().flatten().sum::<f32>() * 2.0 / 8.0;
        let mut output = [0.0; 2];
        for ((lines, heard), sign) in self.lines.iter_mut().zip(heard).zip(SIGNS) {
            for (((line, heard), entering), output) in
                lines.iter_mut().zip(heard).zip(entering).zip(&mut output)
            {
                line.append(heard - shared + entering * sign);
                *output += heard * sign;
            }
        }
        output
    }

    /// The sound as it enters the room: later, and smeared.
    fn enter(&mut self, input: Frame) -> Frame {
        let mut sides = input;
        for (side, line) in sides.iter_mut().zip(&mut self.waits) {
            line.append(*side);
            *side = line.ago(self.shape.wait + 1);
        }
        for (lines, lengths) in self.smears.iter_mut().zip(self.shape.smears) {
            for ((side, line), length) in sides.iter_mut().zip(lines).zip(lengths) {
                // An all-pass filter: every pitch stays as loud, but not at once.
                let late = line.ago(length);
                let fed = *side - SMEARED * late;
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
    use serde_json::{Value, json};

    const RATE: f32 = 48_000.0;

    /// What the room answers to one click.
    #[expect(
        clippy::needless_pass_by_value,
        reason = "settings read better without a borrow"
    )]
    fn answer(params: Value, seconds: f32) -> Vec<Frame> {
        let settings = Reverb::read(Params::new(params.as_object().expect("settings")));
        let mut room = Room::new(settings, RATE);
        (0..samples(seconds, RATE))
            .map(|n| {
                let click = if n == 0 { 1.0 } else { 0.0 };
                room.step(settings, [click; 2], RATE)
            })
            .collect()
    }

    fn energy(frames: &[Frame]) -> f32 {
        frames.iter().flatten().map(|x| x * x).sum()
    }

    #[test]
    fn the_sound_falls_by_60_decibels_in_the_time_given() {
        for seconds in [0.5_f32, 2.0, 6.0] {
            let params = json!({ "decay": seconds, "damp": 0 });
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
    fn a_larger_room_rings_for_longer_unless_the_song_gives_a_time() {
        let decay =
            |params: Value| Reverb::read(Params::new(params.as_object().expect("settings"))).decay;
        for (size, seconds) in [(0.0, 0.4), (0.5, 2.0), (1.0, 3.6)] {
            assert!((decay(json!({ "size": size })) - seconds).abs() < 1e-5);
        }
        assert!((decay(json!({ "size": 1, "decay": 1.5 })) - 1.5).abs() < 1e-5);
    }

    #[test]
    fn it_knows_how_long_it_can_be_silent() {
        // The wait, the longest delay in a room of this size, and the longest of each smear.
        for (size, wait, seconds) in [
            (1.0, 0.5, 0.5 + 0.090_7 + 0.004_77 + 0.012_73),
            (0.5, 0.0, 0.65 * 0.090_7 + 0.004_77 + 0.012_73),
        ] {
            let params = json!({ "size": size, "preDelay": wait });
            let reverb = Reverb::read(Params::new(params.as_object().expect("settings")));
            assert!(reverb.longest_gap(RATE).abs_diff(samples(seconds, RATE)) <= 1);
        }
    }

    /// An all-pass filter gives back all the energy that enters it.
    #[test]
    fn smearing_neither_adds_nor_takes_energy() {
        let settings = Reverb::read(Params::new(json!({}).as_object().expect("settings")));
        let mut room = Room::new(settings, RATE);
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
            let heard = energy(&answer(json!({ "decay": decay, "damp": 0 }), seconds));
            assert!(
                (0.67..1.5).contains(&(heard / expected)),
                "{heard}, not {expected}"
            );
        }
    }

    #[test]
    fn a_change_of_settings_is_heard_at_once() {
        let read = |params: Value| Reverb::read(Params::new(params.as_object().expect("settings")));
        let (long, short) = (read(json!({ "decay": 10 })), read(json!({ "decay": 0.1 })));
        let mut room = Room::new(long, RATE);
        let mut left_over = |settings: Reverb| {
            (0..samples(0.3, RATE))
                .map(|n| room.step(settings, if n == 0 { [1.0; 2] } else { [0.0; 2] }, RATE))
                .collect::<Vec<_>>()
        };
        left_over(long);
        let heard = left_over(short);
        let end = &heard[samples(0.25, RATE)..];
        assert!(energy(end) < 1e-6, "{}", energy(end));
    }

    #[test]
    fn highs_go_first() {
        let bright = |damp: u8| {
            let heard = answer(json!({ "damp": damp }), 1.0);
            let late = &heard[samples(0.6, RATE)..];
            let changes = late.windows(2).map(|two| (two[1][0] - two[0][0]).powi(2));
            changes.sum::<f32>() / energy(late)
        };
        assert!(bright(1) < 0.3 * bright(0));
    }

    #[test]
    fn the_room_answers_after_the_wait_and_not_before() {
        let first = |params: Value| {
            let heard = answer(params, 0.5);
            let first = heard.iter().position(|frame| energy(&[*frame]) > 1e-9);
            first.expect("a sound")
        };
        let soon = first(json!({ "size": 0 }));
        let later = first(json!({ "size": 0, "preDelay": 0.1 }));
        assert_eq!(later - soon, 4_800);
        assert!(soon > 400 && soon < 1_500, "{soon}");
    }

    #[test]
    fn echoes_become_too_dense_to_tell_apart() {
        let heard = answer(json!({ "decay": 2, "damp": 0 }), 0.5);
        let window = &heard[samples(0.3, RATE)..samples(0.35, RATE)];
        let usual = energy(window) / 4_800.0;
        // Noise has about a third of its samples beyond its usual level. Separate echoes have far fewer.
        let beyond = window.iter().flatten().filter(|x| x.powi(2) > usual);
        let beyond = beyond.count();
        assert!(beyond > 1_100, "{beyond} of 4800");
    }

    #[test]
    fn left_and_right_are_not_alike() {
        let heard = answer(json!({}), 1.0);
        let together: f32 = heard.iter().map(|[a, b]| a * b).sum();
        assert!((2.0 * together / energy(&heard)).abs() < 0.2);
    }

    #[test]
    fn nothing_grows_whatever_the_settings() {
        for params in [
            json!({ "decay": 30, "size": 1, "damp": 0 }),
            json!({ "decay": 0, "size": 0, "damp": 1 }),
        ] {
            let heard = answer(params, 3.0);
            assert!(heard.iter().flatten().all(|x| x.abs() < 1.0));
        }
    }
}
