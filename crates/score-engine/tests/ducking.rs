//! A track makes room for another one: its level depends only on the time since the other started a note.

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

mod common;

use common::{SAMPLE_RATE, at, bar, frames, peak, plan, track};
use score_engine::{Engine, MAX_TRACKS};
use serde_json::{Value, json};

const BAR: usize = 96_000;

/// A steady tone that follows the kick.
fn tone(duck: Value) -> Value {
    let params =
        json!({ "wave": "square", "envelope": { "attack": 0, "sustain": 1, "release": 0.01 } });
    let mut tone = track(
        "tone",
        "synth",
        params,
        json!([{ "beat": 0, "frequency": 1, "seconds": 8 }]),
    );
    tone["gain"] = json!(0.5);
    if !duck.is_null() {
        tone["duck"] = duck;
    }
    tone
}

/// A kick nobody hears, so only its effect on the tone is left.
fn kick(beats: &[f64]) -> Value {
    let notes: Vec<Value> = beats.iter().map(|beat| json!({ "beat": beat })).collect();
    let mut kick = track("kick", "kick", json!({}), json!(notes));
    kick["gain"] = json!(0);
    kick
}

fn duck(amount: f64, attack: f64, release: f64, rises: bool) -> Value {
    json!({ "sources": ["kick"], "amount": amount, "attack": attack, "release": release, "rises": rises })
}

/// Only the first bar starts the tone. It keeps sounding through the others.
fn render(bars: Vec<Vec<Value>>) -> Vec<f32> {
    let mut bars = bars.into_iter().enumerate().map(|(number, mut tracks)| {
        if number > 0 {
            tracks[0]["notes"] = json!([]);
        }
        bar(&plan(number as u64, tracks))
    });
    let engine = Engine::new(bars.next().expect("a first bar"), SAMPLE_RATE);
    let (first, engine) = frames(engine, BAR);
    let (sound, _) = bars.fold((first, engine), |(sound, engine), next| {
        let (more, engine) = frames(engine.next_bar(Some(next)).0, BAR);
        ([sound, more].concat(), engine)
    });
    sound.iter().map(|frame| frame[0]).collect()
}

/// The level of the tone against the same tone without ducking, where that can be measured.
fn levels(bars: Vec<Vec<Value>>) -> Vec<Option<f32>> {
    let plain = bars.iter().map(|_| vec![tone(Value::Null)]).collect();
    render(bars)
        .into_iter()
        .zip(render(plain))
        .map(|(ducked, plain)| (plain.abs() > 0.05).then_some(ducked / plain))
        .collect()
}

fn assert_level(levels: &[Option<f32>], seconds: f32, expected: f32) {
    let place = at(seconds);
    let level = levels[place..place + 1_000]
        .iter()
        .flatten()
        .next()
        .expect("a tone to measure");
    assert!(
        (level - expected).abs() < 0.01,
        "{level} at {seconds} s, not {expected}"
    );
}

fn largest_step(levels: &[Option<f32>]) -> f32 {
    levels
        .windows(2)
        .filter_map(|pair| Some((pair[1]? - pair[0]?).abs()))
        .fold(0.0, f32::max)
}

#[test]
fn the_level_drops_with_the_hit_and_comes_back_on_a_curve() {
    let levels = levels(vec![vec![tone(duck(0.8, 0.02, 0.4, false)), kick(&[1.0])]]);
    for (n, level) in levels.iter().enumerate() {
        let Some(level) = level else { continue };
        // A beat is half a second, and the hit is on the first sample of the second one.
        let since = (n as f32 - at(0.5) as f32) / SAMPLE_RATE as f32;
        let depth = if since < 0.0 {
            0.0
        } else if since < 0.02 {
            since / 0.02
        } else {
            (1.0 - (since - 0.02) / 0.4).max(0.0).powi(2)
        };
        let expected = 1.0 - 0.8 * depth;
        assert!(
            (level - expected).abs() < 1e-3,
            "{level} after {since} s, not {expected}"
        );
    }
}

#[test]
fn a_track_that_rises_is_low_until_the_hit() {
    let levels = levels(vec![vec![tone(duck(0.75, 0.01, 0.3, true)), kick(&[1.0])]]);
    assert_level(&levels, 0.1, 0.25);
    assert_level(&levels, 0.51, 1.0);
    assert_level(&levels, 0.9, 0.25);
}

#[test]
fn a_hit_before_the_level_is_back_starts_from_where_it_is() {
    let beats: Vec<f64> = (0..16).map(|n| 0.05 + 0.25 * f64::from(n)).collect();
    let levels = levels(vec![vec![tone(duck(1.0, 0.01, 0.4, false)), kick(&beats)]]);
    // The whole way down takes 480 samples.
    assert!(
        largest_step(&levels) < 1.1 / 480.0,
        "{}",
        largest_step(&levels)
    );
}

#[test]
fn no_attack_and_no_release_are_a_dip_of_one_sample() {
    let levels = levels(vec![vec![tone(duck(1.0, 0.0, 0.0, false)), kick(&[1.0])]]);
    let low: Vec<usize> = (0..levels.len())
        .filter(|n| levels[*n].is_some_and(|level| level < 0.99))
        .collect();
    assert!((1..=2).contains(&low.len()), "{low:?}");
}

