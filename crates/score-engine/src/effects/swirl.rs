//! Effects that move by themselves. Where they are is a function of the time alone, so nothing can drift.

use crate::bar::pan;
use crate::convert::{exact, narrow, whole};
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::{lfo_sine, lfo_triangle};
use score_effects::Past;

const FASTEST: f32 = 50.0;
/// Seconds a chorus voice is late, and how far that moves at full depth.
const CHORUS: (f32, f32) = (0.012, 0.003);
/// The shortest delay of a flanger in seconds, and how much longer it gets at full depth.
const FLANGER: (f32, f32) = (0.000_3, 0.007);
/// The lowest place of a phaser's notches in Hz, and how many octaves they move at full depth.
const PHASER: (f32, f32) = (200.0, 4.0);
const MOST_STAGES: usize = 12;

/// A moment of the song.
#[derive(Clone, Copy, Debug)]
pub struct Time {
    pub sample: u64,
    pub sample_rate: f32,
}

impl Time {
    /// Turns so far, without the whole ones.
    fn phase(self, rate: f32) -> f32 {
        let seconds = exact(self.sample) / f64::from(self.sample_rate);
        narrow((seconds * f64::from(rate)).fract())
    }
}

fn rate(params: Params, usual: f32) -> f32 {
    params.number("rate", 0.0..=FASTEST).unwrap_or(usual)
}

fn depth(params: Params) -> f32 {
    params.number("depth", 0.0..=1.0).unwrap_or(0.5)
}

/// From -1 to 1, as from 0 to 1.
fn height(value: f32) -> f32 {
    f32::midpoint(value, 1.0)
}

/// Copies whose pitch goes slowly up and down, each at another moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Chorus {
    rate: f32,
    depth: f32,
    voices: f32,
}

impl Chorus {
    pub fn read(params: Params) -> Self {
        Self {
            rate: rate(params, 0.8),
            depth: depth(params),
            voices: params.number("voices", 2.0..=4.0).unwrap_or(3.0).round(),
        }
    }

    /// The longest it looks back, in seconds.
    pub const REACH: f32 = CHORUS.0 + CHORUS.1;

    /// The voices are at other places on the left than on the right, which makes them wide.
    pub fn at(&self, past: &Past<Frame>, time: Time) -> Frame {
        let now = time.phase(self.rate);
        let late = |turn: f32| {
            (CHORUS.0 + CHORUS.1 * self.depth * lfo_sine(turn.fract())) * time.sample_rate
        };
        let sum = (0..4_u8)
            .map(f32::from)
            .take_while(|voice| *voice < self.voices)
            .fold([0.0; 2], |[left, right], voice| {
                let turn = now + voice / self.voices;
                [
                    left + past.between(late(turn))[0],
                    right + past.between(late(turn + 0.25))[1],
                ]
            });
        sum.map(|x| x / self.voices.sqrt())
    }
}

/// A copy so close behind that the two cancel each other at evenly spaced pitches, which sweep.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Flanger {
    rate: f32,
    depth: f32,
    pub feedback: f32,
}

impl Flanger {
    pub fn read(params: Params) -> Self {
        Self {
            rate: rate(params, 0.25),
            depth: depth(params),
            feedback: params.number("feedback", 0.0..=0.95).unwrap_or(0.5),
        }
    }

    /// The longest it looks back, in seconds.
    pub const REACH: f32 = FLANGER.0 + FLANGER.1;

    pub fn at(&self, past: &Past<Frame>, time: Time) -> Frame {
        let height = height(lfo_triangle(time.phase(self.rate)));
        let late = (FLANGER.0 + FLANGER.1 * self.depth * height) * time.sample_rate;
        past.between(late.max(1.0))
    }
}

/// A row of all-pass filters. Mixed with the dry sound, they leave notches that sweep.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Phaser {
    rate: f32,
    depth: f32,
    stages: usize,
    feedback: f32,
}

/// What a phaser remembers: each stage for left and right, and its last output.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stages {
    charges: [Frame; MOST_STAGES],
    last: Frame,
}

impl Phaser {
    pub fn read(params: Params) -> Self {
        let stages = params.number("stages", 2.0..=12.0).unwrap_or(4.0);
        Self {
            rate: rate(params, 1.0),
            depth: depth(params),
            stages: whole(f64::from(stages.round())) as usize,
            feedback: params.number("feedback", 0.0..=0.95).unwrap_or(0.3),
        }
    }

