//! A string machine, played by hand: what comes out of it, whatever its settings.

#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "small known numbers, and a failure here is a failed test"
)]

use score_voices::{Instrument, Key, Knobs, LiveNote, Setting};
use std::f64::consts::TAU;

const RATE: f32 = 48_000.0;
/// Full level is 1. With notes as loud as this, 4 of them reach it at their very highest.
const HIGHEST_PEAK: f32 = 0.6;

fn set(settings: &[(&str, f32)]) -> Instrument {
    let all: Vec<(&str, Setting)> = settings
        .iter()
        .map(|(name, value)| (*name, (*value).into()))
        .collect();
    Instrument::named("stringmachine", &all).expect("settings it has")
}

fn key(n: u8) -> f32 {
    27.5 * (f32::from(n) / 12.0).exp2()
}

fn press(instrument: &Instrument, hz: f32, rate: f32) -> LiveNote {
    let key = Key {
        hz: Some(hz),
        velocity: 1.0,
        seed: 7,
    };
    LiveNote::start(instrument, key, Knobs::default(), rate)
}

fn hear(note: &mut LiveNote, seconds: f32, rate: f32) -> Vec<[f32; 2]> {
    (0..(seconds * rate) as usize)
        .map(|_| note.step())
        .collect()
}

fn left(sound: &[[f32; 2]]) -> Vec<f32> {
    sound.iter().map(|frame| frame[0]).collect()
}

fn loudness(sound: &[f32]) -> f32 {
    (sound.iter().map(|x| x * x).sum::<f32>() / sound.len() as f32).sqrt()
}

fn decibels(ratio: f32) -> f32 {
    20.0 * ratio.log10()
}

fn peak(sound: &[[f32; 2]]) -> f32 {
    sound
        .iter()
        .flatten()
        .fold(0.0, |most, x| most.max(x.abs()))
}

/// Height and angle of the wave at `hz`, `from` samples into a sound.
fn wave(sound: &[f32], from: usize, hz: f64, rate: f32) -> (f64, f64) {
    let count = sound.len() as f64;
    let [sine, cosine] = (from..).zip(sound).fold([0.0, 0.0], |[s, c], (n, x)| {
        let place = TAU * (n - from) as f64 / count;
        // Blackman and Harris: what is 4 steps away is 92 dB lower.
        let window = 0.358_75 - 0.488_29 * place.cos() + 0.141_28 * (2.0 * place).cos()
            - 0.011_68 * (3.0 * place).cos();
        let (sine, cosine) = (TAU * hz * n as f64 / f64::from(rate)).sin_cos();
        let x = f64::from(*x) * window;
        [s + x * sine, c + x * cosine]
    });
    (
        2.0 * sine.hypot(cosine) / count / 0.358_75,
        cosine.atan2(sine),
    )
}

/// Cents that a sound is above `hz`.
fn cents(sound: &[f32], hz: f64, rate: f32) -> f64 {
    let apart = ((f64::from(rate) / hz * 12.0) as usize).min(sound.len() / 2);
    let long = sound.len() - apart;
    let turned = wave(&sound[apart..], apart, hz, rate).1 - wave(&sound[..long], 0, hz, rate).1;
    let turned = (turned + TAU / 2.0).rem_euclid(TAU) - TAU / 2.0;
    1_200.0 * (1.0 + turned / TAU * f64::from(rate) / apart as f64 / hz).log2()
}

#[test]
fn every_key_is_in_tune_at_every_sample_rate() {
    let plain = set(&[("ensemble", 0.0), ("envelope.attack", 0.0)]);
    for n in 0..88 {
        for rate in [44_100.0, 48_000.0, 96_000.0] {
            let mut note = press(&plain, key(n), rate);
            hear(&mut note, 0.6, rate);
            let sound = left(&hear(&mut note, 0.1 + 25.0 / key(n), rate));
            let off = cents(&sound, f64::from(key(n)), rate);
            assert!(off.abs() < 0.5, "{} Hz at {rate}: {off} cents", key(n));
        }
    }
}

