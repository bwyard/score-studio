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

//! The drums against numbers measured from recordings of the machines they are named after.

mod common;

use common::{SAMPLE_RATE, at, level, peak, sound, strongest, track};
use serde_json::{Value, json};

/// Level the engine leaves under full scale for tracks to add up in.
const MASTER: f32 = 0.72;

fn hit(instrument: &str, params: Value) -> Vec<f32> {
    sound(track("a", instrument, params, json!([{ "beat": 0 }])), 1.0)
}

/// Pitch of the full wave playing at `seconds`, from where it crosses zero upwards.
fn pitch(signal: &[f32], seconds: f32) -> f32 {
    let crossings: Vec<f32> = signal
        .windows(2)
        .enumerate()
        .filter(|(_, pair)| pair[0] < 0.0 && pair[1] >= 0.0)
        .map(|(n, pair)| n as f32 + pair[0] / (pair[0] - pair[1]))
        .collect();
    let wave = crossings
        .windows(2)
        .find(|wave| wave[1] >= seconds * SAMPLE_RATE as f32)
        .expect("a wave at this time");
    SAMPLE_RATE as f32 / (wave[1] - wave[0])
}

fn power(signal: &[f32], range: std::ops::Range<u32>) -> f64 {
    range
        .step_by(4)
        .map(|hz| level(signal, hz as f32).powi(2))
        .sum()
}

fn decibels(ratio: f64) -> f64 {
    10.0 * ratio.log10()
}

#[test]
fn a_909_kick_falls_like_the_machine() {
    let kick = hit("kick909", json!({ "clickLevel": 0 }));
    for seconds in [0.02, 0.04, 0.07, 0.12, 0.25] {
        let hz = pitch(&kick, seconds);
        let slowest = 56.0 + 234.0 * (-(seconds + 1.0 / hz) / 0.03).exp();
        let fastest = 56.0 + 234.0 * (-(seconds - 1.0 / hz) / 0.03).exp();
        assert!(
            (slowest * 0.98..=fastest * 1.02).contains(&hz),
            "{hz} Hz at {seconds} s, expected {slowest} to {fastest}"
        );
    }
}

#[test]
fn a_909_kick_holds_its_level_before_it_fades() {
    let kick = hit("kick909", json!({ "clickLevel": 0 }));
    let around = |seconds: f32| peak(&kick[at(seconds)..at(seconds + 0.02)]);
    let full = around(0.005);
    assert!((around(0.045) / full - 1.0).abs() < 0.05);
    // The machine's fade loses two thirds every 90 ms.
    assert!((around(0.155) / full - 0.37).abs() < 0.06);
    assert!((around(0.245) / full - 0.135).abs() < 0.04);
}

#[test]
fn a_909_kick_has_quiet_overtones() {
    let kick = hit(
        "kick909",
        json!({ "clickLevel": 0, "startFreq": 56, "decay": 5 }),
    );
    let steady = &kick[at(0.1)..at(0.35)];
    let overtone = |times: f32| 2.0 * decibels(level(steady, 56.0 * times) / level(steady, 56.0));
    assert!((overtone(2.0) + 25.0).abs() < 2.0, "{}", overtone(2.0));
    assert!((overtone(3.0) + 28.0).abs() < 2.0, "{}", overtone(3.0));
}

#[test]
fn a_909_click_is_over_in_milliseconds() {
    let click = {
        let with = hit("kick909", json!({}));
        let without = hit("kick909", json!({ "clickLevel": 0 }));
        with.iter()
            .zip(&without)
            .map(|(a, b)| a - b)
            .collect::<Vec<_>>()
    };
    let front = peak(&click[..at(0.003)]);
    assert!((0.05..0.4).contains(&front), "{front}");
    assert!(peak(&click[at(0.006)..]) < 0.15 * front);
}

#[test]
fn a_kick_settles_on_its_pitch_and_starts_well_above() {
    for hz in [45.0, 65.0] {
        let kick = hit("kick", json!({ "synth": { "frequency": hz } }));
        assert!((pitch(&kick, 0.18) / hz - 1.0).abs() < 0.03);
        assert!(pitch(&kick, 0.008) > 2.5 * hz);
    }
}

#[test]
fn an_808_hihat_has_the_balance_of_the_machine() {
    let hat = hit("hihatopen808", json!({}));
    let ring = &hat[..at(0.3)];
    let all = power(ring, 1_000..22_000);
    let recorded = [
        (3_000..5_000, -17.6),
        (5_000..7_000, -3.3),
        (7_000..9_000, -5.6),
        (9_000..12_000, -8.0),
        (12_000..16_000, -11.6),
    ];
    for (band, expected) in recorded {
        let measured = decibels(power(ring, band.clone()) / all);
        assert!(
            (measured - expected).abs() < 2.0,
            "{band:?}: {measured} dB, recorded {expected}"
        );
    }
}

#[test]
fn a_closed_hihat_dies_faster_at_first_than_an_open_one() {
    for (closed, open) in [("hihat", "hihat"), ("hihat808", "hihatopen808")] {
        let halfway = |hat: Vec<f32>, decay: f32| {
            peak(&hat[at(decay * 0.5)..at(decay * 0.55)]) / peak(&hat[..at(decay * 0.1)])
        };
        assert!(
            halfway(hit(closed, json!({ "decay": 0.3 })), 0.3) < 0.2,
            "{closed}"
        );
        let params = if open == "hihat" {
            json!({ "open": true })
        } else {
            json!({})
        };
        assert!(halfway(hit(open, params), 0.3) > 0.35, "{open}");
    }
}

