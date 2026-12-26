//! The six-operator FM synth, next to its formula worked out in twice the precision.

#![allow(
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::needless_pass_by_value,
    clippy::unnecessary_box_returns,
    reason = "small known numbers, and helpers that read like a plan"
)]

mod common;

use common::{SAMPLE_RATE, at, level, peak, sound, strongest, track};
use serde_json::{Value, json};
use std::f64::consts::{PI, TAU};

/// How loud the engine plays something that goes from -1 to 1 with a gain of 1.
const FULL: f32 = 0.72;

/// Everything stays where it is while the note is held.
fn still() -> Value {
    json!({ "attack": 0, "decay": 0, "sustain": 1, "release": 0.1 })
}

fn operator(ratio: f64, level: f64) -> Value {
    let mut operator = still();
    operator["ratio"] = json!(ratio);
    operator["level"] = json!(level);
    operator["detune"] = json!(0);
    operator
}

/// Settings with six operators that do not move.
fn steady(algorithm: u32, index: f64, feedback: f64, operators: [(f64, f64); 6]) -> Value {
    let mut params = json!({ "algorithm": algorithm, "modIndex": index, "feedback": feedback, "envelope": still() });
    for ((ratio, level), number) in operators.into_iter().zip(1..) {
        params[format!("op{number}")] = operator(ratio, level);
    }
    params
}

fn note(params: Value, hz: f64, more: Value, seconds: f32) -> Vec<f32> {
    let mut note = json!({ "beat": 0, "frequency": hz, "seconds": 1.5 });
    for (name, value) in more.as_object().expect("settings of a note") {
        note[name] = value.clone();
    }
    sound(track("a", "fm6", params, json!([note])), seconds)
        .iter()
        .map(|x| x / FULL)
        .collect()
}

fn play(params: Value, hz: f64, seconds: f32) -> Vec<f32> {
    note(params, hz, json!({}), seconds)
}

/// The Bessel function of the first kind, by its integral.
fn bessel(order: i32, x: f64) -> f64 {
    let steps = 2_000;
    (0..steps)
        .map(|n| {
            let t = PI * (f64::from(n) + 0.5) / f64::from(steps);
            (f64::from(order) * t - x * t.sin()).cos()
        })
        .sum::<f64>()
        / f64::from(steps)
}

#[test]
fn side_bands_are_as_loud_as_the_formula_says() {
    for index in [0.5, 2.0, 6.0] {
        let off = (1.0, 0.0);
        let pair = steady(
            5,
            10.0,
            0.0,
            [(1.0, 1.0), (0.1, index / 10.0), off, off, off, off],
        );
        let heard = play(pair, 2_000.0, 1.1);
        let heard = &heard[at(0.1)..at(1.1)];
        let alone = play(
            steady(5, 0.0, 0.0, [(1.0, 1.0), off, off, off, off, off]),
            2_000.0,
            1.1,
        );
        let whole = level(&alone[at(0.1)..at(1.1)], 2_000.0);
        for order in 0..8 {
            let wanted = bessel(order, index).abs();
            for hz in [2_000 + 200 * order, 2_000 - 200 * order] {
                let found = level(heard, hz as f32) / whole;
                assert!(
                    (found - wanted).abs() < 0.003,
                    "index {index}, {hz} Hz: {found} and {wanted}"
                );
            }
        }
    }
}

type Known = (u32, &'static str, &'static [usize], (usize, usize));

