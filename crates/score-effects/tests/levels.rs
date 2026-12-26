//! How much louder each effect can make a sound. A deck turns effects on by hand, close to ears.

use score_effects::{
    Chorus, ChorusSettings, Curve, Distortion, DistortionSettings, Echo, EchoSettings, Flanger,
    FlangerSettings, Frame, Limiter, LimiterSettings, Phaser, PhaserSettings, Reverb,
    ReverbSettings,
};
use std::f32::consts::TAU;

const RATE: f32 = 16_000.0;

const TONES: &[f32] = &[20.0, 55.0, 220.0, 880.0, 3_000.0];

/// The most decibels by which any of the tones comes out louder than it went in.
fn louder(seconds: f32, level: f32, effect: impl FnMut() -> Box<dyn FnMut(Frame) -> Frame>) -> f32 {
    louder_at(TONES, seconds, level, effect)
}

fn louder_at(
    tones: &[f32],
    seconds: f32,
    level: f32,
    mut effect: impl FnMut() -> Box<dyn FnMut(Frame) -> Frame>,
) -> f32 {
    let most = tones
        .iter()
        .map(|hz| {
            let mut step = effect();
            samples(seconds)
                .flat_map(|n| step([level * (TAU * (hz * n / RATE).fract()).sin(); 2]))
                .fold(0.0_f32, |most, x| most.max(x.abs()))
        })
        .fold(0.0, f32::max);
    20.0 * (most / level).log10()
}

#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
fn samples(seconds: f32) -> impl Iterator<Item = f32> {
    (0..)
        .map(|n: u32| n as f32)
        .take_while(move |n| *n < seconds * RATE)
}

/// Every combination of these values.
fn all<const N: usize>(values: [&[f32]; N]) -> impl Iterator<Item = [f32; N]> {
    let count = values.iter().map(|some| some.len()).product();
    (0..count).map(move |n| {
        let mut left = n;
        values.map(|some| {
            let value = some.get(left % some.len()).copied().unwrap_or_default();
            left /= some.len();
            value
        })
    })
}

fn loudest(gains: impl Iterator<Item = f32>) -> f32 {
    gains.fold(f32::MIN, f32::max)
}

const AMOUNTS: &[f32] = &[0.3, 0.5, 1.0];
const RATES: &[f32] = &[0.0, 0.3, 4.0, 50.0];
const DEPTHS: &[f32] = &[0.0, 0.5, 1.0];
const FEEDBACKS: &[f32] = &[0.0, 0.5, 0.8, 0.95];

fn flanger(is_full: bool) -> f32 {
    loudest(
        all([AMOUNTS, RATES, DEPTHS, FEEDBACKS]).map(|[amount, rate, depth, feedback]| {
            let settings = FlangerSettings {
                amount,
                rate,
                depth,
                feedback,
            };
            louder(1.0, 0.1, || {
                let flanger = Flanger::new(settings, RATE);
                let mut flanger = if is_full {
                    flanger.at_full_level()
                } else {
                    flanger
                };
                Box::new(move |input| flanger.step(input, settings))
            })
        }),
    )
}

fn phaser(is_full: bool) -> f32 {
    let settings = all([AMOUNTS, RATES, DEPTHS, FEEDBACKS, &[2.0, 5.0, 12.0]]);
    loudest(settings.map(|[amount, rate, depth, feedback, stages]| {
        let settings = PhaserSettings {
            amount,
            rate,
            depth,
            stages,
            feedback,
        };
        louder(0.5, 0.1, || {
            let phaser = Phaser::new(settings, RATE);
            let mut phaser = if is_full {
                phaser.at_full_level()
            } else {
                phaser
            };
            Box::new(move |input| phaser.step(input, settings))
        })
    }))
}

fn assert_most(gain: f32, limit: f32) {
    assert!(gain < limit && gain > limit - 2.0, "{gain} dB, not {limit}");
}

/// A held tone gets twice as loud. The rest is the swell of a sweep.
#[test]
fn a_flanger_makes_a_tone_four_times_as_loud_at_most() {
    assert_most(flanger(false), 12.0);
}

