//! Effects that move by themselves. Where they are is a function of the time alone, so nothing can drift.

use crate::bar::pan;
use crate::convert::{exact, narrow};
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::{lfo_sine, lfo_triangle};
use score_effects::{ChorusSettings, FlangerSettings, PhaserSettings};

const FASTEST: f32 = 50.0;
/// A moment of the song.
#[derive(Clone, Copy, Debug)]
pub struct Time {
    pub sample: u64,
    pub sample_rate: f32,
}

impl Time {
    pub fn seconds(self) -> f64 {
        exact(self.sample) / f64::from(self.sample_rate)
    }

    /// Turns so far, without the whole ones.
    fn phase(self, rate: f32) -> f32 {
        narrow((self.seconds() * f64::from(rate)).fract())
    }
}

fn rate(params: Params, usual: f32) -> f32 {
    params.number("rate", 0.0..=FASTEST).unwrap_or(usual)
}

fn depth(params: Params) -> f32 {
    params.number("depth", 0.0..=1.0).unwrap_or(0.5)
}

pub fn chorus(params: Params, amount: f32) -> ChorusSettings {
    ChorusSettings {
        amount,
        rate: rate(params, 0.8),
        depth: depth(params),
        voices: params.number("voices", 2.0..=4.0).unwrap_or(3.0),
    }
}

pub fn flanger(params: Params, amount: f32) -> FlangerSettings {
    FlangerSettings {
        amount,
        rate: rate(params, 0.25),
        depth: depth(params),
        feedback: params.number("feedback", 0.0..=0.95).unwrap_or(0.5),
    }
}

pub fn phaser(params: Params, amount: f32) -> PhaserSettings {
    PhaserSettings {
        amount,
        rate: rate(params, 1.0),
        depth: depth(params),
        stages: params.number("stages", 2.0..=12.0).unwrap_or(4.0),
        feedback: params.number("feedback", 0.0..=0.95).unwrap_or(0.3),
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

    #[test]
    fn a_song_sets_the_chorus() {
        let read = |params: Value| chorus(Params::new(params.as_object().expect("settings")), 0.5);
        assert_eq!(read(json!({})), ChorusSettings::default());
        let expected = ChorusSettings {
            amount: 0.5,
            rate: 2.0,
            depth: 1.0,
            voices: 4.0,
        };
        assert_eq!(
            read(json!({ "rate": 2, "depth": 1, "voices": 4 })),
            expected
        );
    }

    #[test]
    fn a_song_sets_the_flanger() {
        let read = |params: Value| flanger(Params::new(params.as_object().expect("settings")), 0.5);
        assert_eq!(read(json!({})), FlangerSettings::default());
        let expected = FlangerSettings {
            amount: 0.5,
            rate: 2.0,
            depth: 1.0,
            feedback: 0.9,
        };
        assert_eq!(
            read(json!({ "rate": 2, "depth": 1, "feedback": 0.9 })),
            expected
        );
    }

    #[test]
    fn a_song_sets_the_phaser() {
        let read = |params: Value| phaser(Params::new(params.as_object().expect("settings")), 0.5);
        assert_eq!(read(json!({})), PhaserSettings::default());
        let expected = PhaserSettings {
            amount: 0.5,
            rate: 2.0,
            depth: 1.0,
            stages: 8.0,
            feedback: 0.9,
        };
        assert_eq!(
            read(json!({ "rate": 2, "depth": 1, "stages": 8, "feedback": 0.9 })),
            expected
        );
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