/// Which operators bend which, which are heard, and the loop, as the front of the synthesizer shows them.
const WELL_KNOWN: [Known; 32] = [
    (1, "2>1 6>5 5>4 4>3", &[1, 3], (6, 6)),
    (2, "2>1 6>5 5>4 4>3", &[1, 3], (2, 2)),
    (3, "3>2 2>1 6>5 5>4", &[1, 4], (6, 6)),
    (4, "3>2 2>1 6>5 5>4", &[1, 4], (4, 6)),
    (5, "2>1 4>3 6>5", &[1, 3, 5], (6, 6)),
    (6, "2>1 4>3 6>5", &[1, 3, 5], (5, 6)),
    (7, "2>1 6>5 4>3 5>3", &[1, 3], (6, 6)),
    (8, "2>1 6>5 4>3 5>3", &[1, 3], (4, 4)),
    (9, "2>1 6>5 4>3 5>3", &[1, 3], (2, 2)),
    (10, "3>2 2>1 5>4 6>4", &[1, 4], (3, 3)),
    (11, "3>2 2>1 5>4 6>4", &[1, 4], (6, 6)),
    (12, "2>1 4>3 5>3 6>3", &[1, 3], (2, 2)),
    (13, "2>1 4>3 5>3 6>3", &[1, 3], (6, 6)),
    (14, "2>1 5>4 6>4 4>3", &[1, 3], (6, 6)),
    (15, "2>1 5>4 6>4 4>3", &[1, 3], (2, 2)),
    (16, "4>3 6>5 2>1 3>1 5>1", &[1], (6, 6)),
    (17, "4>3 6>5 2>1 3>1 5>1", &[1], (2, 2)),
    (18, "6>5 5>4 2>1 3>1 4>1", &[1], (3, 3)),
    (19, "3>2 2>1 6>4 6>5", &[1, 4, 5], (6, 6)),
    (20, "3>1 3>2 5>4 6>4", &[1, 2, 4], (3, 3)),
    (21, "3>1 3>2 6>4 6>5", &[1, 2, 4, 5], (3, 3)),
    (22, "2>1 6>3 6>4 6>5", &[1, 3, 4, 5], (6, 6)),
    (23, "3>2 6>4 6>5", &[1, 2, 4, 5], (6, 6)),
    (24, "6>3 6>4 6>5", &[1, 2, 3, 4, 5], (6, 6)),
    (25, "6>4 6>5", &[1, 2, 3, 4, 5], (6, 6)),
    (26, "3>2 5>4 6>4", &[1, 2, 4], (6, 6)),
    (27, "3>2 5>4 6>4", &[1, 2, 4], (3, 3)),
    (28, "2>1 5>4 4>3", &[1, 3, 6], (5, 5)),
    (29, "4>3 6>5", &[1, 2, 3, 5], (6, 6)),
    (30, "5>4 4>3", &[1, 2, 3, 6], (5, 5)),
    (31, "6>5", &[1, 2, 3, 4, 5], (6, 6)),
    (32, "", &[1, 2, 3, 4, 5, 6], (6, 6)),
];

#[test]
fn every_operator_bends_those_that_its_layout_says() {
    let (hz, index, feedback) = (110.0, 2.0, 0.8);
    let operators = [
        (1.0, 0.9),
        (2.0, 0.5),
        (3.0, 0.7),
        (1.5, 0.6),
        (0.5, 0.8),
        (4.0, 0.4),
    ];
    let count = at(0.2);
    for (number, bends, heard, (from, to)) in WELL_KNOWN {
        let found = play(steady(number, index, feedback, operators), hz, 0.2);
        let whole: f64 = heard
            .iter()
            .map(|one| operators[one - 1].1)
            .sum::<f64>()
            .max(1.0);
        let bends: Vec<(usize, usize)> = bends
            .split_whitespace()
            .map(|bend| {
                let (one, other) = bend.split_once('>').expect("two operators");
                (
                    one.parse().expect("a number"),
                    other.parse().expect("a number"),
                )
            })
            .collect();
        let mut last = [0.0; 2];
        for (n, &found) in found.iter().enumerate().take(count) {
            // In the first moments the envelopes still open, and the loop hears them.
            let mut sines = [0.0; 7];
            for one in (1..=6).rev() {
                let (ratio, _) = operators[one - 1];
                let bend: f64 = bends
                    .iter()
                    .filter(|(_, other)| *other == one)
                    .map(|(other, _)| sines[*other] * operators[other - 1].1 * index)
                    .sum();
                let itself = if one == to {
                    feedback * 0.5 * (last[0] + last[1])
                } else {
                    0.0
                };
                let phase = TAU * hz * ratio * n as f64 / f64::from(SAMPLE_RATE);
                sines[one] = (phase + bend + itself).sin();
            }
            last = [sines[from], last[0]];
            let wanted: f64 = heard
                .iter()
                .map(|one| sines[*one] * operators[one - 1].1)
                .sum::<f64>()
                / whole;
            if n > 400 {
                assert!(
                    (wanted - f64::from(found)).abs() < 0.02,
                    "algorithm {number}, sample {n}: {found} and {wanted}"
                );
            }
        }
    }
}

