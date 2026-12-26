//! Effects that follow how loud the sound is. Left and right always change together, so the sound stays in its place.
//!
//! The compressor works in decibels, with its attack and release on the gain (Giannoulis, Massberg and Reiss,
//! "Digital dynamic range compressor design", 2012).

use crate::params::Params;
use score_voices::Frame;

/// Quieter than anyone can hear, in decibels.
const FLOOR: f32 = -120.0;
/// A closed gate lets this much through, in decibels.
const CLOSED: f32 = -80.0;
/// Seconds in which a gate forgets a peak. Longer than half a wave of the lowest bass.
const PEAK_SECONDS: f32 = 0.02;

fn decibels(level: f32) -> f32 {
    20.0 * level.max(1e-6).log10()
}

fn ratio(decibels: f32) -> f32 {
    10.0_f32.powf(decibels / 20.0)
}

fn loudest([left, right]: Frame) -> f32 {
    left.abs().max(right.abs())
}

/// Part of the way to go in one sample, to be 63% there after some seconds.
fn pace(seconds: f32, sample_rate: f32) -> f32 {
    if seconds <= 0.0 {
        1.0
    } else {
        1.0 - (-1.0 / (seconds * sample_rate)).exp()
    }
}

/// The pace of a setting in seconds.
fn read_pace(params: Params, name: &str, usual: f32, sample_rate: f32) -> f32 {
    pace(params.number(name, 0.0..=5.0).unwrap_or(usual), sample_rate)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Compressor {
    threshold: f32,
    /// How much of what is above the threshold goes away, from 0 to 1.
    strength: f32,
    knee: f32,
    attack: f32,
    release: f32,
    makeup: f32,
}

impl Compressor {
    pub fn read(params: Params, sample_rate: f32) -> Self {
        Self {
            threshold: params.number("threshold", FLOOR..=0.0).unwrap_or(-24.0),
            strength: 1.0 - 1.0 / params.number("ratio", 1.0..=100.0).unwrap_or(4.0),
            knee: params.number("knee", 0.0..=40.0).unwrap_or(6.0),
            attack: read_pace(params, "attack", 0.003, sample_rate),
            release: read_pace(params, "release", 0.25, sample_rate),
            makeup: ratio(params.number("makeup", 0.0..=40.0).unwrap_or(0.0)),
        }
    }

    /// Decibels to take away from a steady sound of some level.
    fn taken(&self, level: f32) -> f32 {
        let over = level - self.threshold;
        if 2.0 * over <= -self.knee {
            0.0
        } else if 2.0 * over < self.knee {
            self.strength * (over + self.knee / 2.0).powi(2) / (2.0 * self.knee)
        } else {
            self.strength * over
        }
    }

    /// `taken` is how many decibels are being taken away.
    pub fn step(&self, taken: f32, input: Frame) -> (Frame, f32) {
        let wanted = self.taken(decibels(loudest(input)));
        let pace = if wanted > taken {
            self.attack
        } else {
            self.release
        };
        let taken = taken + (wanted - taken) * pace;
        let gain = ratio(-taken) * self.makeup;
        (input.map(|x| x * gain), taken)
    }
}

/// Never lets the sound past its ceiling. It adds no delay, so the track stays in time.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Limiter {
    ceiling: f32,
    release: f32,
}

impl Limiter {
    pub fn read(params: Params, sample_rate: f32) -> Self {
        Self {
            ceiling: ratio(params.number("ceiling", -60.0..=0.0).unwrap_or(-0.3)),
            release: read_pace(params, "release", 0.1, sample_rate),
        }
    }

    /// `reduced` is how much of the level is being taken away, from 0 to 1.
    pub fn step(self, reduced: f32, input: Frame) -> (Frame, f32) {
        let level = loudest(input);
        let wanted = if level > self.ceiling {
            1.0 - self.ceiling / level
        } else {
            0.0
        };
        let reduced = wanted.max(reduced * (1.0 - self.release));
        (input.map(|x| x * (1.0 - reduced)), reduced)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gate {
    threshold: f32,
    slope: f32,
    attack: f32,
    release: f32,
    /// How much of a peak is left after one sample.
    hold: f32,
}

/// What a gate remembers: the last peak, and how far it is open.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Opening {
    peak: f32,
    open: f32,
}

impl Gate {
    pub fn read(params: Params, sample_rate: f32) -> Self {
        Self {
            threshold: params.number("threshold", FLOOR..=0.0).unwrap_or(-40.0),
            slope: params.number("ratio", 1.0..=100.0).unwrap_or(10.0) - 1.0,
            attack: read_pace(params, "attack", 0.001, sample_rate),
            release: read_pace(params, "release", 0.05, sample_rate),
            hold: 1.0 - pace(PEAK_SECONDS, sample_rate),
        }
    }

    pub fn step(&self, Opening { peak, open }: Opening, input: Frame) -> (Frame, Opening) {
        let peak = loudest(input).max(peak * self.hold);
        let under = self.threshold - decibels(peak);
        let wanted = if under <= 0.0 {
            1.0
        } else {
            ratio((-under * self.slope).max(CLOSED))
        };
        let pace = if wanted > open {
            self.attack
        } else {
            self.release
        };
        let open = open + (wanted - open) * pace;
        (input.map(|x| x * open), Opening { peak, open })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    const RATE: f32 = 1_000.0;

    #[expect(
        clippy::needless_pass_by_value,
        reason = "settings read better without a borrow"
    )]
    fn read<T>(params: Value, read: fn(Params, f32) -> T) -> T {
        read(Params::new(params.as_object().expect("settings")), RATE)
    }

