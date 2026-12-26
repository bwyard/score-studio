//! What makes the reese, the 808 bass, the donk, the noise, the hoover, the sync lead and the piano what they are.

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

use common::{SAMPLE_RATE, at, bar, frames, level, peak, plan, sound, track};
use score_engine::Engine;
use serde_json::{Value, json};

fn play(instrument: &str, params: Value, hz: f32, held: f32, seconds: f32) -> Vec<f32> {
    let notes = json!([{ "beat": 0, "frequency": hz, "seconds": held }]);
    sound(track("a", instrument, params, notes), seconds)
}

fn power(signal: &[f32]) -> f32 {
    (signal.iter().map(|x| x * x).sum::<f32>() / signal.len() as f32).sqrt()
}

/// How often the signal comes up through zero in a second.
fn turns(signal: &[f32]) -> f32 {
    let ups = signal
        .windows(2)
        .filter(|two| two[0] < 0.0 && two[1] >= 0.0);
    ups.count() as f32 * SAMPLE_RATE as f32 / signal.len() as f32
}

#[test]
fn a_reese_beats_as_fast_as_its_detune_says_and_keeps_its_low_end() {
    // Two saws 100 cents above and nearly as much below 110 Hz are about 12.6 Hz apart.
    let params = json!({ "detune": 100, "sub": 0.5, "filter": { "frequency": 2000 } });
    let heard = play("reese", params.clone(), 110.0, 1.9, 1.8);
    let loud: Vec<f32> = heard[at(0.2)..].chunks(at(0.005)).map(power).collect();
    let mean = loud.iter().sum::<f32>() / loud.len() as f32;
    let beats = |hz: f32| {
        let (re, im) = loud
            .iter()
            .enumerate()
            .fold((0.0, 0.0), |(re, im), (n, x)| {
                let angle = std::f32::consts::TAU * hz * n as f32 * 0.005;
                (re + (x - mean) * angle.cos(), im + (x - mean) * angle.sin())
            });
        re.hypot(im)
    };
    let fastest = (4..40)
        .map(|n| n as f32 * 0.5)
        .max_by(|a, b| beats(*a).total_cmp(&beats(*b)))
        .expect("a rate");
    assert!((fastest - 12.6).abs() < 0.8, "{fastest}");

    let low = |sub: f32| {
        let mut params = params.clone();
        params["sub"] = json!(sub);
        level(
            &play("reese", params, 110.0, 1.9, 1.8)[at(0.3)..at(1.3)],
            55.0,
        )
    };
    assert!(low(0.0) < 0.02 * low(1.0));
    assert!((low(0.5) / low(1.0) - 0.5).abs() < 0.05);
}

#[test]
fn an_808_bass_falls_to_the_pitch_of_its_note_and_fades_by_itself() {
    let plain = json!({ "drive": 0, "envelope": { "decay": 2.5 } });
    for hz in [55.0, 110.0] {
        let heard = play("bass808", plain.clone(), hz, 1.9, 1.9);
        assert!((turns(&heard[at(0.1)..at(1.1)]) - hz).abs() < 1.5, "{hz}");
        assert!(turns(&heard[..at(0.02)]) > 1.8 * hz, "{hz}");
        assert!(peak(&heard[at(1.6)..]) < 0.1 * peak(&heard), "{hz}");
    }
    let short = play("bass808", plain, 55.0, 0.3, 1.0);
    assert!(peak(&short[at(0.2)..at(0.3)]) > 0.1);
    assert!(peak(&short[at(0.45)..]) < 1e-4);
}

#[test]
fn drive_gives_an_808_bass_overtones_for_small_speakers() {
    let third = |drive: f32| {
        let heard = play(
            "bass808",
            json!({ "drive": drive, "pitchFrom": 0 }),
            55.0,
            1.9,
            0.6,
        );
        let heard = &heard[at(0.1)..at(0.5)];
        level(heard, 165.0) / level(heard, 55.0)
    };
    assert!(third(0.0) < 0.002, "{}", third(0.0));
    assert!(third(1.5) > 0.02, "{}", third(1.5));
    assert!(third(8.0) > 3.0 * third(1.5));
}

#[test]
fn a_donk_is_short_and_hollow_and_falls() {
    let heard = play("donk", json!({}), 220.0, 0.6, 0.8);
    assert!(peak(&heard[..at(0.05)]) > 0.3);
    assert!(peak(&heard[at(0.5)..]) < 0.01 * peak(&heard));
    let still = play("donk", json!({ "pitchFrom": 0 }), 220.0, 0.6, 0.8);
    let still = &still[..at(0.05)];
    let of = |n: f32| level(still, 220.0 * n);
    // Hollow: the odd overtones are there, the even ones are not.
    assert!(of(3.0) > 0.15 * of(1.0), "{} {}", of(3.0), of(1.0));
    assert!(of(2.0) < 0.3 * of(3.0), "{} {}", of(2.0), of(3.0));
    let first = |sound: &[f32]| {
        sound
            .iter()
            .position(|x| *x < 0.0)
            .expect("a first half turn")
    };
    assert!(first(&heard) < first(still));
}