/// How far the loudest tone that is no multiple of the pitch is below the loudest that is one. Listens up to 18 kHz.
fn false_tones(heard: &[f32], hz: f32) -> f64 {
    let most = |wanted: fn(f32) -> bool| {
        (5..1_800)
            .map(|n| n as f32 * 10.0)
            .filter(|place| wanted((place / hz).fract()))
            .map(|place| level(heard, place))
            .fold(0.0, f64::max)
    };
    let tones = (1..12)
        .map(|n| level(heard, hz * n as f32))
        .fold(0.0, f64::max);
    20.0 * (most(|place| (0.1..0.9).contains(&place)) / tones).log10()
}

#[test]
fn high_notes_bring_no_false_tones() {
    let full = [(1.0, 1.0); 6];
    for (algorithm, index, feedback) in [
        (1, 5.0, 0.0),
        (3, 3.0, 1.0),
        (5, 10.0, 1.0),
        (16, 3.0, 0.5),
        (18, 40.0, 1.0),
        (4, 2.0, 1.0),
        (32, 0.0, 1.6),
        (32, 0.0, 3.2),
        (5, 3.0, 6.3),
    ] {
        for hz in [1_760.0, 3_520.0] {
            let heard = play(steady(algorithm, index, feedback, full), hz, 0.6);
            let below = false_tones(&heard[at(0.1)..], hz as f32);
            assert!(
                below < -40.0,
                "algorithm {algorithm}, index {index} at {hz} Hz: {below} dB"
            );
        }
    }
    for wave in ["half", "full", "triangle"] {
        let mut params = steady(
            32,
            0.0,
            0.0,
            [
                (1.0, 1.0),
                (1.0, 0.0),
                (1.0, 0.0),
                (1.0, 0.0),
                (1.0, 0.0),
                (1.0, 0.0),
            ],
        );
        params["op1"]["wave"] = json!(wave);
        let below = false_tones(&play(params, 3_520.0, 0.6)[at(0.1)..], 3_520.0);
        assert!(below < -40.0, "{wave}: {below} dB");
    }
}

#[test]
fn an_operator_above_what_can_be_heard_is_silent() {
    let mut operators = [(32.0, 0.0); 6];
    operators[0] = (12.0, 1.0);
    let of = |hz| peak(&play(steady(32, 0.0, 0.0, operators), hz, 0.3)[at(0.1)..]);
    assert!(of(440.0) > 0.9);
    // 25.2 kHz would come back at 22.8 kHz.
    assert!(of(2_100.0) < 1e-6);
}

#[test]
fn an_operator_near_the_highest_pitch_is_quieter_the_closer_it_is() {
    let of = |hz: f32| {
        let heard = play(
            alone(0.0, some(&[(1, (2.0, 1.0))])),
            f64::from(hz) / 2.0,
            1.1,
        );
        level(&heard[at(0.1)..], hz)
    };
    // It fades from 17,280 Hz to 21,600 Hz.
    let all = of(16_000.0);
    assert!((of(19_440.0) / all - 0.5).abs() < 0.01);
    let quarter = of(20_520.0) / all;
    assert!((quarter - 0.25).abs() < 0.01, "{quarter}");
}

#[test]
fn a_loop_on_a_high_note_bends_less_so_that_its_overtones_fit() {
    let of = |hz: f64| play(alone(1.0, some(&[(6, (1.0, 1.0))])), hz, 0.6)[at(0.1)..].to_vec();
    for hz in [2_640.0, 3_520.0, 7_040.0] {
        let below = false_tones(&of(hz), hz as f32);
        assert!(below < -80.0, "{hz} Hz: {below} dB");
    }
}

#[test]
fn detune_and_fixed_pitches() {
    let mut params = steady(
        32,
        0.0,
        0.0,
        [
            (1.0, 1.0),
            (1.0, 1.0),
            (1.0, 0.0),
            (1.0, 0.0),
            (1.0, 0.0),
            (1.0, 0.0),
        ],
    );
    params["op1"]["detune"] = json!(700);
    params["op2"]["fixed"] = json!(150);
    for (hz, fifth) in [(400.0, 599), (800.0, 1_199)] {
        let heard = play(params.clone(), hz, 1.1);
        let heard = &heard[at(0.1)..];
        assert_eq!(strongest(heard, 300..1_300), fifth);
        assert_eq!(strongest(heard, 100..200), 150);
    }
}

