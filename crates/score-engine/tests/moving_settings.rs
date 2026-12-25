//! Settings of an instrument that move by themselves.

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

/// The left side of a bar with one long note, and a movement if there is one.
fn play(instrument: &str, params: &Value, movement: &Value) -> Vec<f32> {
    let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 1.8 }]);
    let mut one = track("one", instrument, params.clone(), notes);
    one["movement"] = movement.clone();
    if instrument == "fmsynth" && params.get("cutoff").is_some() {
        one["params"] = json!({});
        one["effects"] = json!([{ "effect": "filter", "params": { "frequency": params["cutoff"], "Q": params["Q"], "moves": true } }]);
    }
    let bar = common::bar(&plan(0, vec![one]));
    let (frames, _) = common::frames(Engine::new(bar, SAMPLE_RATE), at(1.8));
    frames.iter().map(|[left, _]| *left).collect()
}

/// A movement that stays at one height.
fn held(setting: &str, height: f64) -> Value {
    json!([{ "setting": setting, "low": height, "high": height, "source": { "points": [0, 1] } }])
}

fn apart(one: &[f32], other: &[f32]) -> f32 {
    one.iter()
        .zip(other)
        .map(|(a, b)| (a - b).abs())
        .fold(0.0, f32::max)
}

#[test]
fn half_of_a_setting_is_the_setting_halved() {
    for (instrument, setting, whole, half) in [
        (
            "fmsynth",
            "index",
            json!({ "modIndex": 8 }),
            json!({ "modIndex": 4 }),
        ),
        (
            "supersaw",
            "detune",
            json!({ "detune": 40 }),
            json!({ "detune": 20 }),
        ),
        (
            "kickHardstyle",
            "drive",
            json!({ "drive": 8 }),
            json!({ "drive": 4 }),
        ),
        (
            "bass-303",
            "resonance",
            json!({ "resonance": 20 }),
            json!({ "resonance": 10 }),
        ),
        (
            "synth",
            "resonance",
            json!({ "filter": { "frequency": 600, "Q": 20 } }),
            json!({ "filter": { "frequency": 600, "Q": 10 } }),
        ),
        (
            "sax",
            "resonance",
            json!({ "filter": { "type": "lowpass", "Q": 20 } }),
            json!({ "filter": { "type": "lowpass", "Q": 10 } }),
        ),
        (
            "pad",
            "resonance",
            json!({ "filter": { "Q": 20 } }),
            json!({ "filter": { "Q": 10 } }),
        ),
        (
            "fmsynth",
            "resonance",
            json!({ "cutoff": 600, "Q": 20 }),
            json!({ "cutoff": 600, "Q": 10 }),
        ),
    ] {
        let moved = play(instrument, &whole, &held(setting, 0.5));
        let expected = play(instrument, &half, &json!([]));
        // A movement of the detune is heard from the first sample on, but starts one step late.
        assert!(
            apart(&moved, &expected) < 2e-2,
            "{instrument} {setting}: {}",
            apart(&moved, &expected)
        );
        let still = play(instrument, &whole, &json!([]));
        assert!(apart(&moved, &still) > 5e-2, "{instrument} {setting}");
        assert_eq!(
            play(instrument, &whole, &held(setting, 1.0)),
            still,
            "{instrument} {setting}"
        );
    }
}

#[test]
fn a_band_that_moves_is_as_narrow_as_its_share_of_the_ratio() {
    let band = |q: f64| json!({ "filter": { "type": "bandpass", "frequency": 600, "Q": q } });
    let moved = play("synth", &band(8.0), &held("resonance", 0.5));
    assert!(apart(&moved, &play("synth", &band(4.0), &json!([]))) < 1e-3);
}

#[test]
fn a_setting_moves_without_a_jump() {
    let rising = |setting: &str| json!([{ "setting": setting, "low": 0, "high": 1, "source": { "points": [0, 1] } }]);
    let step = |sound: &[f32]| {
        sound
            .windows(2)
            .map(|pair| (pair[0] - pair[1]).abs())
            .fold(0.0, f32::max)
    };
    for (instrument, setting, params) in [
        ("fmsynth", "index", json!({ "modIndex": 4, "modRatio": 1 })),
        (
            "kickHardstyle",
            "drive",
            json!({ "drive": 1.5, "decay": 2 }),
        ),
    ] {
        let moving = step(&play(instrument, &params, &rising(setting)));
        let still = step(&play(instrument, &params, &json!([])));
        assert!(moving < 1.1 * still, "{instrument}: {moving}, {still}");
    }
}

#[test]
fn a_little_drive_is_close_to_none_and_as_loud() {
    let loud = |drive: f64| {
        let sound = play("kick808", &json!({ "drive": drive }), &json!([]));
        (sound.iter().map(|x| x * x).sum::<f32>() / 86_400.0).sqrt()
    };
    assert!((loud(0.01) / loud(0.0) - 1.0).abs() < 0.02);
    assert!((loud(0.999) / loud(1.0) - 1.0).abs() < 0.01);
}

#[test]
fn a_movement_that_an_instrument_has_no_use_for_is_named() {
    for (instrument, setting) in [
        ("synth", "index"),
        ("fmsynth", "detune"),
        ("kick909", "drive"),
        ("kick", "resonance"),
    ] {
        let mut one = track("one", instrument, json!({}), json!([]));
        one["movement"] = held(setting, 0.5);
        let plan = serde_json::from_value(plan(0, vec![one])).expect("a plan");
        let skipped = prepare(&plan, SAMPLE_RATE, sounds())
            .expect("a bar")
            .skipped;
        assert_eq!(skipped.len(), 1, "{instrument} {setting}: {skipped:?}");
    }
}
