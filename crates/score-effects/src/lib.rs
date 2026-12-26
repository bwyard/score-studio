//! Effects, one stereo frame at a time: [`Reverb`], [`Echo`], [`Chorus`], [`Flanger`], [`Phaser`], [`Distortion`] and
//! [`Limiter`].
//!
//! An effect takes all of its memory in `new`. After that nothing allocates, so `step` can run on an audio thread. The
//! settings are given with every frame, and a changed one glides to its new value instead of
//! clicking: a level goes two thirds of the way in 20 ms, and a length fades in over 50 ms.
//!
//! ```
//! use score_effects::{Echo, EchoSettings, Reverb, ReverbSettings, beats};
//!
//! let room = ReverbSettings { amount: 0.4, length: 3.0, ..ReverbSettings::default() };
//! let echoes = EchoSettings { time: beats(0.75, 120.0), ..EchoSettings::default() };
//! let mut reverb = Reverb::new(room, 48_000.0);
//! let mut echo = Echo::new(echoes, 4.0, 48_000.0);
//!
//! // A mono sound goes to both sides, and the room makes them differ.
//! let sound = 0.5;
//! let [left, right] = reverb.step(echo.step([sound; 2], echoes), room);
//! # assert!(left > 0.0 && right > 0.0);
//! ```
//!
//! At an `amount` of 0 an effect is off. To play one like a key, leave it in its place and turn the amount.
//!
//! Chorus, flanger and phaser move with the time, which can come from any clock that runs on evenly. Without a song,
//! count the samples:
//!
//! ```
//! use score_effects::{Chorus, ChorusSettings};
//!
//! let mut chorus = Chorus::new(ChorusSettings::default(), 48_000.0);
//! for n in 0..480_u32 {
//!     let is_held = n > 100;
//!     let settings = ChorusSettings { amount: if is_held { 0.5 } else { 0.0 }, ..ChorusSettings::default() };
//!     let frame = chorus.step([0.2; 2], settings, f64::from(n) / 48_000.0);
//!     # assert!(frame[0] > 0.0);
//! }
//! ```

#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::float_cmp,
        clippy::manual_assert_eq,
        reason = "exact comparisons on purpose, and failures that must not print every sample"
    )
)]

mod chorus;
mod distortion;
mod echo;
mod flanger;
mod glide;
mod limiter;
mod past;
mod phaser;
mod reverb;
mod sweep;
#[cfg(test)]
mod test_support;

pub use chorus::{Chorus, ChorusSettings};
pub use distortion::{Curve, Distortion, DistortionSettings};
pub use echo::{Echo, EchoSettings, beats};
pub use flanger::{Flanger, FlangerSettings};
pub use limiter::{Limiter, LimiterSettings};
pub use past::Past;
pub use phaser::{Phaser, PhaserSettings};
pub use reverb::{Reverb, ReverbSettings};

/// Left and right.
pub type Frame = [f32; 2];

/// Far below anything audible. Echoes that never quite end would become numbers that processors are slow with.
const NOTHING: f32 = 1e-15;

/// Far above full level, which is 1.
const LOUDEST: f32 = 1e6;

/// Kept within the range. What is not a number becomes the lowest value.
fn within(value: f32, lowest: f32, highest: f32) -> f32 {
    if value.is_nan() {
        lowest
    } else {
        value.clamp(lowest, highest)
    }
}

/// A rate that sound is played at, whatever was asked for.
fn playable(sample_rate: f32) -> f32 {
    within(sample_rate, 1_000.0, 768_000.0)
}

/// What enters an effect. One value that is not a number, or too large to add up, would stay in its loops for good.
fn clean(input: Frame) -> Frame {
    input.map(|x| {
        if x.is_finite() {
            x.clamp(-LOUDEST, LOUDEST)
        } else {
            0.0
        }
    })
}

/// What stays in the loops.
fn heard(value: f32) -> f32 {
    if value.abs() < NOTHING { 0.0 } else { value }
}

/// Back to the numbers that sound is made of.
#[expect(
    clippy::cast_possible_truncation,
    reason = "the nearest number is what is wanted"
)]
fn narrow(value: f64) -> f32 {
    value as f32
}

/// The nearest whole number of samples.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "`as` keeps the value within range, and no effect looks back that far"
)]
fn samples(seconds: f32, sample_rate: f32) -> usize {
    (seconds * sample_rate).round() as usize
}

/// From `dry` at 0 to `wet` at 1.
fn mix([a, b]: Frame, [c, d]: Frame, amount: f32) -> Frame {
    let sum = |dry: f32, wet: f32| dry * (1.0 - amount) + wet * amount;
    [sum(a, c), sum(b, d)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_is_kept_within_its_range() {
        let kept = [-1.0, 0.5, 9.0, f32::NAN, f32::INFINITY].map(|x| within(x, 0.0, 1.0));
        assert_eq!(
            kept.map(f32::to_bits),
            [0.0, 0.5, 1.0, 0.0, 1.0].map(f32::to_bits)
        );
    }

    #[test]
    fn only_numbers_enter() {
        let entered = [clean([f32::NAN, 0.5]), clean([f32::INFINITY, f32::MIN])];
        assert_eq!(entered, [[0.0, 0.5], [0.0, -LOUDEST]]);
    }
}