/// The copies run faster as long as they run slower.
#[test]
fn an_ensemble_is_in_tune_on_the_whole() {
    let full = set(&[("ensemble", 1.0), ("violin", 0.0), ("brightness", 0.0)]);
    for hz in [110.0, 440.0, 1_760.0] {
        let mut note = press(&full, hz, RATE);
        hear(&mut note, 0.8, RATE);
        let looks = (0..80).map(|_| {
            let sound = left(&hear(&mut note, 0.1, RATE));
            (
                cents(&sound, f64::from(hz), RATE),
                f64::from(loudness(&sound)),
            )
        });
        // Where the waves cancel out, a pitch says nothing.
        let [sum, weight] = looks.fold([0.0; 2], |[sum, all], (off, level)| {
            [sum + off * level * level, all + level * level]
        });
        assert!(
            (sum / weight).abs() < 3.0,
            "{hz} Hz: {} cents",
            sum / weight
        );
    }
}

#[test]
fn no_setting_makes_a_note_too_loud_and_every_key_is_about_as_loud() {
    let level = |settings: &[(&str, f32)], n: u8| {
        let mut note = press(&set(settings), key(n), RATE);
        let all = hear(&mut note, 2.4, RATE);
        assert!(peak(&all) < HIGHEST_PEAK, "{settings:?}, {}", key(n));
        decibels(loudness(&left(&all[38_400..])))
    };
    for n in (0..88).step_by(3) {
        let usual = level(&[], n);
        assert!((-26.0..-16.0).contains(&usual), "{} Hz: {usual}", key(n));
        for settings in [
            [("ensemble", 0.0), ("viola", 1.0)],
            [("ensemble", 1.0), ("viola", 1.0)],
            [("brightness", 0.0), ("viola", 1.0)],
            [("brightness", 1.0), ("viola", 1.0)],
            [("cello", 1.0), ("violin", 1.0)],
            [("cello", 1.0), ("violin", 0.0)],
            [("viola", 0.0), ("violin", 1.0)],
        ] {
            let louder = level(&settings, n) - usual;
            assert!(
                (-8.0..4.0).contains(&louder),
                "{settings:?}, {}: {louder}",
                key(n)
            );
        }
    }
}

#[test]
fn each_register_is_a_saw_of_its_own_octave_and_none_is_silence() {
    let heard = |cello: f32, viola: f32, violin: f32| {
        let settings = [
            ("cello", cello),
            ("viola", viola),
            ("violin", violin),
            ("ensemble", 0.0),
        ];
        let mut note = press(&set(&settings), 440.0, RATE);
        hear(&mut note, 0.6, RATE);
        let sound = left(&hear(&mut note, 0.2, RATE));
        [220.0, 440.0, 880.0].map(|hz| wave(&sound, 0, hz, RATE).0)
    };
    let [low, middle, high] = [
        heard(1.0, 0.0, 0.0),
        heard(0.0, 1.0, 0.0),
        heard(0.0, 0.0, 1.0),
    ];
    assert!(low[0] > 0.05 && middle[0] < 1e-4 && high[0] < 1e-4);
    assert!(middle[1] > 0.05 && high[1] < 1e-4);
    assert!(high[2] > 0.05);
    assert!(heard(0.0, 0.5, 0.0)[1] < 0.6 * middle[1]);
    let mut none = press(&set(&[("viola", 0.0), ("violin", 0.0)]), 440.0, RATE);
    assert!(peak(&hear(&mut none, 0.5, RATE)) < f32::EPSILON);
}

