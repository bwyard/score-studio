//! How every instrument sounds, note by note, so that no formula changes without anybody noticing.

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

use common::{SAMPLE_RATE, at, bar, frames, plan, track};
use prime_signal::{SvfState, svf_step};
use score_engine::Engine;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::{env, fs, path::PathBuf};

const DRUMS: [&str; 20] = [
    "kick",
    "kick808",
    "kickHardstyle",
    "kickHardcore",
    "kick909",
    "snare",
    "snare909",
    "clap909",
    "cowbell808",
    "hihat808",
    "hihatopen808",
    "hihat909",
    "hihatopen909",
    "crash",
    "ride",
    "shaker",
    "tambourine",
    "tom",
    "conga",
    "rimshot",
];
const PITCHED: [&str; 34] = [
    "synth",
    "arp",
    "subsynth",
    "supersaw",
    "pad",
    "wobble",
    "stab",
    "wavetable",
    "bass-303",
    "sax",
    "theremin",
    "trumpet",
    "trombone",
    "french-horn",
    "flugelhorn",
    "fmsynth",
    "rhodes",
    "wurlitzer",
    "dx7-lead",
    "fm6",
    "reese",
    "bass808",
    "donk",
    "noise",
    "hoover",
    "synclead",
    "piano",
    "pluck",
    "karplus",
    "guitar",
    "acoustic-guitar",
    "bass-guitar",
    "clavinet",
    "hammond",
];
/// All but the one it has without a name.
const FM6_SOUNDS: [&str; 5] = ["bell", "bass", "organ", "brass", "pluck"];
const BANDS: [f32; 10] = [
    40.0, 80.0, 160.0, 320.0, 640.0, 1_280.0, 2_560.0, 5_120.0, 10_240.0, 16_000.0,
];
/// Its front, its body, what is held, and how it ends.
const PARTS: [(f32, f32); 5] = [
    (0.0, 0.02),
    (0.02, 0.1),
    (0.1, 0.35),
    (0.35, 0.6),
    (0.6, 1.4),
];
/// Nobody hears what is quieter than this.
const QUIET: f64 = -70.0;
/// Decibels a band may move. Less than anybody hears, and more than computers differ.
const SAME: f64 = 0.25;

fn decibels(signal: impl Iterator<Item = f32>) -> f64 {
    let (sum, count) = signal.fold((0.0, 0.0), |(sum, count), x| {
        (sum + f64::from(x).powi(2), count + 1.0)
    });
    (10.0 * (sum / count).max(1e-12).log10()).max(QUIET)
}

/// The level of each band, and last of what is different between left and right.
fn measure(sound: &[[f32; 2]], (from, to): (f32, f32)) -> Vec<f64> {
    let part = at(from)..at(to);
    let bands = BANDS.map(|hz| {
        let passed = sound.iter().scan(SvfState::REST, |state, [a, b]| {
            let (out, next) = svf_step(*state, f32::midpoint(*a, *b), hz, 2.0, SAMPLE_RATE as f32);
            *state = next;
            Some(out.band / 2.0)
        });
        decibels(passed.skip(part.start).take(part.len()))
    });
    let sides = decibels(sound[part.clone()].iter().map(|[a, b]| (a - b) / 2.0));
    bands.into_iter().chain([sides]).collect()
}

fn play(instrument: &str, params: Value, note: Value) -> Vec<[f32; 2]> {
    let engine = Engine::new(
        bar(&plan(
            0,
            vec![track("a", instrument, params, json!([note]))],
        )),
        SAMPLE_RATE,
    );
    frames(engine, at(1.4)).0
}

/// Settings that a song may change, where they do more than set a level.
fn with_settings() -> impl Iterator<Item = (String, Vec<[f32; 2]>)> {
    let short = json!({ "envelope": { "decay": 0.2 } });
    let sharp = json!({ "filter": { "frequency": 900, "Q": 9 } });
    let own = json!({
        "wave": "triangle", "frequency": 330, "unison": 2, "detune": 30,
        "filter": { "frequency": 500, "envDepth": 3_000, "adsr": { "attack": 0.1, "decay": 0.1, "sustain": 0.2, "release": 0.1 } }
    });
    let note = |hz: u32| json!({ "beat": 0, "frequency": hz });
    [
        ("rhodes", "short decay", short.clone(), note(220)),
        ("wurlitzer", "short decay", short, note(220)),
        ("rhodes", "very high", json!({}), note(3_500)),
        ("stab", "resonance", sharp.clone(), note(220)),
        ("subsynth", "resonance", sharp, note(220)),
        (
            "subsynth",
            "its own wave, pitch and filter",
            own,
            json!({ "beat": 0 }),
        ),
    ]
    .into_iter()
    .map(|(name, what, params, note)| (format!("{name}, {what}"), play(name, params, note)))
    .chain(FM6_SOUNDS.map(|sound| {
        // Softer than usual, so that how much a sound listens to that counts too.
        let note = json!({ "beat": 0, "frequency": 220, "velocity": 0.5 });
        (
            format!("fm6, {sound}"),
            play("fm6", json!({ "sound": sound }), note),
        )
    }))
}

fn prints() -> BTreeMap<String, Vec<f64>> {
    let drums = DRUMS.map(|name| (name.to_owned(), play(name, json!({}), json!({ "beat": 0 }))));
    let pitched = PITCHED.into_iter().flat_map(|name| {
        // One as long as the song says, and one as long as the instrument says.
        [
            (110, json!({ "beat": 0, "frequency": 110, "seconds": 0.35 })),
            (440, json!({ "beat": 0, "frequency": 440 })),
        ]
        .map(|(hz, note)| (format!("{name} at {hz} Hz"), play(name, json!({}), note)))
    });
    drums
        .into_iter()
        .chain(pitched)
        .chain(with_settings())
        .flat_map(|(name, sound)| {
            PARTS.map(|part| {
                (
                    format!("{name}, {} to {} s", part.0, part.1),
                    measure(&sound, part),
                )
            })
        })
        .collect()
}

/// One line for each part of a note, so that a change is easy to read.
fn written(prints: &BTreeMap<String, Vec<f64>>) -> String {
    let lines: Vec<String> = prints
        .iter()
        .map(|(name, levels)| {
            let levels: Vec<String> = levels.iter().map(|level| format!("{level:.1}")).collect();
            format!("  \"{name}\": [{}]", levels.join(", "))
        })
        .collect();
    format!("{{\n{}\n}}\n", lines.join(",\n"))
}

/// After an intended change to a sound, run with `SCORE_UPDATE=1` and read the difference.
#[test]
fn every_instrument_sounds_as_it_did() {
    let file = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/timbres.json");
    let now = prints();
    if env::var("SCORE_UPDATE").is_ok() {
        fs::write(&file, written(&now)).expect("a writable file");
    }
    let before: BTreeMap<String, Vec<f64>> =
        serde_json::from_str(&fs::read_to_string(&file).expect("a stored file")).expect("levels");
    assert!(
        before.keys().eq(now.keys()),
        "instruments were added or removed"
    );
    let changed: Vec<String> = now
        .iter()
        .filter(|(name, levels)| {
            levels
                .iter()
                .zip(&before[*name])
                .any(|(now, was)| (now - was).abs() > SAME)
        })
        .map(|(name, levels)| format!("{name}: {levels:.1?}, was {:?}", before[name]))
        .collect();
    assert!(changed.is_empty(), "{}", changed.join("\n"));
}