#[test]
fn noise_is_even_up_to_its_filter_and_another_one_left_and_right() {
    let notes = json!([{ "beat": 0, "frequency": 220, "seconds": 1.9 }]);
    let one = track(
        "a",
        "noise",
        json!({ "filter": { "frequency": 4000 } }),
        notes,
    );
    let (heard, _) = frames(Engine::new(bar(&plan(0, vec![one])), SAMPLE_RATE), at(1.8));
    let heard = &heard[at(0.2)..];
    let side = |n: usize| heard.iter().map(|frame| frame[n]).collect::<Vec<_>>();
    let (left, right) = (side(0), side(1));
    let along: f32 = left.iter().zip(&right).map(|(a, b)| a * b).sum::<f32>() / left.len() as f32;
    assert!((along / (power(&left) * power(&right))).abs() < 0.05);
    assert!((power(&left) / power(&right) - 1.0).abs() < 0.05);
    // The mean over many places, because each one alone is as random as the noise.
    let around = |hz: f32| {
        (0..60)
            .map(|n| level(&left, hz + 5.0 * n as f32).powi(2))
            .sum::<f64>()
            .sqrt()
    };
    assert!((around(500.0) / around(1_500.0) - 1.0).abs() < 0.35);
    assert!(around(12_000.0) < 0.2 * around(1_000.0));
}

#[test]
fn a_higher_note_opens_the_filter_of_the_noise_and_the_same_note_is_the_same_noise() {
    let of = |hz: f32| {
        play(
            "noise",
            json!({ "filter": { "frequency": 1000 } }),
            hz,
            1.0,
            0.9,
        )
    };
    assert_eq!(of(220.0), of(220.0));
    assert_eq!(
        of(440.0),
        play(
            "noise",
            json!({ "filter": { "frequency": 2000 } }),
            220.0,
            1.0,
            0.9
        )
    );
    assert!(power(&of(880.0)) > 1.5 * power(&of(220.0)));
}

/// A bar with one long note whose setting is held at a share of itself.
fn held(instrument: &str, params: Value, setting: &str, share: f64) -> Vec<f32> {
    let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 1.8 }]);
    let mut one = track("a", instrument, params, notes);
    one["movement"] = json!([{ "setting": setting, "low": share, "high": share, "source": { "points": [0, 1] } }]);
    sound(one, 1.0)
}

#[test]
fn half_of_the_drive_or_the_resonance_is_that_setting_halved() {
    let q = |q: u8| json!({ "filter": { "frequency": 1000, "Q": q } });
    for (instrument, setting, whole, half) in [
        (
            "bass808",
            "drive",
            json!({ "drive": 8 }),
            json!({ "drive": 4 }),
        ),
        ("noise", "resonance", q(20), q(10)),
    ] {
        let apart = |a: &[f32], b: &[f32]| {
            let pairs = a.iter().zip(b);
            pairs.map(|(a, b)| (a - b).abs()).fold(0.0, f32::max)
        };
        let moved = held(instrument, whole.clone(), setting, 0.5);
        let expected = held(instrument, half, setting, 1.0);
        assert!(apart(&moved, &expected) < 1e-3, "{instrument}");
        let still = held(instrument, whole, setting, 1.0);
        assert!(apart(&moved, &still) > 0.05, "{instrument}");
    }
}

/// Which multiple of `hz` is the loudest, from the `from`th on.
fn loudest_multiple(signal: &[f32], hz: f32, from: usize) -> usize {
    (from..40)
        .max_by(|a, b| level(signal, hz * *a as f32).total_cmp(&level(signal, hz * *b as f32)))
        .expect("a multiple")
}

#[test]
fn a_hoover_falls_into_its_note_and_has_a_square_an_octave_below() {
    let of = |params: Value| play("hoover", params, 220.0, 1.5, 1.4);
    let plain = json!({ "detune": 0, "pitchFrom": 0 });
    let still = |sub: f32| {
        let mut params = plain.clone();
        params["sub"] = json!(sub);
        of(params)[at(0.3)..at(1.3)].to_vec()
    };
    let (without, with) = (still(0.0), still(1.0));
    // The first and the third of a square are there, the second is not.
    assert!(level(&without, 110.0) < 0.01 * level(&with, 110.0));
    assert!((level(&with, 330.0) / level(&with, 110.0) - 1.0 / 3.0).abs() < 0.05);
    let high = json!({ "detune": 0, "pitchFrom": 12, "pitchFall": 0.5, "sub": 0 });
    let falling = of(high);
    let (start, end) = (&falling[at(0.0)..at(0.03)], &falling[at(0.7)..at(1.3)]);
    assert!(level(start, 400.0) > 2.0 * level(start, 220.0));
    assert!(level(end, 220.0) > 20.0 * level(end, 400.0));
}

