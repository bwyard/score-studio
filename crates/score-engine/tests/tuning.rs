//! The pitch of drums and sound files, slides between notes, and the fades of a sound file.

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
    reason = "small known numbers, exact comparisons on purpose, and helpers that read like a plan"
)]

mod common;

use common::{at, bar, frames, plan, track};
use score_engine::Engine;
use serde_json::{Value, json};

const RATE: f32 = common::SAMPLE_RATE as f32;

/// The left side of one bar of a single track.
fn play(instrument: &str, params: Value, notes: Value) -> Vec<f32> {
    let engine = Engine::new(
        bar(&plan(0, vec![track("a", instrument, params, notes)])),
        common::SAMPLE_RATE,
    );
    let (heard, _) = frames(engine, at(1.9));
    heard.iter().map(|[left, _]| *left).collect()
}

fn part(heard: &[f32], from: f32, to: f32) -> &[f32] {
    &heard[at(from)..at(to)]
}

/// The pitch between two moments, from the times it goes up through zero.
fn pitch(heard: &[f32], from: f32, to: f32) -> f32 {
    let part = part(heard, from, to);
    let ups: Vec<f32> = part
        .windows(2)
        .enumerate()
        .filter(|(_, pair)| pair[0] <= 0.0 && pair[1] > 0.0)
        .map(|(n, pair)| n as f32 - pair[0] / (pair[1] - pair[0]))
        .collect();
    let turns = (ups.len() - 1) as f32;
    turns * RATE / (ups[ups.len() - 1] - ups[0])
}

fn loudest(heard: &[f32]) -> f32 {
    heard.iter().fold(0.0, |most, x| x.abs().max(most))
}

fn close(found: f32, wanted: f32) -> bool {
    (found / wanted - 1.0).abs() < 0.02
}

const KICKS: [(&str, f32); 3] = [("kick", 50.0), ("kick808", 49.6), ("kick909", 56.0)];

#[test]
fn a_kick_is_tuned_by_semitones_or_to_a_note() {
    for (name, own) in KICKS {
        let settings = json!({ "decay": 1.5 });
        let low = play(name, settings.clone(), json!([{ "beat": 0 }]));
        let high = play(name, settings.clone(), json!([{ "beat": 0, "pitch": 12 }]));
        let named = play(name, settings, json!([{ "beat": 0, "frequency": 82.4 }]));
        let found = [low, high, named].map(|heard| pitch(&heard, 0.4, 0.9));
        for (found, wanted) in found.into_iter().zip([own, 2.0 * own, 82.4]) {
            assert!(close(found, wanted), "{name}: {found} and not {wanted}");
        }
    }
}

#[test]
fn a_drum_keeps_its_length_at_any_pitch() {
    for name in [
        "kick",
        "kick808",
        "kick909",
        "kickHardstyle",
        "snare",
        "snare909",
        "clap909",
        "cowbell808",
        "hihat",
        "hihat808",
        "hihatopen808",
    ] {
        let end = |pitch: i32| {
            let heard = play(name, json!({}), json!([{ "beat": 0, "pitch": pitch }]));
            let most = loudest(&heard);
            assert!(most > 0.01, "{name} is silent at {pitch}");
            heard.iter().rposition(|x| x.abs() > most / 100.0).unwrap() as f32 / RATE
        };
        let usual = end(0);
        for pitch in [-12, 7, 12] {
            let found = end(pitch);
            assert!(
                (found - usual).abs() < 0.05 + usual * 0.15,
                "{name} at {pitch} lasts {found} s and not {usual} s"
            );
        }
    }
}

