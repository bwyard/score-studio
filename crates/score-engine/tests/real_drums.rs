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

use common::{SAMPLE_RATE, at, bar, frames, level, peak, plan, sound, strongest, track};
use score_engine::Engine;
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

/// Power of the noise and tones between these pitches, in decibels of all of it, for each part of a recording.
const EDGES: [u32; 10] = [
    320, 640, 1_250, 2_500, 3_500, 5_000, 7_000, 9_000, 12_000, 16_000,
];

fn balance(part: &[f32]) -> Vec<f64> {
    let powers: Vec<f64> = EDGES
        .windows(2)
        .map(|edge| power(part, edge[0]..edge[1]))
        .collect();
    let all: f64 = powers.iter().sum();
    powers.iter().map(|power| decibels(power / all)).collect()
}

#[test]
fn cymbals_and_what_is_shaken_have_the_balance_of_the_recordings() {
    let recorded = [
        (
            "hihat909",
            (0.02, 0.1),
            [-19.0, -17.0, -13.0, -12.0, -7.5, -5.0, -7.5, -9.0, -15.0],
        ),
        (
            "hihatopen909",
            (0.05, 0.25),
            [-19.0, -18.0, -9.0, -14.0, -7.5, -5.0, -7.5, -10.0, -16.5],
        ),
        (
            "crash",
            (0.05, 0.25),
            [-14.0, -16.0, -12.0, -8.5, -5.5, -6.0, -9.0, -14.5, -20.0],
        ),
        (
            "ride",
            (0.05, 0.25),
            [-18.0, -17.0, -16.0, -9.0, -10.0, -4.5, -6.0, -11.5, -17.0],
        ),
        (
            "shaker",
            (0.0, 0.06),
            [-44.0, -34.0, -26.0, -22.0, -16.0, -10.5, -8.0, -3.5, -8.0],
        ),
        (
            "tambourine",
            (0.02, 0.12),
            [-40.0, -33.0, -24.0, -20.0, -13.0, -3.5, -6.0, -9.0, -14.0],
        ),
    ];
    for (name, (from, to), expected) in recorded {
        let heard = balance(&hit(name, json!({}))[at(from)..at(to)]);
        for ((edge, heard), expected) in EDGES.iter().zip(&heard).zip(expected) {
            let allowed = if expected < -12.0 { 5.0 } else { 3.0 };
            assert!(
                (heard - expected).abs() < allowed,
                "{name} from {edge} Hz: {heard:.1} dB, recorded {expected}"
            );
        }
    }
}

/// The last moment at which it is this loud, in decibels under its loudest.
fn quieter(heard: &[f32], under: f32) -> f32 {
    let step = at(0.004);
    let levels: Vec<f32> = heard
        .chunks(step)
        .map(|part| (part.iter().map(|x| x * x).sum::<f32>() / step as f32).sqrt())
        .collect();
    let most = levels.iter().copied().fold(0.0, f32::max) * 10_f32.powf(-under / 20.0);
    levels
        .iter()
        .rposition(|level| *level > most)
        .expect("a sound") as f32
        * 0.004
}

#[test]
fn the_new_drums_fade_like_the_recordings() {
    // Seconds until they are 12 and 30 dB quieter.
    let recorded = [
        ("hihat909", 0.036, 0.092),
        ("hihatopen909", 0.156, 0.388),
        ("crash", 0.616, 1.064),
        ("ride", 0.444, 1.132),
        ("tambourine", 0.068, 0.148),
        ("tom", 0.124, 0.272),
        ("conga", 0.052, 0.132),
        ("rimshot", 0.012, 0.028),
    ];
    for (name, twelve, thirty) in recorded {
        let engine_track = track("a", name, json!({}), json!([{ "beat": 0 }]));
        let heard = sound(engine_track, 1.5);
        for (under, expected) in [(12.0, twelve), (30.0, thirty)] {
            let found = quieter(&heard, under);
            assert!(
                (found - expected).abs() < 0.006 + 0.27 * expected,
                "{name} is {under} dB down after {found} s, recorded {expected}"
            );
        }
    }
}

#[test]
fn a_crash_starts_with_the_hit_and_a_ride_keeps_its_bell() {
    let crash = hit("crash", json!({}));
    let low = |part: &[f32]| decibels(power(part, 320..900) / power(part, 320..16_000));
    let (front, after) = (low(&crash[..at(0.03)]), low(&crash[at(0.1)..at(0.4)]));
    assert!(front > -5.0 && after < -11.0, "{front} and then {after} dB");
    let share = |bell: f64| {
        let ride = hit("ride", json!({ "bell": bell }));
        let part = &ride[at(0.4)..at(0.7)];
        decibels(power(part, 2_772..2_793) / power(part, 1_250..16_000))
    };
    let (none, usual, all) = (share(0.0), share(0.5), share(1.0));
    assert!((-10.0..-3.0).contains(&usual), "{usual} dB");
    assert!(
        none < usual - 6.0 && all > usual + 1.0,
        "{none} {usual} {all}"
    );
}