#[test]
fn every_operator_has_its_own_envelope() {
    for number in 1..=6 {
        let mut params = steady(
            32,
            0.0,
            0.0,
            [
                (1.0, 1.0),
                (2.0, 1.0),
                (3.0, 1.0),
                (4.0, 1.0),
                (5.0, 1.0),
                (6.0, 1.0),
            ],
        );
        for (name, value) in [("attack", 0.0), ("decay", 0.05), ("sustain", 0.0)] {
            params[format!("op{number}")][name] = json!(value);
        }
        let heard = play(params, 200.0, 1.1);
        for other in 1..=6 {
            let loud = level(&heard[at(0.1)..], 200.0 * other as f32);
            let first = level(&heard[at(0.0)..at(0.02)], 200.0 * other as f32);
            assert!(first > 0.0);
            assert_eq!(
                loud < 1e-3 * first,
                other == number,
                "{number} and {other}: {loud}, {first}"
            );
        }
    }
}

/// The share of a sound that is not its pitch itself.
fn brightness(heard: &[f32], hz: f32) -> f64 {
    let overtones: f64 = (2..12).map(|n| level(heard, hz * n as f32).powi(2)).sum();
    (overtones / level(heard, hz).powi(2)).sqrt()
}

#[test]
fn harder_notes_are_brighter_as_far_as_touch_says_and_not_louder() {
    for (instrument, settings) in [
        (
            "fm6",
            steady(
                5,
                1.0,
                0.0,
                [
                    (1.0, 1.0),
                    (1.0, 1.0),
                    (1.0, 0.0),
                    (1.0, 0.0),
                    (1.0, 0.0),
                    (1.0, 0.0),
                ],
            ),
        ),
        (
            "fmsynth",
            json!({ "modRatio": 1, "modIndex": 1, "modAdsr": still(), "envelope": still() }),
        ),
    ] {
        let of = |touch: f64, velocity: Option<f64>, index: f64| {
            let mut params = settings.clone();
            params["touch"] = json!(touch);
            params["modIndex"] = json!(index);
            let mut note = json!({ "beat": 0, "frequency": 220, "seconds": 0.5 });
            if let Some(velocity) = velocity {
                note["velocity"] = json!(velocity);
            }
            sound(track("a", instrument, params, json!([note])), 0.4)
        };
        // At a touch of 1, half as hard is half the index.
        assert_eq!(of(1.0, Some(0.5), 1.0), of(1.0, None, 0.5), "{instrument}");
        assert_eq!(of(0.5, Some(0.25), 1.0), of(0.5, None, 0.5), "{instrument}");
        assert_eq!(of(0.0, Some(0.25), 1.0), of(0.0, None, 1.0), "{instrument}");
        let bright = |velocity| brightness(&of(0.5, Some(velocity), 1.0)[at(0.1)..], 220.0);
        assert!(bright(1.0) > 1.3 * bright(0.4), "{instrument}");
    }
}

#[test]
fn a_note_starts_at_another_pitch_and_falls_to_its_own() {
    let mut params = steady(
        32,
        0.0,
        0.0,
        [
            (1.0, 1.0),
            (1.0, 0.0),
            (1.0, 0.0),
            (1.0, 0.0),
            (1.0, 0.0),
            (1.0, 0.0),
        ],
    );
    params["pitchFrom"] = json!(12);
    params["pitchFall"] = json!(0.2);
    let heard = play(params, 500.0, 0.8);
    let turns = |from: f32, to: f32| {
        let part = &heard[at(from)..at(to)];
        part.windows(2)
            .filter(|two| two[0] < 0.0 && two[1] >= 0.0)
            .count() as f32
            / (to - from)
    };
    let first = turns(0.0, 0.02);
    assert!((800.0..=1_000.0).contains(&first), "{first}");
    assert!((turns(0.25, 0.75) - 500.0).abs() < 4.0);
    // Between the two it goes down all the way.
    assert!(turns(0.02, 0.06) > turns(0.06, 0.1));
}

