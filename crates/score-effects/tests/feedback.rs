//! What feedback does to a flanger and a phaser that are turned by hand: more ringing, not less or more sound.

use score_effects::{Flanger, FlangerSettings, Frame, Phaser, PhaserSettings};
use std::f32::consts::TAU;

const RATE: f32 = 48_000.0;

/// One of the two effects, with nothing of the sound itself.
#[derive(Clone, Copy, Debug)]
enum Kind {
    Flanger,
    Phaser { stages: f32 },
}

#[derive(Clone, Copy, Debug)]
struct Sweep {
    kind: Kind,
    rate: f32,
    depth: f32,
}

type Step = Box<dyn FnMut(Frame) -> Frame>;

impl Sweep {
    fn start(self, feedback: f32, is_full: bool) -> Step {
        let Self { kind, rate, depth } = self;
        match kind {
            Kind::Flanger => {
                let settings = FlangerSettings {
                    amount: 1.0,
                    rate,
                    depth,
                    feedback,
                };
                let new = Flanger::new(settings, RATE);
                let mut effect = if is_full { new.at_full_level() } else { new };
                Box::new(move |input| effect.step(input, settings))
            }
            Kind::Phaser { stages } => {
                let settings = PhaserSettings {
                    amount: 1.0,
                    rate,
                    depth,
                    stages,
                    feedback,
                };
                let new = Phaser::new(settings, RATE);
                let mut effect = if is_full { new.at_full_level() } else { new };
                Box::new(move |input| effect.step(input, settings))
            }
        }
    }

    fn play(self, feedback: f32, sound: &[f32]) -> Vec<f32> {
        run(self.start(feedback, false), sound)
    }

    fn play_full(self, feedback: f32, sound: &[f32]) -> Vec<f32> {
        run(self.start(feedback, true), sound)
    }
}

fn run(mut step: Step, sound: &[f32]) -> Vec<f32> {
    sound
        .iter()
        .map(|x| {
            let [left, _] = step([*x; 2]);
            left
        })
        .collect()
}

const SWEEPS: [Sweep; 4] = [
    Sweep {
        kind: Kind::Flanger,
        rate: 0.25,
        depth: 0.5,
    },
    Sweep {
        kind: Kind::Flanger,
        rate: 1.0,
        depth: 1.0,
    },
    Sweep {
        kind: Kind::Phaser { stages: 4.0 },
        rate: 0.25,
        depth: 0.5,
    },
    Sweep {
        kind: Kind::Phaser { stages: 8.0 },
        rate: 1.0,
        depth: 1.0,
    },
];

const STILL: [Sweep; 2] = [
    Sweep {
        kind: Kind::Flanger,
        rate: 0.0,
        depth: 0.5,
    },
    Sweep {
        kind: Kind::Phaser { stages: 6.0 },
        rate: 0.0,
        depth: 0.5,
    },
];

#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
fn seconds(length: f32) -> impl Iterator<Item = f32> {
    (0_u32..)
        .map(|n| n as f32 / RATE)
        .take_while(move |t| *t < length)
}

/// A wave with a height of 1, exact however long it lasts.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a wave is made of these numbers"
)]
fn wave(hz: f64) -> impl Iterator<Item = f32> {
    (0_u32..)
        .map(move |n| (std::f64::consts::TAU * (hz * f64::from(n) / 48_000.0).fract()).sin() as f32)
}

fn tone(hz: f64, length: f32) -> Vec<f32> {
    seconds(length)
        .zip(wave(hz))
        .map(|(_, x)| 0.1 * x)
        .collect()
}

fn chord(length: f32) -> Vec<f32> {
    seconds(length)
        .map(|t| {
            let saws = [110.0, 220.0, 261.63, 329.63, 440.0].map(|hz: f32| (hz * t).fract() - 0.5);
            saws.iter().sum::<f32>() * 0.16
        })
        .collect()
}

/// The same numbers from -1 to 1 every time.
fn chance() -> impl Iterator<Item = f32> {
    std::iter::successors(Some(7_u32), |x| {
        Some(x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223))
    })
    .map(|x| f32::from(u16::try_from(x >> 16).unwrap_or_default()) / 32_768.0 - 1.0)
}

