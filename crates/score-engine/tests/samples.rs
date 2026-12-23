//! Sound files, played by a whole engine.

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

use common::{SAMPLE_RATE, at, bar, frames, level, plan, sounds, track};
use score_engine::{Engine, Sounds, prepare, sound_paths};
use serde_json::{Value, json};

const MASTER: f32 = 0.72;

fn play(params: Value, notes: Value, seconds: f32) -> Vec<[f32; 2]> {
    let engine = Engine::new(
        bar(&plan(0, vec![track("tone", "sample", params, notes)])),
        SAMPLE_RATE,
    );
    frames(engine, at(seconds)).0
}

fn side(frames: &[[f32; 2]], side: usize) -> Vec<f32> {
    frames.iter().map(|frame| frame[side]).collect()
}

#[test]
fn a_file_plays_unchanged_at_the_overall_level_and_keeps_its_sides() {
    let heard = play(json!({ "path": "tone.wav" }), json!([{ "beat": 0 }]), 0.4);
    for (n, [left, right]) in heard.iter().enumerate() {
        let tone =
            |hz: f32| (n as f32 * hz * std::f32::consts::TAU / 48_000.0).sin() * 0.5 * MASTER;
        assert!(
            (left - tone(200.0)).abs() < 1e-3 && (right - tone(300.0)).abs() < 1e-3,
            "{n}"
        );
    }
}

#[test]
fn a_file_ends_by_itself_and_a_rate_of_2_is_an_octave_up() {
    let fast = play(
        json!({ "path": "tone.wav", "rate": 2 }),
        json!([{ "beat": 0 }]),
        0.5,
    );
    let left = side(&fast, 0);
    assert!(level(&left[..at(0.2)], 400.0) > 0.3);
    assert!(level(&left[..at(0.2)], 200.0) < 0.01);
    assert!(left[at(0.251)..].iter().all(|x| *x == 0.0));
}

#[test]
fn a_new_hit_ends_the_one_before_it() {
    let twice = play(
        json!({ "path": "tone.wav" }),
        json!([{ "beat": 0 }, { "beat": 0.5 }]),
        0.5,
    );
    let once = play(json!({ "path": "tone.wav" }), json!([{ "beat": 0 }]), 0.5);
    let after = at(0.25) + at(0.004);
    assert_eq!(twice[..at(0.25)], once[..at(0.25)]);
    for (again, first) in twice[after..].iter().zip(&once[at(0.004)..at(0.2)]) {
        assert!((again[0] - first[0]).abs() < 1e-6);
    }
}

#[test]
fn a_loop_fills_the_time_until_the_next_hit_and_stops_with_its_track() {
    let looped = plan(
        0,
        vec![track(
            "tone",
            "sample",
            json!({ "path": "tone.wav", "loop": true }),
            json!([{ "beat": 0 }]),
        )],
    );
    let engine = Engine::new(bar(&looped), SAMPLE_RATE);
    let (first, engine) = frames(engine, at(2.0));
    let left = side(&first, 0);
    for start in [0.0, 0.5, 1.0, 1.5] {
        assert!(
            level(&left[at(start)..at(start + 0.5)], 200.0) > 0.35,
            "{start}"
        );
    }
    let (after, _) = frames(engine.next_bar(Some(bar(&plan(1, vec![])))).0, at(0.5));
    assert!(after[at(0.03)..].iter().all(|frame| *frame == [0.0; 2]));
}

#[test]
fn effects_keep_the_sides_apart() {
    let mut tone = track(
        "tone",
        "sample",
        json!({ "path": "tone.wav" }),
        json!([{ "beat": 0 }]),
    );
    tone["effects"] = json!([
        { "effect": "distortion", "params": { "amount": 0.2, "mix": 1 } },
        { "effect": "delay", "params": { "time": 0.01, "mix": 1, "feedback": 0 } }
    ]);
    let heard = frames(
        Engine::new(bar(&plan(0, vec![tone])), SAMPLE_RATE),
        at(0.41),
    )
    .0;
    let [left, right] = [0, 1].map(|n| side(&heard[at(0.01)..], n));
    assert!(level(&left, 200.0) > 0.3 && level(&left, 300.0) < 0.01);
    assert!(level(&right, 300.0) > 0.3 && level(&right, 200.0) < 0.01);
}

#[test]
fn says_which_file_cannot_be_played_and_plays_the_rest() {
    let hit = || json!([{ "beat": 0 }]);
    let text = plan(
        0,
        vec![
            track(
                "good",
                "sample",
                json!({ "path": "tone.wav", "rate": 1, "loop": false }),
                hit(),
            ),
            track("lost", "sample", json!({ "path": "lost.wav" }), hit()),
            track("bad", "sample", json!({ "path": "bad.wav" }), hit()),
            track("empty", "sample", json!({}), hit()),
        ],
    );
    let plan = score_plan::read_plan(&text.to_string()).expect("a valid plan");
    assert_eq!(
        sound_paths(&plan).collect::<Vec<_>>(),
        ["tone.wav", "lost.wav", "bad.wav"]
    );

    let bad = Sounds::from([("bad.wav".to_string(), Err("it is damaged".to_string()))]);
    let sounds = sounds().clone().into_iter().chain(bad).collect();
    let prepared = prepare(&plan, SAMPLE_RATE, &sounds).expect("a playable plan");
    let skipped: Vec<_> = prepared.skipped.iter().map(ToString::to_string).collect();
    assert_eq!(
        skipped,
        [
            "lost: cannot play 'lost.wav': it has not been loaded",
            "bad: cannot play 'bad.wav': it is damaged",
            "empty: cannot play '': no path to a sound file",
        ]
    );
    let (heard, _) = frames(Engine::new(prepared.bar, SAMPLE_RATE), at(0.1));
    assert!(level(&side(&heard, 0), 200.0) > 0.3);
}
