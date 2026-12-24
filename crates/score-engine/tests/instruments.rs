//! What every instrument with a pitch has to do, whatever it sounds like.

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

use common::{at, level, peak, sound, track};
use serde_json::{Value, json};

const PITCHED: &[&str] = &[
    "synth",
    "arp",
    "subsynth",
    "supersaw",
    "pad",
    "wobble",
    "stab",
    "wavetable",
    "trumpet",
    "trombone",
    "french-horn",
    "flugelhorn",
    "fmsynth",
    "rhodes",
    "wurlitzer",
    "dx7-lead",
    "pluck",
    "karplus",
    "guitar",
    "acoustic-guitar",
    "bass-guitar",
    "clavinet",
    "hammond",
];

/// Without its own volume, so that it is as loud as a song makes it.
fn play(instrument: &str, notes: Value, seconds: f32) -> Vec<f32> {
    let mut track = track("a", instrument, json!({}), notes);
    track.as_object_mut().expect("a track").remove("gain");
    sound(track, seconds)
}

fn loudness(signal: &[f32]) -> f32 {
    let loud = |part: &[f32]| (part.iter().map(|x| x * x).sum::<f32>() / part.len() as f32).sqrt();
    signal.chunks(at(0.2)).map(loud).fold(0.0, f32::max)
}

#[test]
fn they_play_in_tune() {
    for instrument in PITCHED {
        for hz in [440.0, 880.0] {
            let heard = play(
                instrument,
                json!([{ "beat": 0, "frequency": hz, "seconds": 0.8 }]),
                1.0,
            );
            let heard = &heard[at(0.02)..at(0.8)];
            let near = |place: f32| {
                [0.99, 1.0, 1.01]
                    .map(|by| level(heard, place * by))
                    .iter()
                    .sum::<f64>()
            };
            let beside = [0.89, 0.94, 1.06, 1.12]
                .map(|by| near(hz * by))
                .iter()
                .copied()
                .fold(0.0, f64::max);
            assert!(
                near(hz) > 4.0 * beside,
                "{instrument} at {hz} Hz: {} and {beside} beside it",
                near(hz)
            );
        }
    }
}

#[test]
fn they_are_about_as_loud_as_each_other_and_a_chord_does_not_reach_the_limit() {
    let note = |hz: f32| json!({ "beat": 0, "frequency": hz, "seconds": 0.9 });
    for instrument in PITCHED {
        // A bass has to hold its own under everything.
        let (like, hz) = match *instrument {
            "wobble" | "bass-guitar" => ("bass-303", 110.0),
            _ => ("synth", 440.0),
        };
        let of = |name: &str| loudness(&play(name, json!([note(hz)]), 1.0));
        let one = of(instrument) / of(like);
        assert!(
            (0.45..2.2).contains(&one),
            "{instrument}: {one} times a {like}"
        );
        if like == "bass-303" {
            continue;
        }
        let chord = json!([note(220.0), note(261.6), note(329.6)]);
        let most = peak(&play(instrument, chord, 1.0));
        assert!(most < 0.9, "{instrument}: a chord reaches {most}");
    }
}

#[test]
fn they_end() {
    for instrument in PITCHED {
        // An organ has no envelope of its own.
        let params = match *instrument {
            "hammond" => json!({}),
            _ => json!({ "envelope": { "decay": 0.3, "release": 0.1 } }),
        };
        let notes = json!([{ "beat": 0, "frequency": 440, "seconds": 0.2 }]);
        let heard = sound(track("a", instrument, params, notes), 2.0);
        assert!(peak(&heard[..at(0.2)]) > 0.0, "{instrument}");
        assert!(peak(&heard[at(1.5)..]) == 0.0, "{instrument}");
    }
}

#[test]
fn high_notes_bring_no_false_low_ones() {
    // Bending pitch, an octave below and a sub are meant to be there.
    let own_lows = ["fmsynth", "hammond", "wobble"];
    for instrument in PITCHED.iter().filter(|name| !own_lows.contains(name)) {
        let notes = json!([{ "beat": 0, "frequency": 3_520, "seconds": 0.8 }]);
        let heard = play(instrument, notes, 0.8);
        let heard = &heard[at(0.05)..];
        let tone = (3_440..=3_600)
            .step_by(4)
            .map(|hz| level(heard, hz as f32))
            .fold(0.0, f64::max);
        let false_one = (100..3_000)
            .step_by(3)
            .map(|hz| level(heard, hz as f32))
            .fold(0.0, f64::max);
        assert!(
            false_one < 0.02 * tone,
            "{instrument}: {}",
            false_one / tone
        );
    }
}
