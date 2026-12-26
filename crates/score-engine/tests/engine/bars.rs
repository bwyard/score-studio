//! Bars follow each other without gaps, and edits take over at a bar line.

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

use crate::common::{SAMPLE_RATE, at, bar, frames, peak, plan, play_bar, sound, track};
use score_engine::{Engine, MAX_TRACKS, PrepareError, Sounds, prepare};
use serde_json::{Value, json};

const BAR: usize = 96_000;

fn left(frames: &[[f32; 2]]) -> Vec<f32> {
    frames.iter().map(|frame| frame[0]).collect()
}

/// Play one bar, then another, and return the left channel of both.
fn change(before: &Value, after: &Value) -> Vec<f32> {
    let (first, engine) = frames(Engine::new(bar(before), SAMPLE_RATE), BAR);
    let (second, _) = frames(engine.next_bar(Some(bar(after))).0, BAR);
    left(&[first, second].concat())
}

fn kick(changes: Value) -> Value {
    let mut kick = track(
        "kick",
        "kick909",
        json!({ "decay": 1.0, "clickLevel": 0 }),
        json!([{ "beat": 3.5 }]),
    );
    let fields = changes.as_object().expect("fields to change").clone();
    kick.as_object_mut().expect("a track").extend(fields);
    kick
}

/// The kick starts 0.25 s before the bar line, so it is still loud when the bar changes.
fn jump_at_bar_line(signal: &[f32]) -> f32 {
    signal[BAR - 200..BAR + 400]
        .windows(2)
        .fold(0.0, |most, pair| most.max((pair[1] - pair[0]).abs()))
}

#[test]
fn a_sound_carries_over_the_bar_line_through_an_edit() {
    let silent_after = kick(json!({ "notes": [], "params": { "decay": 0.01 } }));
    let edited = change(
        &plan(0, vec![kick(json!({}))]),
        &plan(1, vec![silent_after]),
    );
    let kept = change(
        &plan(0, vec![kick(json!({}))]),
        &plan(1, vec![kick(json!({}))]),
    );
    assert!(edited[..BAR + at(1.0)] == kept[..BAR + at(1.0)]);
    assert!(peak(&edited[BAR..BAR + at(0.1)]) > 0.1);
}

#[test]
fn removing_or_muting_a_track_does_not_click() {
    let before = plan(0, vec![kick(json!({}))]);
    let steady = jump_at_bar_line(&change(&before, &plan(1, vec![kick(json!({}))])));
    let removed = change(&before, &plan(1, vec![]));
    let muted = change(&before, &plan(1, vec![kick(json!({ "muted": true }))]));
    assert!(jump_at_bar_line(&removed) < 1.5 * steady);
    assert!(jump_at_bar_line(&muted) < 1.5 * steady);
    assert!(
        peak(&removed[BAR..BAR + at(0.1)]) > 0.1,
        "a removed drum rings out"
    );
    assert_eq!(
        peak(&muted[BAR + at(0.01)..]),
        0.0,
        "a muted drum goes quiet"
    );
}

#[test]
fn an_unmuted_track_starts_at_full_level() {
    let muted = plan(
        0,
        vec![kick(json!({ "muted": true, "notes": [{ "beat": 0 }] }))],
    );
    let open = plan(1, vec![kick(json!({ "notes": [{ "beat": 0 }] }))]);
    let fresh = left(&frames(Engine::new(bar(&open), SAMPLE_RATE), BAR).0);
    assert!(change(&muted, &open)[BAR..] == fresh[..]);
}

#[test]
fn a_song_keeps_time_when_a_bar_is_not_a_whole_number_of_samples() {
    let mut odd = plan(
        0,
        vec![track("a", "kick909", json!({}), json!([{ "beat": 0 }]))],
    );
    odd["bpm"] = json!(133.7);
    let engine = Engine::new(bar(&odd), SAMPLE_RATE);
    let bars = 200;
    let expected = (f64::from(bars) * 4.0 * 60.0 / 133.7 * f64::from(SAMPLE_RATE)).ceil() as usize;
    let mut engine = engine;
    let mut samples = 0;
    for _ in 0..bars {
        let (heard, played) = play_bar(engine, || 4_800, Engine::render);
        samples += heard.len();
        engine = played;
    }
    assert_eq!(samples, expected);
}

#[test]
fn pan_and_fade_move_the_level() {
    let play = |changes| {
        frames(
            Engine::new(bar(&plan(0, vec![kick(changes)])), SAMPLE_RATE),
            BAR,
        )
        .0
    };
    let side = |frames: &[[f32; 2]], n: usize| {
        frames
            .iter()
            .fold(0.0_f32, |peak, frame| peak.max(frame[n].abs()))
    };
    let hard_right = play(json!({ "pan": 1 }));
    assert!(side(&hard_right, 0) < 1e-6 && side(&hard_right, 1) > 0.1);
    let centre = play(json!({}));
    assert!(centre.iter().all(|frame| frame[0] == frame[1]));
    let faded = play(json!({ "fade": { "from": 0, "to": 0 } }));
    assert_eq!(side(&faded, 0), 0.0);
}

