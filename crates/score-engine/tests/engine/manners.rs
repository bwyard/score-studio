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

use crate::common::{self, SAMPLE_RATE, at, plan, sounds, track};
use score_engine::{Engine, Sounds, prepare, sound_paths};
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
fn a_note_without_a_length_lasts_as_long_as_its_own_settings_say() {
    let envelope =
        |decay: f64| json!({ "envelope": { "decay": decay, "sustain": 1, "release": 0.01 } });
    let peak = |own: Value| {
        let notes = json!([{ "beat": 0, "frequency": 220, "params": own }]);
        common::peak(&play("fmsynth", envelope(0.1), notes)[at(0.5)..at(0.6)])
    };
    assert!(peak(envelope(0.8)) > 0.05);
    assert!(peak(json!({})) < 1e-3);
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

#[test]
fn a_loop_that_only_one_note_has_stops_with_its_track() {
    let after = |usual: bool, own: bool| {
        let notes = json!([{ "beat": 0 }, { "beat": 2, "params": { "loop": own } }]);
        let params = json!({ "path": "tone.wav", "loop": usual });
        let looped = common::bar(&plan(0, vec![track("one", "sample", params, notes)]));
        let engine = Engine::new(looped, SAMPLE_RATE);
        let (_, engine) = common::play_bar(engine, || 512, Engine::render);
        let (engine, _) = engine.next_bar(Some(common::bar(&plan(1, vec![]))));
        let (heard, _) = common::frames(engine, at(2.0));
        heard
            .iter()
            .map(|[left, _]| left.abs())
            .skip(at(0.5))
            .fold(0.0, f32::max)
    };
    assert_eq!(
        [after(true, true), after(false, true), after(true, false)],
        [0.0; 3]
    );
}

#[test]
fn a_note_can_play_another_file() {
    let notes = json!([{ "beat": 0 }, { "beat": 2, "params": { "path": "low.wav" } }]);
    let plan = plan(
        0,
        vec![track("one", "sample", json!({ "path": "tone.wav" }), notes)],
    );
    let plan = serde_json::from_value(plan).expect("a plan");
    assert_eq!(
        sound_paths(&plan).collect::<Vec<_>>(),
        ["tone.wav", "low.wav"]
    );

    let skipped = prepare(&plan, SAMPLE_RATE, sounds())
        .expect("a bar")
        .skipped;
    let lines: Vec<String> = skipped.iter().map(ToString::to_string).collect();
    assert_eq!(
        lines,
        ["one: cannot play 'low.wav': it has not been loaded"]
    );

    let tone = |hz: f32| {
        (0_u16..24_000)
            .map(|n| (f32::from(n) * hz * std::f32::consts::TAU / 48_000.0).sin() * 0.5)
            .map(|x| [x, x])
            .collect()
    };
    let sounds = Sounds::from([
        (
            "tone.wav".to_string(),
            Ok(score_engine::Sound::new(tone(400.0))),
        ),
        (
            "low.wav".to_string(),
            Ok(score_engine::Sound::new(tone(100.0))),
        ),
    ]);
    let prepared = prepare(&plan, SAMPLE_RATE, &sounds).expect("a bar");
    assert_eq!(prepared.skipped, []);
    let (heard, _) = common::frames(Engine::new(prepared.bar, SAMPLE_RATE), at(1.4));
    let left: Vec<f32> = heard.iter().map(|[left, _]| *left).collect();
    assert!(common::level(&left[at(0.1)..at(0.3)], 400.0) > 0.2);
    assert!(common::level(&left[at(1.1)..at(1.3)], 100.0) > 0.2);
}
