//! Settings that move by themselves. Each one depends only on the time in the bar.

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

use common::{SAMPLE_RATE, at, bar, frames, plan, track};
use score_engine::{Engine, Sounds, prepare};
use serde_json::{Value, json};
use std::f32::consts::TAU;

const BAR: usize = 96_000;

/// One note that lasts for several bars.
fn tone(instrument: &str, params: Value, hz: f64, movement: Value) -> Value {
    let notes = json!([{ "beat": 0, "frequency": hz, "seconds": 8 }]);
    let mut tone = track("tone", instrument, params, notes);
    tone["gain"] = json!(0.5);
    tone["movement"] = movement;
    tone
}

fn square(movement: Value) -> Value {
    let envelope = json!({ "attack": 0, "sustain": 1, "release": 0.01 });
    tone(
        "synth",
        json!({ "wave": "square", "envelope": envelope }),
        1.0,
        movement,
    )
}

fn moving(setting: &str, low: f64, high: f64, source: Value) -> Value {
    json!({ "setting": setting, "low": low, "high": high, "source": source })
}

fn wave(shape: &str, phase: f64, turns: f64) -> Value {
    json!({ "shape": shape, "phase": phase, "turns": turns })
}

/// Only the first bar starts the note.
fn render(bars: Vec<Vec<Value>>) -> Vec<[f32; 2]> {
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
    sound
}

/// Left and right against the same tone standing still, where that can be measured.
fn levels(bars: Vec<Value>) -> Vec<Option<[f32; 2]>> {
    let still = bars.iter().map(|_| vec![square(json!([]))]).collect();
    render(bars.into_iter().map(|tone| vec![tone]).collect())
        .into_iter()
        .zip(render(still))
        .map(|(moved, still)| {
            (still[0].abs() > 0.05).then(|| [moved[0] / still[0], moved[1] / still[1]])
        })
        .collect()
}

fn assert_follows(levels: &[Option<[f32; 2]>], expected: impl Fn(f32) -> [f32; 2], within: f32) {
    let measured = levels
        .iter()
        .enumerate()
        .filter_map(|(n, level)| Some((n, (*level)?)));
    for (n, level) in measured {
        let expected = expected(n as f32 / BAR as f32);
        let error = (level[0] - expected[0])
            .abs()
            .max((level[1] - expected[1]).abs());
        assert!(error < within, "{level:?} at {n}, not {expected:?}");
    }
}

#[test]
fn a_level_follows_its_wave_sample_for_sample() {
    let tone = square(json!([moving("level", 0.2, 1.0, wave("sine", 0.25, 3.0))]));
    let expected = |time: f32| [0.6 + 0.4 * (TAU * 3.0 * time).cos(); 2];
    assert_follows(&levels(vec![tone]), expected, 1e-3);
}

#[test]
fn two_movements_of_the_level_multiply() {
    let half = moving("level", 0.0, 1.0, json!({ "points": [0.5, 0.5] }));
    let rising = moving("level", 0.0, 1.0, json!({ "points": [0, 1] }));
    let levels = levels(vec![square(json!([half, rising]))]);
    assert_follows(&levels, |time| [0.5 * time; 2], 1e-3);
}

#[test]
fn a_fade_goes_in_a_straight_line_under_the_movement() {
    let half = moving("level", 0.0, 1.0, json!({ "points": [0.5, 0.5] }));
    let mut tone = square(json!([half]));
    tone["fade"] = json!({ "from": 0.8, "to": 0.2 });
    let expected = |time: f32| [0.5 * (0.8 - 0.6 * time); 2];
    assert_follows(&levels(vec![tone]), expected, 1e-3);
}

#[test]
fn a_curve_goes_in_straight_lines_between_its_points() {
    let points = json!({ "points": [0, 1, 0.5] });
    let expected = |time: f32| [if time < 0.5 { 2.0 * time } else { 1.5 - time }; 2];
    let levels = levels(vec![square(json!([moving("level", 0.0, 1.0, points)]))]);
    assert_follows(&levels, expected, 1e-3);
}

#[test]
fn a_place_keeps_its_loudness_as_it_moves_and_starts_from_the_pan_of_the_track() {
    let mut tone = square(json!([moving(
        "pan",
        -0.5,
        0.5,
        wave("triangle", 0.0, 1.0)
    )]));
    tone["pan"] = json!(0.25);
    let expected = |time: f32| {
        let sway = if time < 0.25 {
            time * 2.0
        } else if time < 0.75 {
            1.0 - time * 2.0
        } else {
            time * 2.0 - 2.0
        };
        let angle = (1.25 + sway) * std::f32::consts::FRAC_PI_4;
        [angle.cos(), angle.sin()].map(|side| side * std::f32::consts::SQRT_2)
    };
    assert_follows(&levels(vec![tone]), expected, 2e-3);
}