#[test]
fn a_choke_group_cuts_off_the_other_tracks() {
    let hat = |id: &str, beat: f32, group: Value| {
        let mut hat = track(
            id,
            "hihat808",
            json!({ "decay": 1.0 }),
            json!([{ "beat": beat }]),
        );
        hat["chokeGroup"] = group;
        hat
    };
    let open_after = |group: &str| {
        let mut closed = hat("closed", 1.0, json!("hats"));
        closed["params"] = json!({ "decay": 0.02 });
        let signal = frames(
            Engine::new(
                bar(&plan(0, vec![hat("open", 0.0, json!(group)), closed])),
                SAMPLE_RATE,
            ),
            BAR,
        );
        peak(&left(&signal.0)[at(0.55)..at(0.7)])
    };
    assert!(open_after("other") > 0.001);
    assert_eq!(open_after("hats"), 0.0);
}

#[test]
fn tracks_of_a_choke_group_that_hit_together_sound_together() {
    let hat = |id: &str, decay: f32, level: f32, notes: Value| {
        let mut hat = track(id, "hihat808", json!({ "decay": decay }), notes);
        hat["chokeGroup"] = json!("hats");
        hat["gain"] = json!(level);
        hat
    };
    let play = |tracks: Vec<Value>| {
        let engine = Engine::new(bar(&plan(0, tracks)), SAMPLE_RATE);
        left(&frames(engine, BAR).0)
    };
    let open = || hat("open", 1.0, 1.0, json!([{ "beat": 0 }, { "beat": 1 }]));
    let closed = || hat("closed", 0.02, 0.0, json!([{ "beat": 1 }, { "beat": 2 }]));
    let alone = play(vec![open()]);
    for tracks in [vec![open(), closed()], vec![closed(), open()]] {
        let both = play(tracks);
        // The hit they share rings on, until the closed hat hits by itself.
        let ringing = at(0.6)..at(0.95);
        assert!(peak(&both[ringing.clone()]) > 0.5 * peak(&alone[ringing]));
        assert!(peak(&alone[at(1.02)..at(1.2)]) > 0.0);
        assert_eq!(peak(&both[at(1.02)..at(1.2)]), 0.0);
    }
}

#[test]
fn a_fast_roll_stays_clean() {
    let notes: Vec<Value> = (0..64)
        .map(|n| json!({ "beat": f64::from(n) / 32.0 }))
        .collect();
    let roll = sound(
        track("a", "hihat808", json!({ "decay": 0.5 }), json!(notes)),
        2.0,
    );
    assert!(roll.iter().all(|x| x.is_finite()));
    assert_eq!(peak(&roll[at(1.6)..]), 0.0);
}

#[test]
fn late_notes_still_play_in_their_own_bar() {
    let late = track("a", "kick909", json!({}), json!([{ "beat": 4.2 }]));
    let engine = Engine::new(bar(&plan(0, vec![late])), SAMPLE_RATE);
    let (first, engine) = frames(engine, BAR);
    let silent = bar(&plan(1, vec![]));
    let (second, _) = frames(engine.next_bar(Some(silent)).0, at(0.1));
    assert_eq!(peak(&left(&first)[..BAR - 10]), 0.0);
    assert!(peak(&left(&second)) > 0.1);
}

#[test]
fn reports_what_it_cannot_play_and_plays_the_rest() {
    let mut kick = kick(json!({}));
    kick["effects"] = json!([{ "effect": "shimmer", "params": {} }]);
    let horn = track("horn", "horn", json!({}), json!([]));
    let plan = score_plan::read_plan(&plan(0, vec![kick, horn]).to_string()).expect("a valid plan");
    let prepared = prepare(&plan, SAMPLE_RATE, &Sounds::new()).expect("a playable plan");
    let skipped: Vec<_> = prepared.skipped.iter().map(ToString::to_string).collect();
    assert_eq!(
        skipped,
        [
            "kick: the engine has no 'shimmer' effect yet",
            "horn: the engine has no 'horn' instrument yet"
        ]
    );
    let (heard, _) = frames(Engine::new(prepared.bar, SAMPLE_RATE), BAR);
    assert!(peak(&left(&heard)) > 0.1);
}

