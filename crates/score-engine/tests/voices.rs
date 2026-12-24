//! The kick, hi-hats and 303, measured by what comes out of the speakers.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::float_cmp,
    clippy::manual_assert_eq,
    clippy::needless_pass_by_value,
    clippy::unnecessary_box_returns,
    reason = "small known numbers, exact comparisons on purpose, failures that must not print every sample, and helpers that read like a plan"
)]

mod common;

use common::{SAMPLE_RATE, at, level, peak, sound, strongest, track};
use serde_json::{Value, json};

fn hit(instrument: &str, params: Value) -> Vec<f32> {
    sound(track("a", instrument, params, json!([{ "beat": 0 }])), 1.5)
}

fn bass(params: Value, notes: Value) -> Vec<f32> {
    sound(track("a", "bass-303", params, notes), 1.5)
}

fn largest_jump(signal: &[f32]) -> f32 {
    signal
        .windows(2)
        .fold(0.0, |most, pair| most.max((pair[1] - pair[0]).abs()))
}

#[test]
fn kick_falls_to_its_end_pitch() {
    let kick = hit("kick909", json!({ "clickLevel": 0 }));
    let tail = strongest(&kick[at(0.2)..at(0.5)], 30..100);
    assert!((54..=58).contains(&tail), "tail at {tail} Hz");
}

#[test]
fn kick_ends_after_its_decay() {
    let kick = hit("kick909", json!({ "decay": 0.3 }));
    assert!(peak(&kick[at(0.2)..at(0.3)]) > 0.005);
    assert_eq!(peak(&kick[at(0.31)..]), 0.0);
}

#[test]
fn a_large_chord_rings_into_the_next_one() {
    let chord = |beat: f32, root: f32| {
        (0..8).map(move |n| json!({ "beat": beat, "frequency": root * (1.0 + 0.25 * n as f32), "seconds": 0.4 }))
    };
    let play = |notes: Vec<Value>| {
        let envelope = json!({ "attack": 0.01, "sustain": 0.8, "release": 1.0 });
        let params = json!({ "wave": "sine", "envelope": envelope });
        let mut track = track("a", "synth", params, json!(notes));
        // Quiet enough for the limiter to leave it alone.
        track["gain"] = json!(0.05);
        sound(track, 1.5)
    };
    let (first, second) = (
        play(chord(0.0, 220.0).collect()),
        play(chord(1.0, 247.0).collect()),
    );
    let both = play(chord(0.0, 220.0).chain(chord(1.0, 247.0)).collect());
    assert!(peak(&first[at(0.6)..at(0.8)]) > 0.01);
    for (n, heard) in both.iter().enumerate() {
        assert!((heard - first[n] - second[n]).abs() < 1e-5, "sample {n}");
    }
}

#[test]
fn hihat_sits_above_the_other_drums() {
    let hat = hit("hihat808", json!({}));
    let low = (1..20).map(|n| level(&hat[..at(0.05)], 100.0 * n as f32));
    let high = (60..100).map(|n| level(&hat[..at(0.05)], 100.0 * n as f32));
    assert!(high.fold(0.0, f64::max) > 10.0 * low.fold(0.0, f64::max));
}

#[test]
fn an_open_hihat_rings_longer() {
    let closed = hit("hihat808", json!({}));
    let open = hit("hihat808", json!({ "open": true }));
    assert_eq!(peak(&closed[at(0.09)..]), 0.0);
    assert!(peak(&open[at(0.2)..at(0.25)]) > 0.001);
    assert_eq!(peak(&open[at(0.31)..]), 0.0);
}

#[test]
fn bass_plays_the_written_pitch() {
    for hz in [55, 110, 220] {
        let note = bass(
            json!({}),
            json!([{ "beat": 0, "frequency": hz, "seconds": 1.0 }]),
        );
        assert_eq!(strongest(&note[at(0.3)..at(0.9)], 30..300), hz);
    }
}

#[test]
fn bass_filter_opens_and_closes() {
    let note = bass(
        json!({}),
        json!([{ "beat": 0, "frequency": 110, "seconds": 1.0 }]),
    );
    let bright = |from: f32| {
        level(&note[at(from)..at(from + 0.05)], 2_200.0)
            / level(&note[at(from)..at(from + 0.05)], 110.0)
    };
    assert!(
        bright(0.01) > 5.0 * bright(0.5),
        "{} then {}",
        bright(0.01),
        bright(0.5)
    );
}

#[test]
fn bass_resonance_is_in_decibels() {
    // Square and steady: no filter movement, cutoff on the third harmonic.
    let third = |resonance: f32| {
        let params =
            json!({ "wave": "square", "cutoff": 330, "envDepth": 0, "resonance": resonance });
        let note = bass(
            params,
            json!([{ "beat": 0, "frequency": 110, "seconds": 1.4 }]),
        );
        level(&note[at(0.4)..at(1.4)], 330.0)
    };
    let gained = 20.0 * (third(12.0) / third(0.0)).log10();
    assert!((gained - 12.0).abs() < 1.0, "{gained} dB");
}

