//! Effects, one stereo frame at a time: [`Reverb`], [`Echo`], [`Chorus`], [`Flanger`], [`Phaser`], [`Distortion`],
//! [`Limiter`], [`Grains`] and [`Resonator`], a body that rings.
//!
//! An effect takes all of its memory in `new`. After that nothing allocates, so every `step`, `silence` and `jump_to`,
//! and [`Resonator::strike`], can run on an audio thread. The settings are given with every frame, and a changed one
//! glides to its new value instead of clicking: a level goes two thirds of the way in 20 ms, and so does all that
//! shapes a resonator. A length fades in over 50 ms.
//!
//! Every sample rate from 1,000 to 768,000 works, and what is not a number counts as the lowest. The instruments of
//! `score-voices` stop at 192,000, because their envelopes would lose time above that.
//!
//! A sound that is sent through a [`Resonator`] is only filtered, and never gets more than 6.5 dB louder if it is
//! steady. Drums come out soft for that, unless they get a [`boost`](ResonatorSettings::boost), which goes for held
//! tones too, or are played by [`Resonator::strike`].
//!
//! [`Grains`] plays short overlapping pieces of the recent sound. Place, size, pitch and chance of a piece are settled
//! when it begins.
//!
//! ```
//! use score_effects::{Grains, GrainsSettings};
//!
//! let cloud = GrainsSettings { pitch: 12.0, density: 8.0, ..GrainsSettings::default() };
//! let mut grains = Grains::new(cloud, 4.0, 1, 48_000.0);
//! let playing = grains.step([0.5; 2], cloud);
//! // From here on it plays on from what it has heard.
//! let held = grains.step([0.0; 2], GrainsSettings { freeze: true, ..cloud });
//! # assert!(playing[0] > 0.0 && held[0].is_finite());
//! ```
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
//! Some places to start from, besides the defaults:
//!
//! | Effect | Gentle | Strong |
//! |---|---|---|
//! | Distortion | `Warm`, drive 0.3, amount 0.5 | `Soft`, drive 0.2, amount 1 |
//! | Phaser | rate 0.3, depth 0.5, feedback 0.3 | rate 0.5, depth 1, 8 stages, feedback 0.7 |
//! | Flanger | rate 0.1, depth 0.3, feedback 0.3 | rate 0.25, depth 1, feedback 0.8 |
//! | Chorus | rate 0.5, depth 0.3, 2 voices | rate 1.5, depth 0.8, 4 voices |
//! | Echo | repeats 0.3, amount 0.2 | repeats 0.7, amount 0.5 |
//! | Reverb | length 1.5, amount 0.15 | length 6, amount 0.5 |
//! | Limiter | ceiling -1 | ceiling -12 |
//!
//! They usually go in the order of this table. Distortion comes first, because it would smear echoes, and the limiter
//! last.
//!
//! Full level is 1. Below it there is room for several effects: chorus, flanger and phaser make a held tone up to 6.5
//! dB louder. With much feedback, the sweep of a flanger or a phaser swells by up to 15 dB for a moment when it crosses
//! a tone. Distortion makes quiet sounds louder by what `drive` says, and long echoes and rooms add up what is held.
//! Only a limiter at the end keeps all of that below full level.
//!
//! Chorus, flanger and phaser move by a clock of their own. In a song they can go by its time instead, so that they
//! sound the same whenever it plays. Count the samples in `u64`, because `u32` is full after a day:
//!
//! ```
//! use score_effects::{Chorus, ChorusSettings};
//!
//! let mut chorus = Chorus::new(ChorusSettings::default(), 48_000.0);
//! let settings = ChorusSettings::default();
//! for played in 0..480_u64 {
//!     let frame = chorus.step_at([0.2; 2], settings, played as f64 / 48_000.0);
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
mod grains;
mod hold;
mod limiter;
mod past;
mod phaser;
mod resonator;
mod reverb;
mod sweep;
#[cfg(test)]
mod test_support;

pub use chorus::{Chorus, ChorusSettings};
pub use distortion::{Curve, Distortion, DistortionSettings};
pub use echo::{Echo, EchoSettings, beats};
pub use flanger::{Flanger, FlangerSettings};
pub use grains::{Grains, GrainsSettings};
pub use limiter::{Limiter, LimiterSettings};
pub use past::Past;
pub use phaser::{Phaser, PhaserSettings};
pub use resonator::{Resonator, ResonatorSettings};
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

/// How much of a sound may enter a loop with this feedback, so that sound with many pitches comes out as loud as it
/// does at a feedback of a half.
///
/// The passes of such a sound add up like chance: to 1 / (1 - feedback²) times the power.
fn tame(feedback: f32) -> f32 {
    ((1.0 - feedback * feedback) / 0.75).sqrt().min(1.0)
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
