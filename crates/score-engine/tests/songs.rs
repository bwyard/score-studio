//! The example songs, measured by what comes out of the speakers.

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

use common::{SAMPLE_RATE, level, sounds};
use prime_signal::{SvfState, svf_step};
use score_engine::{Engine, prepare};
use score_plan::BarPlan;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::{env, fs, path::PathBuf};

const BANDS: [f32; 9] = [
    50.0, 100.0, 200.0, 400.0, 800.0, 1_600.0, 3_200.0, 6_400.0, 12_800.0,
];

fn fixtures() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

/// The stored bars are the start of a song, where some tracks still wait for their section.
fn unmuted(mut bar: Value) -> Value {
    for track in bar["tracks"].as_array_mut().expect("tracks") {
        track["muted"] = json!(false);
    }
    bar
}

/// Every example song with all its tracks, bar by bar.
fn songs() -> BTreeMap<String, Vec<Value>> {
    fs::read_dir(fixtures().join("../examples"))
        .expect("examples")
        .map(|entry| entry.expect("a readable entry").path())
        .filter(|path| path.extension().is_some_and(|kind| kind == "js"))
        .map(|path| {
            let name: String = path.file_stem().expect("a name").to_string_lossy().into();
            let plans = fixtures().join(format!("plans/{name}.json"));
            let text = fs::read_to_string(plans).expect("readable plans");
            let bars: Vec<Value> = serde_json::from_str(&text).expect("a list of plans");
            (name, bars.into_iter().map(unmuted).collect())
        })
        .collect()
}

fn read(plan: &Value) -> BarPlan {
    score_plan::read_plan(&plan.to_string()).expect("a valid plan")
}

fn render(bars: &[Value]) -> Vec<[f32; 2]> {
    let ready = |plan| {
        prepare(&read(plan), SAMPLE_RATE, sounds())
            .expect("a playable plan")
            .bar
    };
    let mut engine: Option<Engine> = None;
    let mut heard = Vec::new();
    for plan in bars {
        let mut playing = match engine.take() {
            None => Engine::new(ready(plan), SAMPLE_RATE),
            Some(engine) => engine.next_bar(Some(ready(plan))).0,
        };
        while !playing.at_bar_line() {
            let (frame, next) = playing.step();
            heard.push(frame);
            playing = next;
        }
        engine = Some(playing);
    }
    heard
}

fn left(frames: &[[f32; 2]]) -> Vec<f32> {
    frames.iter().map(|frame| frame[0]).collect()
}

/// Whether a pitch is stronger than the notes around it that are far enough away to tell apart.
fn plays(signal: &[f32], hz: f32) -> bool {
    let resolution = 1.5 * SAMPLE_RATE as f32 / signal.len() as f32;
    let at_pitch = level(signal, hz);
    (1_u8..=11)
        .flat_map(|step| [f32::from(step), -f32::from(step)])
        .map(|semitones| hz * (semitones / 12.0).exp2())
        .filter(|other| (other - hz).abs() > resolution)
        .all(|other| level(signal, other) < at_pitch)
}

/// Each different note of a song, alone in its own bar.
fn notes_alone(bars: &[Value]) -> BTreeSet<String> {
    bars.iter()
        .flat_map(|bar| {
            bar["tracks"]
                .as_array()
                .expect("tracks")
                .iter()
                .flat_map(|track| {
                    track["notes"]
                        .as_array()
                        .expect("notes")
                        .iter()
                        .map(|note| {
                            let mut alone = track.clone();
                            alone["notes"] = json!([note]);
                            alone["effects"] = json!([]);
                            alone["muted"] = json!(false);
                            alone["gain"] = json!(1);
                            alone["pan"] = json!(0);
                            alone.as_object_mut().expect("a track").remove("fade");
                            let mut plan = bar.clone();
                            plan["bar"] = json!(0);
                            plan["tracks"] = json!([alone]);
                            plan.to_string()
                        })
                })
        })
        .collect()
}