#[test]
fn every_sound_is_another_one_and_none_is_too_loud() {
    let names = ["epiano", "bell", "bass", "organ", "brass", "pluck"];
    let heard = names.map(|name| play(json!({ "sound": name }), 220.0, 0.5));
    for (n, one) in heard.iter().enumerate() {
        let loud = peak(one);
        assert!((0.3..=1.0).contains(&loud), "{}: {loud}", names[n]);
        for (other, name) in heard.iter().zip(names).skip(n + 1) {
            let apart = one
                .iter()
                .zip(other)
                .map(|(a, b)| (a - b).abs())
                .fold(0.0, f32::max);
            assert!(apart > 0.1, "{} and {name}", names[n]);
        }
    }
    assert_eq!(play(json!({}), 220.0, 0.5), heard[0]);
}

/// What is too small to stand out in the levels of its bands.
#[test]
fn small_settings_of_the_sounds_stay_as_they_are() {
    for (name, setting) in [
        ("brass", json!({ "pitchFrom": -0.6 })),
        ("pluck", json!({ "feedback": 0.3 })),
        ("pluck", json!({ "op5": { "detune": -5 } })),
    ] {
        let mut params = setting.clone();
        params["sound"] = json!(name);
        assert!(
            play(json!({ "sound": name }), 220.0, 0.3) == play(params, 220.0, 0.3),
            "{name} is no longer {setting}"
        );
    }
}

/// Settings in the layout where none bends another and the sixth bends itself.
fn alone(feedback: f64, operators: [(f64, f64); 6]) -> Value {
    steady(32, 0.0, feedback, operators)
}

const SILENT: (f64, f64) = (1.0, 0.0);

#[test]
fn a_loop_gets_quieter_with_the_envelope_of_the_operator_it_starts_at() {
    let of = |feedback: f64, sustain: f64| {
        let mut params = alone(
            feedback,
            [SILENT, SILENT, SILENT, SILENT, SILENT, (1.0, 1.0)],
        );
        params["op6"]["sustain"] = json!(sustain);
        brightness(&play(params, 220.0, 0.6)[at(0.2)..], 220.0)
    };
    let half = of(1.0, 0.5);
    assert!((half / of(0.5, 1.0) - 1.0).abs() < 0.02, "{half}");
    assert!(half < 0.7 * of(1.0, 1.0), "{half}");
}

#[test]
fn a_fixed_operator_stays_where_it_is_when_the_note_moves() {
    let mut params = alone(
        0.0,
        [(1.0, 1.0), (1.0, 1.0), SILENT, SILENT, SILENT, SILENT],
    );
    params["pitchFrom"] = json!(12);
    params["pitchFall"] = json!(60);
    for fixed in [150.0_f32, 15_000.0] {
        params["op2"]["fixed"] = json!(fixed);
        let heard = play(params.clone(), 400.0, 0.4);
        let heard = &heard[at(0.1)..];
        assert!(
            level(heard, fixed) > 0.4,
            "{fixed}: {}",
            level(heard, fixed)
        );
        assert!(level(heard, 400.0) < 0.1);
    }
}

#[test]
fn a_high_sine_leaves_the_overtones_of_a_low_wave_alone() {
    let of = |level_of_high: f64| {
        let mut params = alone(
            0.0,
            [
                (1.0, 0.5),
                (32.0, level_of_high),
                SILENT,
                SILENT,
                SILENT,
                SILENT,
            ],
        );
        params["op1"]["wave"] = json!("half");
        level(&play(params, 440.0, 0.6)[at(0.1)..], 880.0)
    };
    assert!(of(0.0) > 0.05);
    assert!((of(0.5) / of(0.0) - 1.0).abs() < 1e-3);
}

/// All silent but the given ones.
fn some(all: &[(usize, (f64, f64))]) -> [(f64, f64); 6] {
    let mut operators = [SILENT; 6];
    for (number, operator) in all {
        operators[number - 1] = *operator;
    }
    operators
}