#[test]
fn bass_stops_after_its_release() {
    let note = bass(
        json!({}),
        json!([{ "beat": 0, "frequency": 110, "seconds": 0.3 }]),
    );
    assert!(peak(&note[at(0.25)..at(0.3)]) > 0.01);
    assert_eq!(peak(&note[at(0.42)..]), 0.0);
}

#[test]
fn an_accent_is_louder() {
    let note = |accent: bool| {
        let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 0.5, "accent": accent }]);
        level(&bass(json!({}), notes)[at(0.05)..at(0.45)], 110.0)
    };
    assert!(note(true) > 1.3 * note(false));
}

#[test]
fn a_slide_holds_the_note_and_moves_to_the_next_pitch() {
    let slide = |slide: bool| {
        let notes = json!([
            { "beat": 0, "frequency": 110, "seconds": 0.1, "slide": slide },
            { "beat": 1, "frequency": 220, "seconds": 0.5 }
        ]);
        bass(json!({}), notes)
    };
    assert!(peak(&slide(true)[at(0.4)..at(0.49)]) > 0.01);
    assert_eq!(peak(&slide(false)[at(0.4)..at(0.49)]), 0.0);
    assert_eq!(strongest(&slide(true)[at(0.6)..at(0.9)], 50..300), 220);
}

#[test]
fn a_slide_takes_the_accent_of_the_note_it_leads_to() {
    let bass_with = |first: bool, second: bool| {
        let notes = json!([
            { "beat": 0, "frequency": 110, "seconds": 0.5, "slide": true, "accent": first },
            { "beat": 0.9, "frequency": 110, "seconds": 0.5, "accent": second }
        ]);
        bass(
            json!({ "wave": "square", "cutoff": 200, "envDepth": 0, "resonance": 0 }),
            notes,
        )
    };
    let second = |first, second| level(&bass_with(first, second)[at(0.6)..at(0.9)], 110.0);
    let accented = second(false, true) / second(false, false);
    assert!((accented - 1.5).abs() < 0.02, "{accented}");
    assert!((second(true, false) / second(false, false) - 1.0).abs() < 0.02);

    let slid = bass_with(false, true);
    let jump = |from: f32| largest_jump(&slid[at(from)..at(from + 0.05)]);
    assert!(
        jump(0.43) < 1.05 * jump(0.7),
        "{} against {}",
        jump(0.43),
        jump(0.7)
    );
}

#[test]
fn a_new_note_takes_over_from_the_last_without_a_jump() {
    let notes = json!([
        { "beat": 0, "frequency": 110, "seconds": 1.0 },
        { "beat": 1, "frequency": 82, "seconds": 0.9 }
    ]);
    // A filtered square this low moves slowly, so a cut-off note would stand out.
    let both = bass(
        json!({ "wave": "square", "cutoff": 200, "envDepth": 0, "resonance": 0 }),
        notes,
    );
    let steady = largest_jump(&both[at(0.3)..at(0.45)]);
    let change = largest_jump(&both[at(0.49)..at(0.51)]);
    assert!(change < 2.0 * steady, "{change} against {steady}");
    assert_eq!(strongest(&both[at(0.6)..at(1.0)], 50..150), 82);
}

#[test]
fn hits_of_a_drum_overlap() {
    let kicks = |notes| {
        sound(
            track("a", "kick909", json!({ "clickLevel": 0 }), notes),
            1.0,
        )
    };
    let first = kicks(json!([{ "beat": 0 }]));
    let second = kicks(json!([{ "beat": 1 }]));
    let both = kicks(json!([{ "beat": 0 }, { "beat": 1 }]));
    let quiet = at(0.62)..at(0.65);
    for n in quiet {
        assert!((both[n] - first[n] - second[n]).abs() < 1e-6);
    }
}

#[test]
fn extreme_settings_stay_finite() {
    let extremes = [
        (
            "kick909",
            json!({ "startFreq": 1e30, "endFreq": -1e30, "pitchFall": 0, "decay": 1e30, "clickLevel": 1e30, "clickDecay": -1 }),
        ),
        ("hihat808", json!({ "decay": 1e30 })),
        (
            "bass-303",
            json!({
                "cutoff": 1e30, "resonance": 1e30, "envDepth": 1e30, "accentAmount": 1e30, "slideTime": 0,
                "ampAdsr": { "attack": -1, "decay": 0, "sustain": 9, "release": 0 }, "filterAdsr": { "attack": 0, "decay": 0 }
            }),
        ),
    ];
    for (instrument, huge) in extremes {
        let notes = json!([{ "beat": 0, "frequency": 1e30, "seconds": 0.5, "accent": true, "slide": true }, { "beat": 1, "frequency": 1e-30 }]);
        let signal = sound(track("a", instrument, huge, notes), 1.5);
        assert!(
            signal.iter().all(|x| x.is_finite() && x.abs() <= 1.0),
            "{instrument}"
        );
    }
    assert_eq!(SAMPLE_RATE, 48_000);
}