#[test]
fn every_note_of_every_song_is_heard_at_its_time_and_pitch() {
    let mut pitches = 0;
    for (name, bars) in songs() {
        for text in notes_alone(&bars) {
            let plan: Value = serde_json::from_str(&text).expect("a plan");
            let note = &plan["tracks"][0]["notes"][0];
            let heard = left(&render(std::slice::from_ref(&plan)));
            let beat = 60.0 / plan["bpm"].as_f64().expect("a tempo") * f64::from(SAMPLE_RATE);
            let due = (note["beat"].as_f64().expect("a beat") * beat).ceil() as usize;
            let what = || format!("{name}: {}", plan["tracks"][0]);

            assert!(
                heard[..due.min(heard.len())].iter().all(|x| *x == 0.0),
                "early in {}",
                what()
            );
            let soon = &heard[due..heard.len().min(due + 480)];
            if soon.len() == 480 {
                assert!(
                    common::peak(soon) > 0.01,
                    "nothing within 10 ms in {}",
                    what()
                );
            }

            let Some(hz) = note["frequency"].as_f64() else {
                continue;
            };
            let length = note["seconds"].as_f64().unwrap_or(0.1).max(0.05);
            let end = heard
                .len()
                .min(due + (length * f64::from(SAMPLE_RATE)) as usize);
            if end > due + 2_400 {
                assert!(
                    plays(&heard[due + 240..end], hz as f32),
                    "wrong pitch in {}",
                    what()
                );
                pitches += 1;
            }
        }
    }
    assert!(pitches > 50, "only {pitches} pitches were measured");
}

fn decibels(power: f64) -> f64 {
    10.0 * power.max(1e-12).log10()
}

/// Level of each band in decibels, and of the loudest sample.
fn measure(frames: &[[f32; 2]]) -> BTreeMap<String, f64> {
    let mono: Vec<f32> = frames.iter().map(|[a, b]| f32::midpoint(*a, *b)).collect();
    let bands = BANDS.map(|hz| {
        let (sum, _) = mono.iter().fold((0.0, SvfState::REST), |(sum, state), x| {
            let (out, state) = svf_step(state, *x, hz, 1.4, SAMPLE_RATE as f32);
            (sum + f64::from(out.band / 1.4).powi(2), state)
        });
        (format!("{hz} Hz"), decibels(sum / mono.len() as f64))
    });
    let peak = frames
        .iter()
        .flatten()
        .fold(0.0_f32, |most, x| most.max(x.abs()));
    bands
        .into_iter()
        .chain([("peak".to_string(), decibels(f64::from(peak).powi(2)))])
        .map(|(name, value)| (name, (value * 10.0).round() / 10.0))
        .collect()
}

/// After an intended change to the sound, run with `SCORE_UPDATE=1` and read the difference.
#[test]
fn every_song_keeps_its_balance() {
    let path = fixtures().join("balance.json");
    let measured: BTreeMap<String, _> = songs()
        .into_iter()
        .map(|(name, bars)| (name, measure(&render(&bars))))
        .collect();
    if env::var("SCORE_UPDATE").is_ok() {
        let text = serde_json::to_string_pretty(&measured).expect("numbers");
        fs::write(&path, text + "\n").expect("a writable file");
    }
    let text = fs::read_to_string(&path).expect("fixtures/balance.json");
    let stored: BTreeMap<String, BTreeMap<String, f64>> =
        serde_json::from_str(&text).expect("numbers");
    assert!(
        stored.keys().eq(measured.keys()),
        "songs were added or removed"
    );
    for (song, bands) in &stored {
        for (band, level) in bands {
            let now = measured[song][band];
            assert!(
                (now - level).abs() <= 0.5,
                "{song}, {band}: {now} dB, was {level}"
            );
        }
    }
}

#[test]
fn no_song_is_silent_clipped_or_off_centre() {
    for (name, bars) in songs() {
        let heard = render(&bars);
        let peak = heard
            .iter()
            .flatten()
            .fold(0.0_f32, |most, x| most.max(x.abs()));
        assert!((0.1..1.0).contains(&peak), "{name} peaks at {peak}");
        for side in 0..2 {
            let sum: f64 = heard.iter().map(|frame| f64::from(frame[side])).sum();
            let offset = sum / heard.len() as f64;
            assert!(offset.abs() < 0.005, "{name} is off centre by {offset}");
        }
        let bent = heard.iter().flatten().filter(|x| x.abs() > 0.8).count();
        let share = bent as f64 / (heard.len() * 2) as f64;
        assert!(
            share < 0.01,
            "{name}: the limiter bends {share} of the sound"
        );
    }
}