#[test]
fn a_flanger_for_songs_keeps_its_full_level() {
    assert_most(flanger(true), 26.1);
}

#[test]
fn a_phaser_makes_a_tone_five_times_as_loud_at_most() {
    assert_most(phaser(false), 14.0);
}

#[test]
fn a_phaser_for_songs_keeps_its_full_level() {
    assert_most(phaser(true), 26.1);
}

#[test]
fn a_chorus_makes_a_tone_twice_as_loud_at_most() {
    let settings = all([AMOUNTS, RATES, DEPTHS, &[2.0, 3.0, 4.0]]);
    let gain = loudest(settings.map(|[amount, rate, depth, voices]| {
        let settings = ChorusSettings {
            amount,
            rate,
            depth,
            voices,
        };
        louder(0.5, 0.1, || {
            let mut chorus = Chorus::new(settings, RATE);
            Box::new(move |input| chorus.step(input, settings))
        })
    }));
    assert_most(gain, 6.1);
}

#[test]
fn a_distortion_lifts_quiet_sounds_by_what_its_drive_says() {
    for (curve, limit) in [
        (Curve::Soft, 40.1),
        (Curve::Hard, 20.1),
        (Curve::Fold, 0.1),
        (Curve::Warm, 14.1),
    ] {
        let gain = loudest(all([AMOUNTS, &[0.0, 0.3, 1.0]]).map(|[amount, drive]| {
            let settings = DistortionSettings {
                amount,
                drive,
                curve,
            };
            louder(0.2, 0.000_1, || {
                let mut distortion = Distortion::new(settings, RATE);
                Box::new(move |input| distortion.step(input, settings))
            })
        }));
        assert_most(gain, limit);
    }
}

#[test]
fn a_distortion_lifts_quiet_sounds_by_5_decibels_unless_told_otherwise() {
    let settings = DistortionSettings::default();
    let gain = louder(0.2, 0.000_1, || {
        let mut distortion = Distortion::new(settings, RATE);
        Box::new(move |input| distortion.step(input, settings))
    });
    assert_most(gain, 5.0);
}

#[test]
fn a_limiter_makes_nothing_louder() {
    let settings = all([AMOUNTS, &[-60.0, -20.0, 0.0], &[0.0, 0.1]]);
    let gain = loudest(settings.map(|[amount, ceiling, release]| {
        let settings = LimiterSettings {
            amount,
            ceiling,
            release,
        };
        louder(0.2, 0.5, || {
            let mut limiter = Limiter::new(settings, RATE);
            Box::new(move |input| limiter.step(input, settings))
        })
    }));
    assert_most(gain, 0.01);
}

#[test]
fn echoes_can_add_up_to_20_times_a_tone() {
    let settings = all([AMOUNTS, &[0.0, 0.05, 0.2], &[0.0, 0.5, 0.95]]);
    let gain = loudest(settings.map(|[amount, time, repeats]| {
        let settings = EchoSettings {
            amount,
            time,
            repeats,
        };
        louder(8.0, 0.1, || {
            let mut echo = Echo::new(settings, 1.0, RATE);
            Box::new(move |input| echo.step(input, settings))
        })
    }));
    assert_most(gain, 26.1);
}

/// A tone that fits the length of the echoes adds up far more than others.
#[test]
fn a_reverb_can_add_up_to_160_times_a_tone_that_fits_the_room() {
    let half = ReverbSettings::default().size;
    for (size, length, seconds, limit) in [
        (half, 2.0, 4.0, 14.0),
        (half, 30.0, 40.0, 38.5),
        (0.0, 30.0, 40.0, 44.1),
    ] {
        let settings = ReverbSettings {
            amount: 1.0,
            length,
            size,
            brightness: 1.0,
            ..ReverbSettings::default()
        };
        let gain = louder_at(&[227.56, 230.78, 250.0], seconds, 0.1, || {
            let mut reverb = Reverb::new(settings, RATE);
            Box::new(move |input| reverb.step(input, settings))
        });
        assert_most(gain, limit);
    }
}