#[test]
fn every_drum_sounds_higher_when_it_is_tuned_up() {
    // How often it goes through zero, which also tells the pitch of noise.
    let crossings = |heard: &[f32]| {
        let most = loudest(heard);
        let loud: Vec<f32> = heard
            .iter()
            .copied()
            .filter(|x| x.abs() > most / 50.0)
            .collect();
        loud.windows(2)
            .filter(|pair| pair[0] * pair[1] < 0.0)
            .count() as f32
            / loud.len() as f32
    };
    for name in [
        "snare",
        "snare909",
        "clap909",
        "cowbell808",
        "hihat",
        "hihat808",
        "hihatopen808",
        "kickHardstyle",
        "kickHardcore",
    ] {
        let [low, usual, high] = [-12, 0, 12].map(|pitch| {
            crossings(&play(
                name,
                json!({ "toneNoiseRatio": 0.9, "tone": 1_000 })
                    .as_object()
                    .filter(|_| name == "snare909")
                    .map_or(json!({}), |params| json!(params)),
                json!([{ "beat": 0, "pitch": pitch }]),
            ))
        });
        assert!(low < usual && usual < high, "{name}: {low} {usual} {high}");
    }
}

#[test]
fn a_sound_file_plays_faster_when_it_is_higher() {
    let tone = |params: Value, note: Value| play("sample", params, json!([note]));
    let file = json!({ "path": "tone.wav" });
    let usual = tone(file.clone(), json!({ "beat": 0 }));
    let up = tone(file.clone(), json!({ "beat": 0, "pitch": 12 }));
    let down = tone(file.clone(), json!({ "beat": 0, "pitch": -12 }));
    // A C4 is the file as it is.
    let named = tone(file, json!({ "beat": 0, "frequency": 392.0 }));
    assert!(close(pitch(&usual, 0.0, 0.2), 200.0));
    assert!(close(pitch(&up, 0.0, 0.2), 400.0));
    assert!(close(pitch(&down, 0.0, 0.2), 100.0));
    assert!(close(pitch(&named, 0.0, 0.2), 200.0 * 392.0 / 261.63));
    let end = |heard: &[f32]| heard.iter().rposition(|x| x.abs() > 1e-4).unwrap() as f32 / RATE;
    assert!((end(&usual) - 0.5).abs() < 0.01 && (end(&up) - 0.25).abs() < 0.01);
    assert!((end(&down) - 1.0).abs() < 0.01);
}

const TWO: [f32; 2] = [220.0, 440.0];

fn two_notes(low: f32, high: f32) -> Value {
    json!([
        { "beat": 0, "frequency": low, "seconds": 0.9 },
        { "beat": 2, "frequency": high, "seconds": 0.9 }
    ])
}

#[test]
fn a_glide_slides_from_the_note_before_by_equal_intervals() {
    let sine = json!({ "wave": "sine", "envelope": { "release": 0.01 } });
    let mut sliding = sine.clone();
    sliding["glide"] = json!(0.4);
    let [low, high] = TWO;
    let heard = play("synth", sliding, two_notes(low, high));
    assert!(close(pitch(&heard, 0.0, 0.8), low), "nothing before it");
    // After half of the time it is halfway in octaves.
    let middle = pitch(&heard, 1.18, 1.22);
    assert!(close(middle, 311.1), "{middle} halfway");
    assert!(close(pitch(&heard, 1.45, 1.8), high));
    let plain = play("synth", sine, two_notes(low, high));
    assert!(close(pitch(&plain, 1.02, 1.1), high));
}

#[test]
fn a_bass_slides_only_where_the_song_says() {
    let [low, high] = TWO;
    let bass = |params: Value| play("bass-303", params, two_notes(low, high));
    assert_eq!(bass(json!({ "glide": 0.4 })), bass(json!({})));
}

#[test]
fn a_kick_slides_too() {
    let heard = play(
        "kick808",
        json!({ "glide": 0.4, "decay": 1.8, "startFreq": 49.6 }),
        json!([{ "beat": 0 }, { "beat": 2, "pitch": 12 }]),
    );
    // The first one still rings under the second, so it is measured once that is over.
    let end = pitch(&heard, 1.5, 1.85);
    assert!(close(end, 99.2), "{end} at the end");
}

#[test]
fn every_note_of_a_chord_slides_from_its_own() {
    let chords = |glide: f32| {
        play(
            "synth",
            json!({ "wave": "sine", "glide": glide, "envelope": { "release": 0.005 } }),
            json!([
                { "beat": 0, "frequency": 300, "seconds": 0.9 },
                { "beat": 0, "frequency": 500, "seconds": 0.9 },
                { "beat": 2, "frequency": 300, "seconds": 0.9 },
                { "beat": 2, "frequency": 500, "seconds": 0.9 }
            ]),
        )
    };
    // The same chord again has nowhere to slide to.
    assert_eq!(chords(0.3), chords(0.0));
}