    pub fn step(&self, state: Stages, input: Frame, time: Time) -> (Frame, Stages) {
        let height = height(lfo_sine(time.phase(self.rate)));
        let hz = PHASER.0 * (PHASER.1 * self.depth * height).exp2();
        let turn = (std::f32::consts::PI * (hz / time.sample_rate).min(0.49)).tan();
        let a = (turn - 1.0) / (turn + 1.0);
        let fed = [
            input[0] + state.last[0] * self.feedback,
            input[1] + state.last[1] * self.feedback,
        ];
        let mut charges = state.charges;
        let last = charges
            .iter_mut()
            .take(self.stages)
            .fold(fed, |frame, charge| {
                let out = [a * frame[0] + charge[0], a * frame[1] + charge[1]];
                *charge = [frame[0] - a * out[0], frame[1] - a * out[1]];
                out
            });
        (last, Stages { charges, last })
    }
}

/// Moves the whole sound from side to side.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AutoPan {
    rate: f32,
    depth: f32,
    triangle: bool,
}

impl AutoPan {
    pub fn read(params: Params) -> Self {
        Self {
            rate: rate(params, 1.0),
            depth: depth(params),
            triangle: params
                .one_of("shape", &[("sine", false), ("triangle", true)])
                .unwrap_or(false),
        }
    }

