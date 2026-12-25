//! Notes with settings of their own.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::float_cmp,
    clippy::needless_pass_by_value,
    clippy::unnecessary_box_returns,
    reason = "small known numbers, and helpers that read like a plan"
)]

mod common;

use common::{SAMPLE_RATE, at, plan, sounds, track};
use score_engine::{Engine, prepare};
use serde_json::{Value, json};

/// The left side of a bar with one track.
fn play(instrument: &str, params: Value, notes: Value) -> Vec<f32> {
    let bar = common::bar(&plan(0, vec![track("one", instrument, params, notes)]));
    let (frames, _) = common::frames(Engine::new(bar, SAMPLE_RATE), at(2.0));
    frames.iter().map(|[left, _]| *left).collect()
}

/// Two notes a beat apart that do not overlap, the second with `own` settings.
fn pair(own: &Value) -> Value {
    json!([
        { "beat": 0, "frequency": 220, "seconds": 0.1 },
        { "beat": 2, "frequency": 220, "seconds": 0.1, "params": own }
    ])
}

#[test]
fn a_note_sounds_as_it_does_on_a_track_with_its_settings() {
    let release = json!({ "attack": 0.01, "decay": 0.1, "sustain": 0.5, "release": 0.2 });
    for (instrument, usual, own) in [
        (
            "fmsynth",
            json!({ "modIndex": 1 }),
            json!({ "modIndex": 8 }),
        ),
        (
            "synth",
            json!({ "wave": "sine" }),
            json!({ "wave": "square", "envelope": release }),
        ),
        (
            "bass-303",
            json!({ "resonance": 2 }),
            json!({ "resonance": 20 }),
        ),
        (
            "kick808",
            json!({ "decay": 0.2 }),
            json!({ "decay": 0.5, "drive": 5 }),
        ),
        ("supersaw", json!({ "detune": 5 }), json!({ "detune": 60 })),
    ] {
        let both = play(instrument, usual.clone(), pair(&own));
        let first = play(instrument, usual, pair(&json!({})));
        let second = play(instrument, own, pair(&json!({})));
        let half = at(1.0);
        assert_eq!(both[..half], first[..half], "{instrument}");
        let apart = both[half..]
            .iter()
            .zip(&second[half..])
            .map(|(a, b)| (a - b).abs())
            .fold(0.0, f32::max);
        assert!(apart < 1e-3, "{instrument}: {apart}");
        assert_ne!(both[half..], first[half..], "{instrument}");
    }
}

#[test]
fn a_setting_that_is_null_is_left_out() {
    let with = play(
        "fmsynth",
        json!({ "modIndex": 9 }),
        pair(&json!({ "modIndex": null })),
    );
    let without = play("fmsynth", json!({}), pair(&json!({})));
    let half = at(1.0);
    assert!(
        with[half..]
            .iter()
            .zip(&without[half..])
            .all(|(a, b)| (a - b).abs() < 1e-3)
    );
}

#[test]
fn a_note_can_have_a_glide_of_its_own() {
    let notes = |own: Value| {
        json!([
            { "beat": 0, "frequency": 220, "seconds": 0.1 },
            { "beat": 1, "frequency": 440, "seconds": 0.4, "params": own }
        ])
    };
    let level = |own: Value| {
        let sound = play("synth", json!({ "wave": "sine" }), notes(own));
        common::level(&sound[at(0.55)..at(0.65)], 440.0)
    };
    assert!(level(json!({})) > 10.0 * level(json!({ "glide": 2 })));
}

#[test]
fn a_drum_without_a_length_lasts_as_long_as_its_own_settings_say() {
    let sound = |own: Value| {
        play(
            "kick808",
            json!({ "decay": 0.1 }),
            json!([{ "beat": 0, "params": own }]),
        )
    };
    let peak = |sound: &[f32]| {
        sound[at(0.5)..at(0.6)]
            .iter()
            .fold(0.0_f32, |most, x| most.max(x.abs()))
    };
    assert!(peak(&sound(json!({ "decay": 2 }))) > 10.0 * peak(&sound(json!({}))));
}

#[test]
fn a_setting_that_only_a_note_has_and_nothing_uses_is_reported_once() {
    let mut notes = pair(&json!({ "modIndex": 3, "wobbliness": 2 }));
    notes[0]["params"] = json!({ "wobbliness": 1 });
    let plan = serde_json::from_value(plan(0, vec![track("one", "fmsynth", json!({}), notes)]))
        .expect("a plan");
    let skipped = prepare(&plan, SAMPLE_RATE, sounds())
        .expect("a bar")
        .skipped;
    let lines: Vec<String> = skipped.iter().map(ToString::to_string).collect();
    assert_eq!(
        lines,
        ["one: 'wobbliness' does nothing on this instrument yet"]
    );
}

#[test]
fn a_note_that_the_303_slides_into_keeps_the_sound_it_comes_from() {
    let notes = |own: Value| {
        json!([
            { "beat": 0, "frequency": 110, "seconds": 0.5, "slide": true },
            { "beat": 1, "frequency": 220, "seconds": 0.2, "params": own }
        ])
    };
    let settings = json!({ "resonance": 5 });
    assert_eq!(
        play(
            "bass-303",
            settings.clone(),
            notes(json!({ "resonance": 25 }))
        ),
        play("bass-303", settings, notes(json!({})))
    );
}