#[test]
fn a_wave_goes_on_across_the_bar_line() {
    let bar = |phase: f64| square(json!([moving("level", 0.0, 1.0, wave("sine", phase, 0.4))]));
    let expected = |time: f32| [0.5 + 0.5 * (TAU * 0.4 * time).sin(); 2];
    assert_follows(&levels(vec![bar(0.0), bar(0.4), bar(0.8)]), expected, 1e-3);
}

#[test]
fn a_sawtooth_rises_and_starts_again() {
    let expected = |time: f32| [(2.0 * time).fract(); 2];
    let levels = levels(vec![square(json!([moving(
        "level",
        0.0,
        1.0,
        wave("sawtooth", 0.0, 2.0)
    )]))]);
    // It takes 5 ms to come down again.
    assert_follows(&levels[..BAR / 2], expected, 1e-3);
    assert_follows(
        &levels[BAR / 2 + at(0.006)..BAR],
        |time| expected(time + 0.503),
        1e-2,
    );
}

#[test]
fn a_jump_in_level_does_not_click() {
    let tone = square(json!([moving("level", 0.0, 1.0, wave("square", 0.0, 4.0))]));
    let largest = levels(vec![tone])
        .windows(2)
        .filter_map(|pair| Some((pair[1]?[0] - pair[0]?[0]).abs()))
        .fold(0.0, f32::max);
    // The level of the track is 0.5, and moves the whole way in 5 ms at most.
    assert!(largest < 1.1 * 2.0 / 240.0, "{largest}");
}

#[test]
fn a_track_that_was_removed_rings_out_where_it_was() {
    let half = square(json!([moving(
        "level",
        0.0,
        1.0,
        json!({ "points": [1, 0.5] })
    )]));
    let other = track("other", "kick", json!({}), json!([]));
    let sound = render(vec![vec![half], vec![other]]);
    let still = render(vec![vec![square(json!([]))]; 2]);
    let place = BAR + at(0.3);
    assert!((sound[place][0] / still[place][0] - 0.5).abs() < 1e-3);
}

/// Times the sound rises through zero in each of `parts` parts of a bar.
fn pitches(movement: Value, instrument: &str, parts: usize) -> Vec<f32> {
    let held = json!({ "attack": 0, "sustain": 1 });
    let params = match instrument {
        "synth" => json!({ "wave": "sine", "envelope": held }),
        "theremin" => json!({ "vibratoDepth": 0 }),
        _ => {
            json!({ "wave": "square", "envelope": held, "cutoff": 20_000, "envDepth": 0, "resonance": 0 })
        }
    };
    let sound = render(vec![vec![tone(instrument, params, 1_000.0, movement)]]);
    let size = BAR / parts;
    sound
        .chunks(size)
        .map(|part| {
            let rises = part
                .windows(2)
                .filter(|pair| pair[0][0] < 0.0 && pair[1][0] >= 0.0);
            rises.count() as f32 * SAMPLE_RATE as f32 / size as f32
        })
        .collect()
}

#[test]
fn a_pitch_moves_in_semitones() {
    for instrument in ["synth", "theremin", "bass-303"] {
        let octave = json!([moving("pitch", -12.0, 12.0, wave("square", 0.0, 1.0))]);
        let pitches = pitches(octave, instrument, 2);
        assert!(
            (pitches[0] - 2_000.0).abs() < 3.0,
            "{instrument}: {pitches:?}"
        );
        assert!(
            (pitches[1] - 500.0).abs() < 3.0,
            "{instrument}: {pitches:?}"
        );
    }
}

fn loudness(sound: &[[f32; 2]]) -> f32 {
    (sound.iter().map(|frame| frame[0] * frame[0]).sum::<f32>() / sound.len() as f32).sqrt()
}

#[test]
fn a_filter_moves_in_octaves_from_where_it_is_set() {
    let halves = |instrument, params: Value, movement| {
        let sound = render(vec![vec![tone(instrument, params, 1_000.0, movement)]]);
        [
            loudness(&sound[at(0.3)..BAR / 2]),
            loudness(&sound[at(1.3)..]),
        ]
    };
    let up_then_down = json!([moving("filter", -2.0, 2.0, wave("square", 0.0, 1.0))]);
    let held = json!({ "attack": 0, "sustain": 1 });
    let synth = |hz: f64| json!({ "wave": "sine", "envelope": held, "filter": { "frequency": hz, "Q": 0 } });
    let moved = halves("synth", synth(500.0), up_then_down.clone());
    let [open, _] = halves("synth", synth(2_000.0), json!([]));
    let [closed, _] = halves("synth", synth(125.0), json!([]));
    assert!((moved[0] / open - 1.0).abs() < 0.01, "{moved:?} {open}");
    assert!((moved[1] / closed - 1.0).abs() < 0.01, "{moved:?} {closed}");

    let bass = json!({ "envelope": held, "cutoff": 800, "envDepth": 0, "resonance": 0 });
    let [open, closed] = halves("bass-303", bass, up_then_down);
    assert!(open > 4.0 * closed, "{open} {closed}");
}