fn noise(length: f32) -> Vec<f32> {
    seconds(length)
        .zip(chance())
        .map(|(_, x)| 0.3 * x)
        .collect()
}

/// A kick twice a second, a hat on every eighth and a snare on every other beat.
fn drums(length: f32) -> Vec<f32> {
    seconds(length)
        .zip(chance())
        .map(|(t, x)| {
            let since = |every: f32, start: f32| ((t + start) / every).fract() * every;
            let (kick, hat, snare) = (since(0.5, 0.0), since(0.25, 0.0), since(1.0, 0.5));
            let turns = 50.0 * kick + 6.0 * (1.0 - (-30.0 * kick).exp());
            0.7 * (TAU * turns).sin() * (-12.0 * kick).exp()
                + 0.15 * x * (-60.0 * hat).exp()
                + 0.4 * x * (-18.0 * snare).exp()
        })
        .collect()
}

#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
fn average(sound: &[f32]) -> f32 {
    (sound.iter().map(|x| x * x).sum::<f32>() / sound.len() as f32).sqrt()
}

fn peak(sound: &[f32]) -> f32 {
    sound.iter().fold(0.0, |most, x| most.max(x.abs()))
}

fn decibels(ratio: f32) -> f32 {
    20.0 * ratio.log10()
}

/// The last part of a sound.
fn last(sound: &[f32], length: usize) -> &[f32] {
    sound.get(sound.len() - length..).unwrap_or_default()
}

/// How much there is of one pitch, as the height of its wave.
#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
fn share(sound: &[f32], hz: f64) -> f64 {
    let (sines, cosines) = sound
        .iter()
        .zip(0_u32..)
        .fold((0.0, 0.0), |(a, b), (x, n)| {
            let (sine, cosine) = (std::f64::consts::TAU * hz * f64::from(n) / 48_000.0).sin_cos();
            (a + f64::from(*x) * sine, b + f64::from(*x) * cosine)
        });
    2.0 * f64::hypot(sines, cosines) / sound.len() as f64
}

/// Faded in and out, so that a sound that gets softer does not count as other pitches.
#[expect(clippy::cast_precision_loss, reason = "a few seconds of samples")]
fn faded(sound: &[f32]) -> Vec<f32> {
    let length = sound.len() as f32;
    sound
        .iter()
        .zip(0_u16..)
        .map(|(x, n)| x * (0.5 - 0.5 * (TAU * f32::from(n) / length).cos()))
        .collect()
}

#[test]
fn a_chord_and_noise_stay_about_as_loud_however_much_goes_in_again() {
    for (name, sound) in [("chord", chord(8.0)), ("noise", noise(8.0))] {
        for sweep in SWEEPS {
            let level = |feedback| average(last(&sweep.play(feedback, &sound), 336_000));
            let half = level(0.5);
            for feedback in [0.7, 0.8, 0.9, 0.95] {
                let change = decibels(level(feedback) / half);
                assert!(
                    change.abs() < 3.1,
                    "{name}, {sweep:?}, {feedback}: {change} dB"
                );
            }
        }
    }
}

#[test]
fn it_rings_far_louder_at_some_pitches_than_at_others_but_no_more_than_twice_as_loud() {
    for sweep in STILL {
        for (feedback, contrast) in [(0.7, 12.0), (0.95, 20.0)] {
            let levels: Vec<f32> = (0_u8..60)
                .map(|n| {
                    let heard = sweep.play(feedback, &tone(60.0 + 11.7 * f64::from(n), 2.0));
                    decibels(peak(last(&heard, 24_000)) / 0.1)
                })
                .collect();
            let most = levels.iter().copied().fold(f32::MIN, f32::max);
            let least = levels.iter().copied().fold(f32::MAX, f32::min);
            assert!(
                most > 5.0 && most < 6.6,
                "{sweep:?} at {feedback}: {most} dB"
            );
            assert!(
                most - least > contrast,
                "{sweep:?} at {feedback}: {least} dB"
            );
        }
    }
}