#[test]
fn a_shaker_starts_softly() {
    let shaker = hit("shaker", json!({}));
    let around = |seconds: f32| peak(&shaker[at(seconds)..at(seconds + 0.004)]);
    assert!(around(0.0) < 0.35 * around(0.018));
    assert!(around(0.06) < 0.2 * around(0.018));
}

#[test]
fn toms_and_congas_fall_to_their_pitch() {
    // Where the machines are after a few waves, and at the end.
    for (name, own, early, seconds) in [("tom", 110.0, 1.13, 0.05), ("conga", 281.0, 1.0, 0.02)] {
        let drum = hit(name, json!({}));
        let (first, last) = (pitch(&drum, seconds) / own, pitch(&drum, 0.15) / own);
        assert!((first - early).abs() < 0.06, "{name}: {first}");
        assert!((last - 1.0).abs() < 0.04, "{name}: {last}");
        let higher = hit(name, json!({ "pitchFrom": 24, "pitchFall": 0.4 }));
        assert!(pitch(&higher, 0.03) > 1.8 * own, "{name}");
    }
}

#[test]
fn a_rimshot_is_three_tones_and_the_lowest_stays() {
    let rim = hit("rimshot", json!({}));
    for hz in [231, 478, 998] {
        let found = strongest(&rim[..at(0.03)], hz - hz / 5..hz + hz / 5);
        assert!(found.abs_diff(hz) < hz / 12, "{found} and not {hz} Hz");
    }
    let low = |part: &[f32]| 2.0 * decibels(level(part, 231.0) / level(part, 998.0));
    assert!(low(&rim[..at(0.015)]) < 0.0);
    assert!(low(&rim[at(0.03)..at(0.08)]) > 12.0);
}

#[test]
fn no_two_hits_of_a_noisy_drum_are_the_same_but_a_song_is() {
    for name in [
        "hihat909",
        "crash",
        "ride",
        "shaker",
        "tambourine",
        "tom",
        "rimshot",
    ] {
        let twice = || {
            sound(
                track(
                    "a",
                    name,
                    json!({ "decay": 0.05 }),
                    json!([{ "beat": 0 }, { "beat": 1 }]),
                ),
                1.0,
            )
        };
        let heard = twice();
        assert!(heard == twice(), "{name}");
        let (first, second) = (&heard[..at(0.04)], &heard[at(0.5)..at(0.54)]);
        let apart = first
            .iter()
            .zip(second)
            .map(|(a, b)| (a - b).abs())
            .fold(0.0, f32::max);
        assert!(apart > 0.02 * peak(first), "{name}");
    }
}

#[test]
fn a_closed_hat_cuts_an_open_one() {
    let play = |choked: bool| {
        let with = |id: &str, name: &str, beat: f64| {
            let mut track = track(id, name, json!({}), json!([{ "beat": beat }]));
            if choked {
                track["chokeGroup"] = json!("hats");
            }
            track
        };
        let tracks = vec![with("o", "hihatopen909", 0.0), with("c", "hihat909", 0.25)];
        let engine = Engine::new(bar(&plan(0, tracks)), SAMPLE_RATE);
        frames(engine, at(0.6))
            .0
            .iter()
            .map(|frame| frame[0])
            .collect::<Vec<_>>()
    };
    let (free, cut) = (play(false), play(true));
    let after = |heard: &[f32]| peak(&heard[at(0.3)..at(0.35)]);
    assert!(
        after(&cut) < 0.05 * after(&free) + 1e-4,
        "{} and {}",
        after(&cut),
        after(&free)
    );
}

#[test]
fn a_drum_that_is_tuned_too_high_brings_no_false_tones() {
    // Every tone of these is past what can be heard, and would come back below it.
    for (name, frequency) in [("tom", 19_900), ("conga", 19_900), ("rimshot", 19_900)] {
        let settings = match name {
            "rimshot" => json!({ "decay": 0.5 }),
            _ => json!({ "decay": 0.5, "pitchFrom": 0 }),
        };
        let note = json!([{ "beat": 0, "frequency": frequency }]);
        let heard = sound(track("a", name, settings, note), 0.5);
        assert!(
            peak(&heard[at(0.2)..]) < 5e-3,
            "{name}: {}",
            peak(&heard[at(0.2)..])
        );
    }
}