#[test]
fn the_gap_in_a_hoover_moves() {
    let heard = play(
        "hoover",
        json!({ "detune": 0, "pitchFrom": 0, "sub": 0 }),
        220.0,
        1.9,
        1.8,
    );
    // The gap comes back five times a second, and with it how loud an overtone is.
    let second: Vec<f64> = (0..20)
        .map(|n| level(&heard[at(0.3 + 0.01 * n as f32)..][..at(0.02)], 440.0))
        .collect();
    let (least, most) = second
        .iter()
        .fold((f64::MAX, 0.0_f64), |(a, b), x| (a.min(*x), b.max(*x)));
    assert!(most > 1.3 * least, "{least} {most}");
}

#[test]
fn a_sync_lead_keeps_its_pitch_while_its_loudest_overtone_sweeps_down() {
    let params = json!({ "detune": 0, "sync": 9.5, "filter": { "frequency": 18000 },
        "syncAdsr": { "attack": 0, "decay": 1, "sustain": 0 } });
    let heard = play("synclead", params, 110.0, 1.9, 1.8);
    let loudest = |from: f32| loudest_multiple(&heard[at(from)..at(from + 0.04)], 110.0, 1);
    let places = [0.0, 0.1, 0.3, 0.8].map(loudest);
    assert!(places[0] >= 7, "{places:?}");
    assert!(places.is_sorted_by(|a, b| a >= b), "{places:?}");
    assert_eq!(loudest(1.3), 1);
    // Nothing between the multiples of the note.
    let steady = play(
        "synclead",
        json!({ "detune": 0, "sync": 5.3, "syncAdsr": { "attack": 0, "decay": 0, "sustain": 1 } }),
        110.0,
        1.9,
        1.8,
    );
    let steady = &steady[at(0.3)..at(1.3)];
    let top = level(steady, 110.0 * loudest_multiple(steady, 110.0, 1) as f32);
    for n in 1..30 {
        let between = level(steady, 110.0 * (n as f32 + 0.5));
        assert!(between < 0.003 * top, "{n}: {between} of {top}");
    }
}

#[test]
fn high_notes_of_a_sync_lead_bring_no_false_tones() {
    let of = |sync: f32, hz: f32| {
        let params = json!({ "detune": 0, "sync": sync, "filter": { "frequency": 20000 },
            "syncAdsr": { "attack": 0, "decay": 0, "sustain": 1 } });
        play("synclead", params, hz, 1.9, 1.3)[at(0.2)..at(1.2)].to_vec()
    };
    let high = of(7.7, 1_760.0);
    let tones = (1..10)
        .map(|n| level(&high, 1_760.0 * n as f32))
        .fold(0.0, f64::max);
    for hz in (1..170).map(|n| n as f32 * 100.0) {
        if (0.05..0.95).contains(&(hz / 1_760.0).fract()) {
            assert!(level(&high, hz) < 0.03 * tones, "{hz}");
        }
    }
}

#[test]
fn the_overtones_of_a_piano_are_a_little_too_high_and_fade_first() {
    let heard = play("piano", json!({}), 220.0, 1.9, 1.9);
    let start = &heard[at(0.05)..at(0.55)];
    let around = |n: f32| {
        (-10..60)
            .map(|cents| 220.0 * n * (cents as f32 / 1_200.0).exp2())
            .max_by(|a, b| level(start, *a).total_cmp(&level(start, *b)))
            .expect("a pitch")
    };
    assert!((around(1.0) - 220.0).abs() < 0.6);
    // n √(1 + 0.00035 n²) at 12 is 42 cents higher.
    let twelfth = 1_200.0 * (around(12.0) / (12.0 * 220.0)).log2();
    assert!((twelfth - 42.0).abs() < 4.0, "{twelfth}");
    let left =
        |hz: f32| level(&heard[at(1.0)..at(1.4)], hz) / level(&heard[at(0.02)..at(0.42)], hz);
    assert!(left(around(12.0)) < 0.3 * left(220.0));
    assert!(left(220.0) > 0.1);
}

#[test]
fn a_piano_stops_when_it_is_let_go_and_soft_notes_are_darker() {
    let short = play("piano", json!({}), 220.0, 0.3, 1.0);
    assert!(peak(&short[at(0.2)..at(0.3)]) > 0.1);
    assert!(peak(&short[at(0.5)..]) < 1e-3);
    let of = |velocity: f32, touch: f32| {
        let notes = json!([{ "beat": 0, "frequency": 220, "seconds": 1, "velocity": velocity }]);
        let heard = sound(track("a", "piano", json!({ "touch": touch }), notes), 0.4);
        let heard = heard[at(0.05)..].to_vec();
        level(&heard, 1_545.0) / level(&heard, 220.0)
    };
    assert!(of(0.3, 0.5) < 0.6 * of(1.0, 0.5));
    assert!((of(0.3, 0.0) / of(1.0, 0.0) - 1.0).abs() < 1e-6);
}
