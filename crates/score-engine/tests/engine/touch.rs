//! What is different about one note of a track.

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
    clippy::needless_pass_by_value,
    clippy::unnecessary_box_returns,
    reason = "small known numbers, and helpers that read like a plan"
)]

use crate::common::{self, SAMPLE_RATE, at, level, peak, plan, sound, track};
use score_engine::Engine;
use serde_json::{Value, json};
use std::f32::consts::FRAC_1_SQRT_2;

const HELD: f64 = 0.4;

fn square(notes: Value) -> Value {
    let envelope = json!({ "attack": 0, "sustain": 1, "release": 0.01 });
    let params = json!({ "wave": "square", "envelope": envelope });
    let mut tone = track("tone", "synth", params, notes);
    // Below the limiter, also when all of it is on one side.
    tone["gain"] = json!(0.4);
    tone
}

fn saw(params: Value, notes: Value) -> Value {
    let mut all =
        json!({ "wave": "sawtooth", "envelope": { "attack": 0, "sustain": 1, "release": 0.01 } });
    all.as_object_mut()
        .unwrap()
        .extend(params.as_object().unwrap().clone());
    track("tone", "synth", all, notes)
}

/// Both channels of one bar.
fn stereo(track: Value) -> Vec<[f32; 2]> {
    let engine = Engine::new(common::bar(&plan(0, vec![track])), SAMPLE_RATE);
    common::frames(engine, 96_000).0
}

/// Two notes a beat apart, the second with something of its own.
fn pair(second: Value) -> Value {
    let mut notes = json!([
        { "beat": 0, "frequency": 110, "seconds": HELD },
        { "beat": 1, "frequency": 110, "seconds": HELD }
    ]);
    notes[1]
        .as_object_mut()
        .unwrap()
        .extend(second.as_object().unwrap().clone());
    notes
}

/// How much of a high part there is against the note itself, in one stretch of a bar.
fn brightness(signal: &[f32], from: f32) -> f64 {
    let part = &signal[at(from)..at(from + 0.2)];
    level(part, 2_200.0) / level(part, 110.0)
}

#[test]
fn a_note_has_its_own_level() {
    let plain = sound(square(pair(json!({}))), 1.0);
    let soft = sound(square(pair(json!({ "level": 0.25 }))), 1.0);
    assert_eq!(plain[..at(0.5)], soft[..at(0.5)]);
    for (soft, plain) in soft[at(0.5)..].iter().zip(&plain[at(0.5)..]) {
        assert!((soft - plain * 0.25).abs() < 1e-6, "{soft} against {plain}");
    }
}

#[test]
fn a_drum_hit_has_its_own_level() {
    let hits = |second: Value| {
        let mut hits = json!([{ "beat": 0 }, { "beat": 2 }]);
        hits[1] = second;
        sound(track("kick", "kick", json!({}), hits), 2.0)
    };
    let plain = hits(json!({ "beat": 2 }));
    let ghost = hits(json!({ "beat": 2, "level": 0.5 }));
    let ratio = peak(&ghost[at(1.0)..]) / peak(&plain[at(1.0)..]);
    assert!((ratio - 0.5).abs() < 1e-3, "{ratio}");
}

#[test]
fn a_note_without_level_is_silent_at_0() {
    let silent = sound(square(pair(json!({ "level": 0 }))), 1.0);
    assert_eq!(peak(&silent[at(0.5)..]), 0.0);
}

#[test]
fn a_note_has_its_own_place() {
    let plain = stereo(square(pair(json!({}))));
    let half = stereo(square(pair(json!({ "pan": -1 }))));
    let loud = |frames: &[[f32; 2]], side: usize| {
        peak(
            &frames[at(0.55)..at(0.85)]
                .iter()
                .map(|frame| frame[side])
                .collect::<Vec<_>>(),
        )
    };
    assert_eq!(plain[..at(0.5)], half[..at(0.5)]);
    assert!(loud(&half, 1) < 1e-6);
    let gained = loud(&half, 0) * FRAC_1_SQRT_2 / loud(&plain, 0);
    assert!((gained - 1.0).abs() < 1e-3, "{gained}");
}