#[test]
fn a_glide_goes_on_over_the_bar_line() {
    let next = |number: u64, hz: f32| {
        bar(&plan(
            number,
            vec![track(
                "a",
                "synth",
                json!({ "wave": "sine", "glide": 0.5, "envelope": { "release": 0.01 } }),
                json!([{ "beat": 0, "frequency": hz, "seconds": 1 }]),
            )],
        ))
    };
    let engine = Engine::new(next(0, 220.0), common::SAMPLE_RATE);
    let (_, engine) = frames(engine, at(1.99));
    let (engine, _) = engine.next_bar(Some(next(1, 440.0)));
    let (heard, _) = frames(engine, at(0.9));
    let heard: Vec<f32> = heard.iter().map(|[left, _]| *left).collect();
    let start = pitch(&heard, 0.03, 0.08);
    assert!(start < 260.0, "{start} just after the bar line");
    assert!(close(pitch(&heard, 0.6, 0.85), 440.0));
}

/// The loudness of the test tone around a moment.
fn level(heard: &[f32], moment: f32) -> f32 {
    loudest(part(heard, moment - 0.004, moment + 0.004)) / (0.5 * 0.72)
}

#[test]
fn a_sound_file_fades_as_the_song_asks() {
    let fading = |mut params: Value, note: Value| {
        params["path"] = json!("tone.wav");
        play("sample", params, json!([note]))
    };
    let whole = json!({ "beat": 0 });
    let near = |found: f32, wanted: f32| (found - wanted).abs() < 0.06;

    let attack = fading(json!({ "attack": 0.2 }), whole.clone());
    assert!(near(level(&attack, 0.1), 0.5) && near(level(&attack, 0.3), 1.0));

    let decay = fading(json!({ "decay": 0.2 }), whole.clone());
    assert!(level(&decay, 0.01) > 0.7 && level(&decay, 0.1) < 0.2);
    assert_eq!(loudest(part(&decay, 0.21, 0.45)), 0.0);

    let sustain = fading(json!({ "decay": 0.1, "sustain": 0.5 }), whole.clone());
    assert!(near(level(&sustain, 0.3), 0.5));
    let alone = fading(json!({ "sustain": 0.5 }), whole.clone());
    assert_eq!(alone, sustain, "a tenth of a second without a decay");

    let release = fading(json!({ "release": 0.2 }), whole);
    assert!(near(level(&release, 0.2), 1.0) && near(level(&release, 0.4), 0.5));

    let held = json!({ "beat": 0, "seconds": 0.1 });
    let short = fading(json!({ "release": 0.2 }), held.clone());
    assert!(near(level(&short, 0.2), 0.5));
    assert_eq!(loudest(part(&short, 0.31, 0.45)), 0.0);

    let looped = fading(json!({ "loop": true }), held);
    assert_eq!(
        loudest(part(&looped, 0.11, 0.45)),
        0.0,
        "a loop has a length too"
    );
}

#[test]
fn the_filter_of_a_sax_moves_and_sings() {
    let sax = |filter: Value| {
        play(
            "sax",
            filter,
            json!([{ "beat": 0, "frequency": 220, "seconds": 1 }]),
        )
    };
    let changes = |heard: &[f32]| {
        let part = part(heard, 0.3, 0.9);
        let slopes: f32 = part
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).powi(2))
            .sum();
        slopes / part.iter().map(|x| x * x).sum::<f32>()
    };
    let usual = sax(json!({}));
    assert_eq!(
        usual,
        sax(json!({ "filter": { "frequency": 1_200, "Q": 2 } })),
        "what it has by itself"
    );
    let [dark, bright] =
        [400, 4_000].map(|hz| changes(&sax(json!({ "filter": { "frequency": hz } }))));
    let usual = changes(&usual);
    assert!(dark < usual && usual < bright, "{dark} {usual} {bright}");
}
