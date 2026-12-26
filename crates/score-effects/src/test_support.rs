//! What several tests need.

use crate::Frame;
use std::f32::consts::TAU;

pub const RATE: f32 = 48_000.0;

/// Some seconds of a sound that is never the same twice, and different on both sides.
#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
pub fn sound(samples: u32) -> impl Iterator<Item = (u32, Frame)> {
    (0..samples).map(|n| {
        let x = n as f32;
        (n, [(x * 0.031).sin() * 0.4, (x * x * 1e-5).cos() * 0.3])
    })
}

/// How much sharper the wave of a steady tone bends in the second after a setting is turned than before it and later on.
/// A click is a sharp bend. Unlike [`sharpest_bend`], it allows for effects that bend the tone themselves.
///
/// The step gets the sound, whether the setting is turned, and a number that counts the samples.
pub fn sharpest_turn(rate: f32, mut step: impl FnMut(Frame, bool, u16) -> Frame) -> f32 {
    sharpest_sweep(rate, |input, is_turned, n, _| step(input, is_turned, n))
}

/// As [`sharpest_turn`], for an effect that goes by the time, which is the last thing the step gets.
#[expect(
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a few seconds of samples"
)]
pub fn sharpest_sweep(rate: f32, mut step: impl FnMut(Frame, bool, u16, f64) -> Frame) -> f32 {
    let second = rate as usize;
    let heard: Vec<f32> = (0..4 * second)
        .map(|n| {
            // The turn comes near the top of a wave. Where the wave is 0, a jump of its level would not show.
            let tone = 0.3 * (((n as f32 * 220.0 / rate).fract() + 0.2) * TAU).sin();
            let seconds = n as f64 / f64::from(rate);
            step([tone; 2], n >= 2 * second, (n % 60_000) as u16, seconds)[0]
        })
        .collect();
    let bend = |from: usize| {
        heard[from * second..(from + 1) * second]
            .windows(3)
            .map(|x| (x[2] - 2.0 * x[1] + x[0]).abs())
            .fold(0.0, f32::max)
    };
    // The second samples hold the moment itself.
    let turning = heard[2 * second - 2..3 * second]
        .windows(3)
        .map(|x| (x[2] - 2.0 * x[1] + x[0]).abs())
        .fold(0.0, f32::max);
    turning / bend(1).max(bend(3))
}

/// How much sharper the wave of a steady tone bends after a setting is turned than before. A click is a sharp bend.
#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
pub fn sharpest_bend(mut step: impl FnMut(Frame, bool) -> Frame) -> f32 {
    let half = 96_000;
    let heard: Vec<f32> = (0..2 * half)
        .map(|n| {
            let tone = 0.3 * (n as f32 * 220.0 / RATE * TAU).sin();
            step([tone; 2], n >= half)[0]
        })
        .collect();
    let bend = |part: &[f32]| {
        part.windows(3)
            .map(|x| (x[2] - 2.0 * x[1] + x[0]).abs())
            .fold(0.0, f32::max)
    };
    bend(&heard[half..]) / bend(&heard[half / 2..half])
}