#[test]
fn an_ensemble_is_wide_and_moves_and_without_it_the_sound_stands_still_in_the_middle() {
    let heard = |ensemble: f32| {
        let mut note = press(&set(&[("ensemble", ensemble)]), 440.0, RATE);
        hear(&mut note, 0.8, RATE);
        let sound = hear(&mut note, 3.2, RATE);
        let sides: Vec<f32> = sound.iter().map(|[left, right]| left - right).collect();
        let levels = left(&sound);
        let levels = levels.chunks(2_400).map(loudness);
        let [least, most] = levels.fold([f32::MAX, 0.0], |[least, most], level| {
            [least.min(level), most.max(level)]
        });
        (
            loudness(&sides) / loudness(&left(&sound)),
            decibels(most / least),
        )
    };
    let (wide, moves) = heard(1.0);
    assert!(wide > 0.3 && moves > 2.0, "{wide}, {moves} dB");
    let (wide, moves) = heard(0.0);
    assert!(wide < 1e-6 && moves < 0.2, "{wide}, {moves} dB");
}

#[test]
fn a_brighter_one_has_more_highs() {
    let highs = [0.0, 0.5, 1.0].map(|brightness| {
        let settings = [("brightness", brightness), ("ensemble", 0.0)];
        let mut note = press(&set(&settings), 220.0, RATE);
        hear(&mut note, 0.6, RATE);
        let sound = left(&hear(&mut note, 0.2, RATE));
        decibels((wave(&sound, 0, 6_600.0, RATE).0 / wave(&sound, 0, 220.0, RATE).0) as f32)
    });
    assert!(
        highs[0] + 10.0 < highs[1] && highs[1] + 6.0 < highs[2],
        "{highs:?}"
    );
}

#[test]
fn a_note_swings_around_nothing() {
    for n in (0..88).step_by(6) {
        let mut note = press(&set(&[]), key(n), RATE);
        hear(&mut note, 1.0, RATE);
        let sound = hear(&mut note, 0.1 + 25.0 / key(n), RATE);
        let constant = wave(&left(&sound), 0, 0.0, RATE).0 / 2.0 / f64::from(peak(&sound));
        assert!(constant < 0.01, "{} Hz: {constant}", key(n));
    }
}

/// Of what the note has, only its overtones are true.
#[test]
fn the_brightest_high_notes_bring_few_false_ones() {
    let bright = set(&[("brightness", 1.0), ("violin", 1.0), ("ensemble", 0.0)]);
    for (hz, rate, least) in [
        (1_046.5, 44_100.0, -54.0),
        (2_093.0, 44_100.0, -48.0),
        (4_186.0, 44_100.0, -46.0),
        (4_186.0, 48_000.0, -46.0),
        (4_186.0, 96_000.0, -80.0),
    ] {
        let mut note = press(&bright, hz, rate);
        hear(&mut note, 0.6, rate);
        let sound = left(&hear(&mut note, 0.2, rate));
        let level = |hz: f64| wave(&sound, 0, hz, rate).0 as f32;
        let hz = f64::from(hz);
        let most = (4..2_000)
            .map(|n| f64::from(n) * 10.0)
            .filter(|tone| (tone - (tone / hz).round() * hz).abs() > 40.0)
            .map(level)
            .fold(0.0, f32::max);
        let most = decibels(most / level(hz));
        assert!(most < least, "{hz} Hz at {rate}: {most} dB");
    }
}

#[test]
fn it_is_stable_at_every_sample_rate_and_setting() {
    for rate in [1_000.0, 8_000.0, 44_100.0, 192_000.0, 768_000.0] {
        for hz in [8.0, 27.5, 440.0, 4_186.0, 20_000.0] {
            for end in [0.0, 1.0] {
                let settings =
                    ["cello", "violin", "ensemble", "brightness"].map(|name| (name, end));
                let mut note = press(&set(&settings), hz, rate);
                let mut sound = hear(&mut note, 0.3, rate);
                note.turn(Knobs {
                    pitch: 24.0,
                    filter: 4.0,
                    detune: 4.0,
                    ..Knobs::default()
                });
                sound.extend(hear(&mut note, 0.3, rate));
                assert!(sound.iter().flatten().all(|x| x.is_finite()));
                assert!(peak(&sound) < 0.7, "{hz} Hz at {rate}: {}", peak(&sound));
            }
        }
    }
}