    fn assert_near(a: f32, b: f32) {
        assert!((a - b).abs() < 0.01, "{a} is not {b}");
    }

    #[test]
    fn a_compressor_takes_away_what_is_above_its_threshold() {
        let params = json!({ "threshold": -20, "ratio": 4, "knee": 0 });
        let compressor = read(params, Compressor::read);
        for (level, taken) in [(-40.0, 0.0), (-20.0, 0.0), (-12.0, 6.0), (0.0, 15.0)] {
            assert_near(compressor.taken(level), taken);
        }
    }

    #[test]
    fn a_knee_bends_the_curve_without_a_step() {
        let params = json!({ "threshold": -20, "ratio": 2, "knee": 10 });
        let compressor = read(params, Compressor::read);
        for (level, taken) in [
            (-27.0, 0.0),
            (-25.0, 0.0),
            (-20.0, 0.625),
            (-17.5, 1.406),
            (-15.0, 2.5),
            (-13.0, 3.5),
            (-10.0, 5.0),
        ] {
            assert_near(compressor.taken(level), taken);
        }
    }

    #[test]
    fn a_compressor_without_settings_starts_at_24_decibels_below_full() {
        let compressor = read(json!({}), Compressor::read);
        assert_near(compressor.taken(-28.0), 0.0);
        assert_near(compressor.taken(-12.0), 9.0);
    }

    #[test]
    fn a_compressor_moves_at_the_pace_of_its_attack_and_release() {
        let params = json!({ "threshold": -20, "ratio": 100, "knee": 0, "attack": 0.01, "release": 0.1, "makeup": 6 });
        let compressor = read(params, Compressor::read);
        let run = |taken: f32, level: f32, samples: u32| {
            (0..samples).fold(taken, |taken, _| compressor.step(taken, [level, 0.0]).1)
        };
        let settled = 0.99 * 20.0;
        // 63% of the way after the attack, and 37% left after the release.
        assert_near(run(0.0, 1.0, 10) / settled, 0.632);
        assert_near(run(settled, 0.0, 100) / settled, 0.368);
        let (frame, _) = compressor.step(settled, [1.0, -0.5]);
        assert_near(decibels(frame[0]), 6.0 - settled);
        assert_near(frame[1] / frame[0], -0.5);
    }

    #[test]
    fn a_limiter_never_passes_its_ceiling_and_lets_go_again() {
        let limiter = read(
            json!({ "ceiling": -6.0206, "release": 0.01 }),
            Limiter::read,
        );
        let inputs = [0.2, 3.0, 0.7, -8.0, 0.5, 0.4];
        let reduced = inputs.iter().fold(0.0, |reduced, input| {
            let (frame, reduced) = limiter.step(reduced, [*input, 0.1]);
            assert!(frame[0].abs() <= 0.5001, "{input} became {}", frame[0]);
            reduced
        });
        let after = (0..10).fold(reduced, |reduced, _| limiter.step(reduced, [0.0; 2]).1);
        assert_near(after / reduced, 0.368);
        assert_eq!(limiter.step(0.0, [0.4, -0.45]).0, [0.4, -0.45]);
    }

    #[test]
    fn a_limiter_stops_just_below_full_level_unless_told_otherwise() {
        let limiter = read(json!({}), Limiter::read);
        assert_near(decibels(limiter.step(0.0, [2.0, 0.0]).0[0]), -0.3);
    }

    #[test]
    fn a_gate_lets_through_what_is_above_40_decibels_below_full_unless_told_otherwise() {
        let gate = read(json!({}), Gate::read);
        let settled = |decibels: f32| {
            let input = [ratio(decibels); 2];
            (0..2_000)
                .fold(Opening::default(), |state, _| gate.step(state, input).1)
                .open
        };
        assert_near(settled(-39.0), 1.0);
        assert_near(decibels(settled(-42.0)), -18.0);
    }

    #[test]
    fn a_half_open_gate_halves_the_sound() {
        let gate = read(json!({ "attack": 5.0, "release": 5.0 }), Gate::read);
        let half = Opening {
            peak: 0.0,
            open: 0.5,
        };
        let (heard, _) = gate.step(half, [0.4, -0.2]);
        assert!(
            (heard[0] - 0.2).abs() < 0.001 && (heard[1] + 0.1).abs() < 0.001,
            "{heard:?}"
        );
    }

    #[test]
    fn a_gate_opens_for_loud_sound_and_closes_after_it() {
        let params = json!({ "threshold": -20, "ratio": 10, "attack": 0.001, "release": 0.01 });
        let gate = read(params, Gate::read);
        let run = |state: Opening, level: f32, samples: u32| {
            (0..samples).fold(state, |state, _| gate.step(state, [level, level]).1)
        };
        let open = run(Opening::default(), 0.5, 20);
        assert_near(open.open, 1.0);
        assert_near(gate.step(open, [0.5, -0.25]).0[0], 0.5);
        assert_near(gate.step(open, [0.5, -0.25]).0[1], -0.25);
        // It holds through the quiet moments within a wave.
        assert!(run(open, 0.0, 10).open > 0.99);
        // 2 dB below the threshold becomes 20 below it. Far below, it is closed.
        assert_near(decibels(run(open, ratio(-22.0), 2_000).open), -18.0);
        assert_near(decibels(run(open, ratio(-35.0), 2_000).open), CLOSED);
    }
}