#[test]
fn notes_that_sound_together_keep_their_own_places() {
    let notes = json!([
        { "beat": 0, "frequency": 200, "seconds": 0.9, "pan": -1 },
        { "beat": 0.5, "frequency": 330, "seconds": 0.6, "pan": 1 }
    ]);
    let frames = stereo(square(notes));
    let side = |side: usize| -> Vec<f32> {
        frames[at(0.35)..at(0.75)]
            .iter()
            .map(|frame| frame[side])
            .collect()
    };
    assert!(level(&side(0), 200.0) > 100.0 * level(&side(0), 330.0));
    assert!(level(&side(1), 330.0) > 100.0 * level(&side(1), 200.0));
}

#[test]
fn a_note_opens_the_filter_of_its_instrument() {
    let filter = json!({ "filter": { "frequency": 400 } });
    let open = sound(saw(filter.clone(), pair(json!({ "filter": 2 }))), 1.0);
    let wanted = sound(
        saw(json!({ "filter": { "frequency": 1_600 } }), pair(json!({}))),
        1.0,
    );
    let shut = sound(saw(filter, pair(json!({}))), 1.0);
    assert_eq!(open[..at(0.5)], shut[..at(0.5)]);
    let (open, wanted) = (brightness(&open, 0.6), brightness(&wanted, 0.6));
    assert!(
        (open / wanted - 1.0).abs() < 0.02,
        "{open} against {wanted}"
    );
}

#[test]
fn a_note_opens_a_filter_after_the_instrument() {
    let filtered = |hz: f64, octaves: f64| {
        let mut tone = saw(json!({}), pair(json!({ "filter": octaves })));
        tone["effects"] = json!([
            { "effect": "filter", "params": { "frequency": hz, "moves": true } }
        ]);
        sound(tone, 1.0)
    };
    let (open, wanted, shut) = (
        filtered(400.0, 2.0),
        filtered(1_600.0, 0.0),
        filtered(400.0, 0.0),
    );
    assert_eq!(open[..at(0.5)], shut[..at(0.5)]);
    let (open, wanted) = (brightness(&open, 0.6), brightness(&wanted, 0.6));
    assert!(
        (open / wanted - 1.0).abs() < 0.02,
        "{open} against {wanted}"
    );
}

#[test]
fn a_filter_closes_as_fast_as_it_opens() {
    let tone = |first: f64| {
        let notes = json!([
            { "beat": 0, "frequency": 110, "seconds": 0.55, "filter": first },
            { "beat": 1, "frequency": 110, "seconds": HELD }
        ]);
        let mut tone = saw(json!({}), notes);
        tone["effects"] = json!([
            { "effect": "filter", "params": { "frequency": 200, "moves": true } }
        ]);
        brightness(&sound(tone, 1.0), 0.57)
    };
    // The first note still rings when the second starts, so the filter moves.
    let (closing, shut) = (tone(5.0), tone(0.0));
    assert!(
        (closing / shut - 1.0).abs() < 0.02,
        "{closing} against {shut}"
    );
}

#[test]
fn a_slide_reaches_the_level_of_its_next_note_without_a_click() {
    let slid = |level: f64| {
        let notes = json!([
            { "beat": 0, "frequency": 200, "seconds": 0.5, "slide": true },
            { "beat": 0.5, "frequency": 200, "seconds": 0.5, "level": level }
        ]);
        sound(track("tone", "theremin", json!({}), notes), 0.45)
    };
    let (plain, soft) = (slid(1.0), slid(0.2));
    assert_eq!(plain[..at(0.25)], soft[..at(0.25)]);
    let levels: Vec<f32> = soft[at(0.25)..]
        .iter()
        .zip(&plain[at(0.25)..])
        .filter(|(_, plain)| plain.abs() > 0.02)
        .map(|(soft, plain)| soft / plain)
        .collect();
    assert!(levels[0] > 0.9, "starts at {}", levels[0]);
    assert!(levels.windows(2).all(|pair| pair[1] < pair[0] + 1e-4));
    assert!((levels[levels.len() - 1] - 0.2).abs() < 1e-3);
}