    pub fn at(&self, [left, right]: Frame, time: Time) -> Frame {
        let shape = if self.triangle {
            lfo_triangle
        } else {
            lfo_sine
        };
        let [a, b] = pan(self.depth * shape(time.phase(self.rate)));
        [left * a, right * b]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    const RATE: f32 = 48_000.0;

    #[expect(
        clippy::needless_pass_by_value,
        reason = "settings read better without a borrow"
    )]
    fn read<T>(params: Value, read: fn(Params) -> T) -> T {
        read(Params::new(params.as_object().expect("settings")))
    }

    fn time(sample: u64) -> Time {
        Time {
            sample,
            sample_rate: RATE,
        }
    }

    /// A past in which every value says how many samples ago it was.
    fn ages() -> Past<Frame> {
        const LENGTH: u16 = 1_000;
        (0..LENGTH).fold(Past::silent(usize::from(LENGTH)), |mut past, n| {
            past.append([f32::from(LENGTH - n); 2]);
            past
        })
    }

    #[test]
    fn chorus_voices_are_a_little_late_and_move_apart() {
        let chorus = read(json!({ "depth": 1, "rate": 1, "voices": 2 }), Chorus::read);
        let past = ages();
        for sample in [0, 5_000, 12_000, 31_000] {
            // Two voices half a turn apart cancel each other's movement, so what is left is the middle.
            for sum in chorus.at(&past, time(sample)) {
                let middle = sum * 2.0_f32.sqrt() / 2.0;
                assert!((middle - 0.012 * RATE).abs() < 0.1, "{middle} at {sample}");
            }
        }
        let three = read(json!({ "depth": 1, "rate": 1, "voices": 3 }), Chorus::read);
        assert!((three.at(&past, time(0))[0] - 0.012 * RATE * 3.0_f32.sqrt()).abs() < 0.1);
    }

    #[test]
    fn a_chorus_looks_back_as_far_as_it_says() {
        // The voices of the least number, each when it is latest: 12 and 3 milliseconds.
        assert!((Chorus::REACH - 0.015).abs() < 1e-6);
    }

    #[test]
    fn a_chorus_without_depth_stands_still() {
        let still = read(json!({ "depth": 0 }), Chorus::read);
        let past = ages();
        assert_eq!(still.at(&past, time(0)), still.at(&past, time(9_999)));
    }

    #[test]
    fn a_flanger_sweeps_between_its_shortest_and_longest_delay() {
        let flanger = read(json!({ "depth": 1, "rate": 1 }), Flanger::read);
        let past = ages();
        let all = (0..48).map(|n| flanger.at(&past, time(n * 1_000))[0]);
        let (least, most) = all.fold((f32::MAX, 0.0_f32), |(a, b), x| (a.min(x), b.max(x)));
        assert!((least - 0.000_3 * RATE).abs() < 0.1, "{least}");
        assert!((most - 0.007_3 * RATE).abs() < 0.1, "{most}");
        assert!((most - Flanger::REACH * RATE).abs() < 0.1, "{most}");

        let half = read(json!({ "depth": 0.5, "rate": 1 }), Flanger::read);
        let all = (0..48).map(|n| half.at(&past, time(n * 1_000))[0]);
        let most = all.fold(0.0_f32, f32::max);
        assert!((most - 0.003_8 * RATE).abs() < 0.1, "{most}");
    }

    #[test]
    fn a_phaser_without_feedback_turns_the_phase_and_keeps_the_level() {
        let params = json!({ "feedback": 0, "rate": 0, "stages": 4, "depth": 0 });
        let phaser = read(params, Phaser::read);
        let start = (0.0_f32, 0.0_f32, 0.0_f32, Stages::default());
        let (dry, wet, both, end) = (0_u16..20_000).fold(start, |(dry, wet, both, state), n| {
            let x = (std::f32::consts::TAU * (440.0 * f32::from(n) / RATE).fract()).sin();
            let (out, state) = phaser.step(state, [x, -x], time(0));
            assert!((out[0] + out[1]).abs() < 1e-5);
            (dry + x * x, wet + out[0] * out[0], both + x * out[0], state)
        });
        assert!((wet / dry - 1.0).abs() < 0.01, "{wet} is not {dry}");
        assert!(both / dry < 0.9, "the phase did not turn");
        let used = end.charges.iter().filter(|[left, _]| left.abs() > 0.0);
        assert_eq!(used.count(), 4);
    }

    /// Each stage turns the phase by a quarter at the phaser's place. Two of them cancel the dry sound there.
    #[test]
    fn a_phaser_leaves_its_notch_where_its_depth_puts_it() {
        // At the start of a turn it is half way up its 4 octaves above 200 Hz, times the depth.
        for (depth, hz) in [(1.0, 800.0), (0.5, 400.0)] {
            let params = json!({ "feedback": 0, "rate": 0, "stages": 2, "depth": depth });
            let phaser = read(params, Phaser::read);
            let left = |hz: f32| {
                let start = (0.0_f32, Stages::default());
                let (most, _) = (0_u16..20_000).fold(start, |(most, state), n| {
                    let x = (std::f32::consts::TAU * (hz * f32::from(n) / RATE).fract()).sin();
                    let ([wet, _], state) = phaser.step(state, [x, -x], time(0));
                    let heard = (x + wet).abs() / 2.0;
                    (if n > 10_000 { most.max(heard) } else { most }, state)
                });
                most
            };
            assert!(left(hz) < 0.01, "{} at {hz} Hz", left(hz));
            assert!(left(hz * 4.0) > 0.5 && left(hz / 4.0) > 0.5);
        }
    }

    #[test]
    fn a_phaser_feeds_its_sound_back_on_both_sides() {
        let params = json!({ "feedback": 0.5, "rate": 0, "depth": 1 });
        let phaser = read(params, Phaser::read);
        // A steady level passes every stage as it is, so what is fed back adds up to 1 / (1 - 0.5).
        let heard = (0..20_000).fold(([0.0; 2], Stages::default()), |(_, state), _| {
            phaser.step(state, [0.1, -0.2], time(0))
        });
        let [left, right] = heard.0;
        assert!((left - 0.2).abs() < 1e-3, "{left}");
        assert!((right + 0.4).abs() < 1e-3, "{right}");
    }

    #[test]
    fn autopan_goes_from_side_to_side_with_the_time() {
        let pan = read(json!({ "depth": 1, "rate": 1 }), AutoPan::read);
        let loud = 2.0_f32.sqrt();
        let places = [
            (0, [1.0, 1.0]),
            (12_000, [0.0, loud]),
            (36_000, [loud, 0.0]),
        ];
        for (sample, [left, right]) in places {
            let heard = pan.at([1.0, 1.0], time(sample));
            assert!(
                (heard[0] - left).abs() < 1e-3 && (heard[1] - right).abs() < 1e-3,
                "{heard:?} at {sample}"
            );
        }
        // Twice as fast, it is there in half the time.
        let fast = read(json!({ "depth": 1, "rate": 2 }), AutoPan::read);
        let [left, right] = fast.at([1.0, 1.0], time(6_000));
        assert!(left.abs() < 1e-3 && (right - loud).abs() < 1e-3);
        let triangle = read(json!({ "depth": 1, "shape": "triangle" }), AutoPan::read);
        assert_ne!(triangle, pan);
        assert_ne!(
            triangle.at([1.0, 1.0], time(4_000)),
            pan.at([1.0, 1.0], time(4_000))
        );
    }
}