#[test]
fn an_operator_that_cannot_be_heard_does_not_change_the_others() {
    let pair = [(1, (1.0, 1.0)), (2, (1.0, 0.6))];
    let of = |third: (f64, f64)| {
        let operators = some(&[pair[0], pair[1], (3, third)]);
        play(steady(5, 5.0, 0.0, operators), 880.0, 0.5)
    };
    let alone = of(SILENT);
    assert!(brightness(&alone[at(0.1)..], 880.0) > 1.0);
    // Too high to be heard. The other is half as loud, because there is room for two.
    let apart = |(both, alone): (&f32, &f32)| (2.0 * both - alone).abs();
    let too_high = of((32.0, 1.0));
    assert!(too_high.iter().zip(&alone).map(apart).fold(0.0, f32::max) < 1e-4);
    assert_eq!(of((20.0, 0.0)), alone);
}

#[test]
fn waves_that_bend_or_are_bent_bring_no_false_tones() {
    for wave in ["half", "full", "triangle"] {
        for (number, index) in [(1, 2.0), (2, 2.0), (2, 5.0)] {
            for hz in [880.0, 1_760.0, 3_520.0] {
                let operators = some(&[(1, (1.0, 1.0)), (2, (1.0, 1.0))]);
                let mut params = steady(5, index, 0.0, operators);
                params[format!("op{number}")]["wave"] = json!(wave);
                let heard = play(params, hz, 0.6);
                let below = false_tones(&heard[at(0.1)..], hz as f32);
                assert!(
                    below < -40.0,
                    "{wave} as {number}, index {index} at {hz} Hz: {below} dB"
                );
            }
        }
    }
}

#[test]
fn a_wave_that_bends_a_low_note_is_all_there() {
    let of = |wave: &str| {
        let operators = some(&[(1, (1.0, 1.0)), (2, (1.0, 1.0))]);
        let mut params = steady(5, 3.0, 0.0, operators);
        params["op2"]["wave"] = json!(wave);
        play(params, 220.0, 0.4)
    };
    let (sine, half) = (of("sine"), of("half"));
    let apart: f32 = sine.iter().zip(&half).map(|(a, b)| (a - b).abs()).sum();
    assert!(apart / sine.len() as f32 > 0.2);
}

#[test]
fn a_loop_goes_from_a_sine_over_a_saw_to_noise() {
    let of = |feedback: f64| {
        let operators = some(&[(6, (1.0, 1.0))]);
        play(alone(feedback, operators), 110.0, 0.6)[at(0.1)..].to_vec()
    };
    let nth = |heard: &[f32], n: f32| level(heard, 110.0 * n) / level(heard, 110.0);
    assert!(nth(&of(0.0), 2.0) < 1e-3);
    // The overtones of a saw are 1/2 and 1/3 as loud.
    let saw = of(1.6);
    assert!((nth(&saw, 2.0) - 0.5).abs() < 0.12, "{}", nth(&saw, 2.0));
    assert!((nth(&saw, 3.0) - 0.33).abs() < 0.12, "{}", nth(&saw, 3.0));
    let between = |heard: &[f32]| {
        (20..80)
            .map(|n| level(heard, 110.0 * (n as f32 + 0.5)))
            .fold(0.0, f64::max)
    };
    // Rounding decides which noise it is, so this differs from one computer to another.
    for feedback in [5.0, 6.3, 7.0] {
        let noise = between(&of(feedback));
        assert!(noise > 10.0 * between(&saw), "{feedback}: {noise}");
    }
}

#[test]
fn a_high_note_that_starts_even_higher_brings_no_false_tones() {
    let mut params = alone(0.0, some(&[(1, (1.0, 1.0))]));
    params["pitchFrom"] = json!(36);
    params["pitchFall"] = json!(60);
    // It is at about 30 kHz, which would come back at 18 kHz.
    let heard = play(params, 4_000.0, 0.2);
    assert!(peak(&heard[at(0.02)..]) < 1e-3);
}

#[test]
fn an_operator_that_stands_still_does_not_push_the_speaker() {
    for wave in ["sine", "half", "full", "triangle"] {
        let mut params = alone(0.0, some(&[(1, (0.0, 1.0)), (2, (1.0, 0.1))]));
        params["op1"]["wave"] = json!(wave);
        let heard = play(params, 220.0, 0.6);
        let mean = heard[at(0.1)..at(0.5)].iter().sum::<f32>() / at(0.4) as f32;
        assert!(mean.abs() < 1e-3, "{wave}: {mean}");
    }
}