#[test]
fn ducking_goes_on_across_the_bar_line() {
    let ducked = || tone(duck(0.8, 0.001, 0.6, false));
    let levels = levels(vec![
        vec![ducked(), kick(&[3.6])],
        vec![ducked(), kick(&[])],
    ]);
    // The hit is 0.2 s before the bar line.
    assert_level(&levels, 2.1, 1.0 - 0.8 * (1.0_f32 - 0.299 / 0.6).powi(2));
    assert_level(&levels, 2.5, 1.0);
}

#[test]
fn a_bar_line_does_not_hurry_the_way_down() {
    let ducked = || tone(duck(1.0, 0.1, 0.4, false));
    let mut other = kick(&[]);
    other["id"] = json!("other");
    // The same settings, but the kick is now the third track of the bar.
    let levels = levels(vec![
        vec![ducked(), kick(&[3.9])],
        vec![ducked(), other, kick(&[2.0])],
    ]);
    // The hit is 0.05 s before the bar line.
    assert_level(&levels, 1.99, 0.6);
    assert_level(&levels, 2.02, 0.3);
    assert_level(&levels, 2.99, 1.0);
    assert_level(&levels, 3.05, 0.5);
}

#[test]
fn a_track_that_was_removed_rings_out_without_following_anything() {
    let mut other = kick(&[]);
    other["id"] = json!("other");
    // The kick keeps its place in the bar, and the tone is no longer in it.
    let levels = levels(vec![
        vec![tone(duck(0.8, 0.001, 0.4, false)), kick(&[1.0])],
        vec![other, kick(&[1.0])],
    ]);
    assert_level(&levels, 0.502, 0.2);
    assert_level(&levels, 2.502, 1.0);
}

#[test]
fn a_muted_track_is_not_followed() {
    let mut muted = kick(&[1.0]);
    muted["muted"] = json!(true);
    let levels = levels(vec![vec![tone(duck(0.8, 0.001, 0.4, false)), muted]]);
    assert!(
        levels
            .iter()
            .flatten()
            .all(|level| (level - 1.0).abs() < 1e-6)
    );
}

#[test]
fn only_the_named_tracks_are_followed_and_any_of_them_counts() {
    let mut other = kick(&[1.0]);
    other["id"] = json!("other");
    let mut third = kick(&[2.0]);
    third["id"] = json!("third");
    let follow = |sources: Value| {
        let mut settings = duck(0.8, 0.001, 3.0, false);
        settings["sources"] = sources;
        levels(vec![vec![tone(settings), other.clone(), third.clone()]])
    };
    let one = follow(json!(["third", "gone"]));
    assert_level(&one, 0.505, 1.0);
    assert_level(&one, 1.005, 0.2);
    let both = follow(json!(["other", "third"]));
    assert_level(&both, 0.505, 0.2);
    assert_level(&both, 1.005, 0.2);
}

#[test]
fn an_edit_moves_to_the_new_level_without_a_click() {
    let hit = [3.9];
    let before = vec![tone(duck(0.9, 0.001, 1.0, false)), kick(&hit)];
    // With the level 10 ms into the bar, which is 60 ms after the hit, and at the end of it.
    let depth = (1.0_f32 - 0.059).powi(2);
    let edits = [
        (
            vec![tone(duck(0.2, 0.001, 1.0, false)), kick(&[])],
            [1.0 - 0.2 * depth, 1.0],
        ),
        (
            vec![tone(duck(0.9, 0.001, 1.0, true)), kick(&[])],
            [0.1 + 0.9 * depth, 0.1],
        ),
        (vec![tone(Value::Null)], [1.0, 1.0]),
    ];
    for (edited, [soon, late]) in edits {
        let levels = levels(vec![before.clone(), edited]);
        // At most the whole way in 5 ms, once the hit itself is over.
        let step = largest_step(&levels[at(1.96)..]);
        assert!(step < 1.1 / 240.0, "{step}");
        assert_level(&levels, 2.01, soon);
        assert_level(&levels, 3.9, late);
    }
}

#[test]
fn the_last_track_a_bar_can_hold_is_followed_as_well() {
    let silent = |place: usize| track(&format!("other{place}"), "hihat", json!({}), json!([]));
    let heard = |beats: &[f64]| {
        let fill = (2..MAX_TRACKS).map(silent);
        let tracks: Vec<Value> = std::iter::once(tone(duck(1.0, 0.001, 1.0, false)))
            .chain(fill)
            .chain(std::iter::once(kick(beats)))
            .collect();
        assert_eq!(tracks.len(), MAX_TRACKS);
        // Once the attack is over.
        peak(&render(vec![tracks])[BAR / 4 + 100..BAR / 4 + 4_800])
    };
    let (ducked, free) = (heard(&[1.0]), heard(&[]));
    assert!(ducked < free / 4.0, "{ducked} beside {free}");
}