#[test]
fn a_snare_has_two_steady_tones_that_die_before_the_rattle() {
    let snare = hit("snare", json!({ "tone": 8000, "decay": 0.3 }));
    let front = &snare[at(0.005)..at(0.06)];
    assert!((175..=190).contains(&strongest(front, 100..260)));
    assert!((315..=345).contains(&strongest(front, 280..400)));
    let body = |from: f32| level(&snare[at(from)..at(from + 0.03)], 180.0);
    assert!(body(0.08) < 0.06 * body(0.0));
    assert!(peak(&snare[at(0.12)..at(0.15)]) > 0.05);
}

#[test]
fn a_909_click_is_half_pulse_and_half_noise_and_as_loud_as_asked() {
    // Noise averages out, so the sum is that of the pulse: 0.1932 of its length, at half level.
    let sum = |level: f32| {
        let params = |level: f32| json!({ "clickLevel": level, "clickDecay": 0.3, "decay": 0.4 });
        let click = hit("kick909", params(level));
        let body = hit("kick909", params(0.0));
        click.iter().zip(&body).map(|(a, b)| a - b).sum::<f32>()
    };
    let expected = 0.3 * SAMPLE_RATE as f32 * 0.1932 / 2.0 * MASTER;
    for level in [0.1, 0.2] {
        let share = sum(level) / (level * expected);
        assert!((share - 1.0).abs() < 0.08, "{share} at {level}");
    }
}

#[test]
fn hihats_keep_their_place_under_a_kick() {
    let kick = peak(&hit("kick909", json!({})));
    for (hat, low, high) in [("hihat", 0.45, 0.7), ("hihat808", 0.13, 0.2)] {
        let share = peak(&hit(hat, json!({}))) / kick;
        assert!((low..high).contains(&share), "{hat}: {share}");
    }
}

#[test]
fn an_808_kick_is_a_long_sine_that_settles() {
    let kick = hit("kick808", json!({}));
    for seconds in [0.03, 0.05, 0.07, 0.1, 0.3] {
        let hz = pitch(&kick, seconds);
        let recorded = |at: f32| 49.6 + 20.4 * (-at / 0.034).exp();
        let range = recorded(seconds + 1.0 / hz) * 0.99..=recorded(seconds - 1.0 / hz) * 1.01;
        assert!(range.contains(&hz), "{hz} Hz at {seconds} s, not {range:?}");
    }
    // Recorded: 2 dB quieter every 50 ms.
    let around = |seconds: f32| f64::from(peak(&kick[at(seconds)..at(seconds + 0.025)]));
    let lost = 2.0 * decibels(around(0.1) / around(0.4));
    assert!((10.0..14.0).contains(&lost), "{lost} dB");
    let steady = &kick[at(0.1)..at(0.5)];
    assert!(level(steady, 149.0) < 0.02 * level(steady, 49.6));
}

#[test]
fn a_909_snare_has_the_tones_and_the_rattle_of_the_machine() {
    let snare = hit("snare909", json!({}));
    let body = &snare[at(0.03)..at(0.09)];
    assert!((180..=202).contains(&strongest(body, 140..240)));
    assert!((272..=298).contains(&strongest(body, 250..340)));
    let early = strongest(&snare[..at(0.015)], 140..360);
    assert!(early > 205, "{early}");
    let rattle = &snare[at(0.07)..at(0.15)];
    assert!((4_500..8_500).contains(&strongest(rattle, 1_000..16_000)));
    assert!(peak(&snare[at(0.33)..]) < 0.01 * peak(&snare));
}

/// Loudest millisecond of each stretch, for sounds made of noise.
fn bursts(signal: &[f32], times: &[f32]) -> Vec<f32> {
    let loud = |from: f32| {
        let part = &signal[at(from)..at(from + 0.002)];
        (part.iter().map(|x| x * x).sum::<f32>() / part.len() as f32).sqrt()
    };
    times.iter().map(|time| loud(*time)).collect()
}

#[test]
fn a_909_clap_is_four_hands_and_a_room() {
    let clap = hit("clap909", json!({}));
    let hands = bursts(&clap, &[0.0, 0.0107, 0.0214, 0.0321]);
    let between = bursts(&clap, &[0.0085, 0.0192, 0.0299]);
    for (hand, gap) in hands.iter().zip(&between) {
        assert!(*hand > 2.0 * gap, "{hand} and {gap} before the next");
    }
    let room = |seconds: f32| {
        let part = &clap[at(seconds)..at(seconds + 0.06)];
        f64::from(part.iter().map(|x| x * x).sum::<f32>())
    };
    // The room loses two thirds in 124 ms.
    let lost = decibels(room(0.1) / room(0.35));
    assert!((14.0..21.0).contains(&lost), "{lost} dB");
    assert!((800..1_600).contains(&strongest(&clap[..at(0.3)], 300..6_000)));
}

#[test]
fn an_808_cowbell_has_two_tones_and_rings_after_it_drops() {
    let bell = hit("cowbell808", json!({}));
    let ring = &bell[at(0.03)..at(0.25)];
    assert!((538..=560).contains(&strongest(ring, 400..650)));
    assert!((780..=825).contains(&strongest(ring, 700..950)));
    let balance = 2.0 * decibels(level(ring, 540.0) / level(ring, 800.0));
    assert!((-16.0..-6.0).contains(&balance), "{balance} dB");
    let around = |seconds: f32| f64::from(peak(&bell[at(seconds)..at(seconds + 0.01)]));
    let drop = 2.0 * decibels(around(0.0) / around(0.03));
    let after = 2.0 * decibels(around(0.03) / around(0.14));
    assert!((9.0..17.0).contains(&drop), "{drop} dB at first");
    assert!((6.0..12.0).contains(&after), "{after} dB after that");
}