#[test]
fn refuses_plans_that_make_no_sense() {
    let refused = |change: fn(&mut Value)| {
        let mut plan = plan(0, vec![kick(json!({}))]);
        change(&mut plan);
        let plan = score_plan::read_plan(&plan.to_string()).expect("a valid shape");
        prepare(&plan, SAMPLE_RATE, &Sounds::new())
            .map(|_| ())
            .expect_err("refused")
    };
    assert!(matches!(
        refused(|plan| plan["bpm"] = json!(-5)),
        PrepareError::Tempo(_)
    ));
    assert!(matches!(
        refused(|plan| plan["bpm"] = json!(1e9)),
        PrepareError::Tempo(_)
    ));
    assert!(matches!(
        refused(|plan| plan["tracks"] = json!([kick(json!({})), kick(json!({}))])),
        PrepareError::DuplicateTrack(_)
    ));
    assert!(matches!(
        refused(|plan| {
            plan["tracks"] = (0..=MAX_TRACKS)
                .map(|n| kick(json!({ "id": n.to_string() })))
                .collect();
        }),
        PrepareError::TooManyTracks(129)
    ));
}

#[test]
fn accepts_every_plan_the_resolver_writes() {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/plans");
    let files: Vec<_> = std::fs::read_dir(folder)
        .expect("fixtures/plans exists")
        .collect();
    assert!(!files.is_empty());
    for file in files {
        let path = file.expect("readable entry").path();
        let text = std::fs::read_to_string(&path).expect("readable plan");
        let plans: Vec<Value> = serde_json::from_str(&text).expect("a list of plans");
        for plan in plans {
            let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
            let bar = prepare(&plan, SAMPLE_RATE, &Sounds::new())
                .expect("a playable plan")
                .bar;
            let (heard, _) = frames(Engine::new(bar, SAMPLE_RATE), at(0.5));
            assert!(
                heard
                    .iter()
                    .flatten()
                    .all(|x| x.is_finite() && x.abs() <= 1.0),
                "{}",
                path.display()
            );
        }
    }
}

/// The songs' side checks plans against the schema, so both must refuse the same ones.
#[test]
fn the_schema_has_the_limits_of_the_engine() {
    let schema: Value =
        serde_json::from_str(include_str!("../../../../schema/bar-plan.schema.json"))
            .expect("the schema is JSON");
    let limits = &schema["properties"];
    assert_eq!(
        limits["tracks"]["maxItems"],
        json!(score_engine::MAX_TRACKS)
    );

    let plays = |bpm: f64| {
        let mut plan = plan(0, vec![]);
        plan["bpm"] = json!(bpm);
        let plan = score_plan::read_plan(&plan.to_string()).expect("a plan");
        prepare(&plan, SAMPLE_RATE, &Sounds::new()).is_ok()
    };
    let bpm = |limit: &str| limits["bpm"][limit].as_f64().expect("a limit");
    let (slowest, fastest) = (bpm("minimum"), bpm("maximum"));
    assert_eq!(
        [slowest - 0.1, slowest, fastest, fastest + 0.1].map(plays),
        [false, true, true, false]
    );
}

#[test]
fn an_hour_later_every_hit_is_on_its_sample_and_sounds_the_same() {
    // A low sample rate, to get through an hour quickly.
    const RATE: u32 = 8_000;
    // A bar is 14918.4149… samples, so a rounding mistake would add up.
    const BPM: f64 = 128.7;
    let bar_length = f64::from(RATE) * 60.0 / BPM * 4.0;
    let bars = (3_600.0 * f64::from(RATE) / bar_length) as u64;

    let mut song = plan(0, vec![kick(json!({}))]);
    song["bpm"] = json!(BPM);
    // It has no noise, so every hit has to be exactly the same.
    song["tracks"][0]["instrument"] = json!("kick");
    song["tracks"][0]["params"] = json!({});
    song["tracks"][0]["notes"] = json!([{ "beat": 0 }]);
    let song = score_plan::read_plan(&song.to_string()).expect("a valid plan");
    let first = prepare(&song, RATE, &Sounds::new()).expect("a playable plan");

    let mut engine = Engine::new(first.bar, RATE);
    let mut first_hit: Vec<[f32; 2]> = Vec::new();
    let mut hit: Vec<[f32; 2]> = Vec::new();
    for number in 0..bars {
        // Worked out in whole numbers, so this side cannot round.
        let due = (number * 80_000 * 240).div_ceil(1_287);
        assert_eq!(engine.sample(), due, "bar {number}");
        let (mut heard, played) = play_bar(engine, || 4_800, Engine::render);
        hit.append(&mut heard);
        engine = played;
        if first_hit.is_empty() {
            first_hit.clone_from(&hit);
        }
        let length = hit.len().min(first_hit.len());
        assert!(length > 14_000);
        assert!(hit[..length] == first_hit[..length], "bar {number} differs");
        hit.clear();
    }
    assert!(bars > 1_900 && peak(&left(&first_hit)) > 0.1);
}