/// How far a sound jumps from one sample to the next is what a click is made of.
#[test]
fn it_starts_ends_and_is_cut_without_a_click() {
    let soft = set(&[("brightness", 0.0), ("violin", 0.0)]);
    let steps = |sound: &[[f32; 2]]| {
        sound
            .windows(3)
            .map(|three| (three[2][0] - 2.0 * three[1][0] + three[0][0]).abs())
            .fold(0.0, f32::max)
    };
    let mut note = press(&soft, 110.0, RATE);
    let start = hear(&mut note, 0.5, RATE);
    let held = steps(&hear(&mut note, 1.0, RATE));
    let mut cut = note.clone();
    note.release();
    let released = hear(&mut note, 2.0, RATE);
    cut.cut();
    let ended = hear(&mut cut, 0.1, RATE);
    assert!(start[0][0].abs() < 1e-4);
    for (name, sound) in [("start", start), ("release", released), ("cut", ended)] {
        assert!(
            steps(&sound) < 1.6 * held,
            "{name}: {} and {held}",
            steps(&sound)
        );
    }
}

#[test]
fn the_same_key_and_seed_give_the_same_samples() {
    let play = || hear(&mut press(&set(&[]), 220.0, RATE), 1.0, RATE);
    assert_eq!(play(), play());
}

/// The swings are at the same place every 8 seconds.
#[test]
fn a_key_that_is_held_for_minutes_keeps_its_low_end() {
    for hz in [55.0, 220.0] {
        let mut note = press(&set(&[("ensemble", 1.0)]), hz, RATE);
        hear(&mut note, 4.0, RATE);
        let mut low = || {
            let sound = left(&hear(&mut note, 0.5, RATE));
            decibels(wave(&sound, 0, hz.into(), RATE).0 as f32)
        };
        let first = low();
        // Half a second each, so the last one is 176 seconds after the first.
        let later = (0..352).map(|_| low()).last().expect("many");
        assert!(
            (first - later).abs() < 0.1,
            "{hz} Hz: {first} and {later} dB"
        );
    }
}

#[test]
fn an_ensemble_goes_on_moving() {
    let mut note = press(&set(&[("ensemble", 1.0)]), 440.0, RATE);
    hear(&mut note, 5.0, RATE);
    let sound = left(&hear(&mut note, 3.0, RATE));
    let levels: Vec<f32> = sound.chunks(2_400).map(loudness).collect();
    let most = levels.iter().copied().fold(0.0, f32::max);
    let least = levels.iter().copied().fold(f32::MAX, f32::min);
    assert!(decibels(most / least) > 2.0, "{levels:?}");
}

#[test]
fn a_register_falls_silent_towards_the_highest_pitch() {
    let level = |register: &str, hz: f32| {
        let only =
            ["cello", "viola", "violin"].map(|name| (name, f32::from(u8::from(name == register))));
        let mut note = press(
            &set(&[&only[..], &[("brightness", 1.0)]].concat()),
            hz,
            RATE,
        );
        hear(&mut note, 0.5, RATE);
        loudness(&left(&hear(&mut note, 0.1, RATE)))
    };
    assert!(level("viola", 15_000.0) > 0.01);
    assert!(level("viola", 19_000.0) < 0.4 * level("viola", 15_000.0));
    assert!(level("viola", 20_000.0) < 1e-6);
    assert!(level("violin", 10_000.0) < 1e-6 && level("violin", 7_500.0) > 0.01);
}

#[test]
fn a_knob_turns_an_ensemble_down_but_never_above_all_of_it() {
    let play = |detune: f32| {
        let key = Key {
            hz: Some(220.0),
            velocity: 1.0,
            seed: 7,
        };
        let knobs = Knobs {
            detune,
            ..Knobs::default()
        };
        let mut note = LiveNote::start(&set(&[("ensemble", 1.0)]), key, knobs, RATE);
        hear(&mut note, 1.0, RATE)
    };
    assert_eq!(play(1.0), play(4.0));
    assert_ne!(play(1.0), play(0.5));
}