#[test]
fn what_cannot_move_is_named() {
    let everything = json!([
        moving("level", 0.0, 1.0, wave("sine", 0.0, 1.0)),
        moving("pan", 0.0, 1.0, wave("sine", 0.0, 1.0)),
        moving("pitch", 0.0, 1.0, wave("sine", 0.0, 1.0)),
        moving("filter", 0.0, 1.0, wave("sine", 0.0, 1.0)),
    ]);
    let left_out = |instrument: &str, params: Value| -> Vec<String> {
        let mut tone = track("a", instrument, params, json!([]));
        tone["movement"] = everything.clone();
        let plan = score_plan::read_plan(&plan(0, vec![tone]).to_string()).expect("a valid plan");
        let prepared = prepare(&plan, SAMPLE_RATE, &Sounds::new()).expect("a playable plan");
        prepared.skipped.iter().map(ToString::to_string).collect()
    };
    let filter = "a: this instrument has no filter to move yet";
    assert_eq!(left_out("kick", json!({})), [filter]);
    let pitch = "a: this instrument has no pitch to move yet";
    assert_eq!(left_out("bus", json!({})), [pitch, filter]);
    assert_eq!(left_out("theremin", json!({})), [filter]);
    assert_eq!(left_out("synth", json!({})), [filter]);
    for (instrument, params) in [
        ("synth", json!({ "filter": {} })),
        ("bass-303", json!({})),
        ("sax", json!({})),
    ] {
        assert_eq!(left_out(instrument, params), [""; 0], "{instrument}");
    }
}

#[test]
fn a_bar_that_repeats_because_the_next_is_late_does_not_jump_back() {
    let sound = |mut tone: Value, bars: usize| {
        // Quiet enough for the limiter, also where a note overlaps the one before it.
        tone["gain"] = json!(0.2);
        let engine = Engine::new(bar(&plan(0, vec![tone])), SAMPLE_RATE);
        frames(engine, bars * BAR).0
    };
    let follows = |tone: Value, expected: &dyn Fn(f32) -> f32| {
        // The note starts again with each repeat, on the same samples of the wave.
        let still = sound(square(json!([])), 3);
        let moved = sound(tone, 3);
        for (n, (moved, still)) in moved.iter().zip(&still).enumerate() {
            let time = n as f32 / BAR as f32;
            if still[0].abs() > 0.02 {
                let level = moved[0] / still[0];
                assert!(
                    (level - expected(time)).abs() < 2e-3,
                    "{level} at {time}, not {}",
                    expected(time)
                );
            }
        }
    };
    let sway = moving("level", 0.0, 1.0, wave("sine", 0.0, 0.3));
    follows(square(json!([sway])), &|time| {
        0.5 + 0.5 * (TAU * 0.3 * time).sin()
    });
    let rise = moving("level", 0.0, 1.0, json!({ "points": [0.25, 0.5] }));
    follows(square(json!([rise])), &|time| 0.25 + 0.25 * time.min(1.0));
    let mut faded = square(json!([]));
    faded["fade"] = json!({ "from": 0.25, "to": 0.5 });
    follows(faded, &|time| 0.25 + 0.25 * time.min(1.0));
}

#[test]
fn a_new_bar_does_not_go_on_with_the_movement_of_the_last_one() {
    // At this tempo the bar line falls between two of the moments that are worked out.
    let sound = |first: Value, second: Value| {
        let plan = |number: u64, mut tone: Value| {
            tone["gain"] = json!(0.2);
            if number > 0 {
                tone["notes"] = json!([]);
            }
            let mut plan = plan(number, vec![tone]);
            plan["bpm"] = json!(123);
            bar(&plan)
        };
        let engine = Engine::new(plan(0, first), SAMPLE_RATE);
        let (_, engine) = frames(engine, 93_659);
        assert!(engine.at_bar_line());
        frames(engine.next_bar(Some(plan(1, second))).0, 16).0
    };
    let left = moving("pan", -1.0, -1.0, json!({ "points": [1, 1] }));
    let right = moving("pan", 1.0, 1.0, json!({ "points": [1, 1] }));
    let follows = sound(square(json!([left])), square(json!([right.clone()])));
    let always = sound(square(json!([right.clone()])), square(json!([right])));
    // The level takes up to 5 ms to get there, so what counts is that it goes there from the first sample.
    let gaps: Vec<f32> = follows
        .iter()
        .zip(&always)
        .map(|(one, other)| (one[1].abs() - other[1].abs()).abs())
        .collect();
    assert!(gaps.windows(2).all(|pair| pair[1] < pair[0]), "{gaps:?}");
}