/// While it is turned down, a held tone must stay a clean one.
#[test]
fn a_tone_it_rings_at_gets_hardly_any_other_pitches() {
    for (sweep, hz) in STILL.into_iter().zip([493.0, 235.0]) {
        let heard = sweep.play(0.95, &tone(hz, 3.0));
        let end = last(&heard, 48_000);
        let own = share(end, hz);
        let whole = end.iter().map(|x| 2.0 * f64::from(*x).powi(2)).sum::<f64>() / 48_000.0;
        let rest = (whole - own * own).max(0.0).sqrt() / own;
        assert!(own > 0.18, "{sweep:?} at {hz} Hz: {own}");
        assert!(rest < 0.003, "{sweep:?} at {hz} Hz: {rest}");
    }
}

/// A sweep that crosses a tone is a swell. It lasts too short to be turned down in full.
#[test]
fn a_sweep_across_a_tone_swells_to_five_times_at_most() {
    for kind in [
        Kind::Flanger,
        Kind::Phaser { stages: 6.0 },
        Kind::Phaser { stages: 12.0 },
    ] {
        for rate in [0.3, 2.0, 8.0] {
            let sweep = Sweep {
                kind,
                rate,
                depth: 1.0,
            };
            let most = [60.0, 150.0, 440.0, 1_000.0]
                .map(|hz| decibels(peak(&sweep.play(0.95, &tone(hz, 4.0))) / 0.1))
                .into_iter()
                .fold(f32::MIN, f32::max);
            assert!(most > 6.5 && most < 14.0, "{sweep:?}: {most} dB");
        }
    }
}

/// Each stretch of drums is as much softer than at full level as every other.
#[test]
fn drums_are_not_pumped() {
    let sound = drums(8.0);
    for sweep in SWEEPS {
        for feedback in [0.7, 0.8, 0.95] {
            let (tame, full) = (
                sweep.play(feedback, &sound),
                sweep.play_full(feedback, &sound),
            );
            let gains: Vec<f32> = tame
                .chunks(480)
                .zip(full.chunks(480))
                .filter(|(_, full)| average(full) > 0.003)
                .map(|(tame, full)| decibels(average(tame) / average(full)))
                .collect();
            let most = gains.iter().copied().fold(f32::MIN, f32::max);
            let least = gains.iter().copied().fold(f32::MAX, f32::min);
            assert!(gains.len() > 100, "{}", gains.len());
            assert!(
                most - least < 1.0,
                "{sweep:?} at {feedback}: {least} to {most}"
            );
        }
    }
}

#[test]
fn up_to_a_half_nothing_is_turned_down() {
    // The flanger rings most at pitches that fit its delay. These start and stop.
    let stopped = |hz: f64| -> Vec<f32> {
        tone(hz, 3.0)
            .into_iter()
            .enumerate()
            .map(|(n, x)| if n % 48_000 < 30_000 { x } else { 0.0 })
            .collect()
    };
    let tones = [30.0, 263.2, 493.0, 3_333.0].map(stopped);
    for sound in [chord(3.0), noise(3.0), drums(3.0)]
        .into_iter()
        .chain(tones)
    {
        for sweep in SWEEPS.into_iter().chain(STILL) {
            for feedback in [0.0, 0.3, 0.5] {
                let is_same = sweep.play(feedback, &sound) == sweep.play_full(feedback, &sound);
                assert!(is_same, "{sweep:?} at {feedback}");
            }
        }
    }
}

#[test]
fn a_low_tone_that_rings_on_stays_clean() {
    let sweep = Sweep {
        kind: Kind::Phaser { stages: 12.0 },
        rate: 0.0,
        depth: 0.0,
    };
    let mut sound = tone(54.0, 2.0);
    sound.extend(seconds(3.0).map(|_| 0.0));
    let heard = sweep.play(0.95, &sound);
    for (from, name) in [
        (144_000, "at once"),
        (72_000, "after 1.5 s"),
        (24_000, "after 2.5 s"),
    ] {
        let tail = faded(last(&heard, from).get(..8_000).unwrap_or_default());
        let own = share(&tail, 54.0);
        let others = [2.0, 3.0, 4.0, 5.0, 7.0].map(|n| share(&tail, 54.0 * n) / own);
        assert!(own > 1e-5, "{name}: {own}");
        assert!(others.iter().all(|x| *x < 0.005), "{name}: {others:?}");
    }
}
