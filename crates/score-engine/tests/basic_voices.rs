//! The basic drums, synth, sax and theremin, measured by what comes out of the speakers.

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

use common::{SAMPLE_RATE, at, bar, frames, level, peak, plan, sound, strongest, track};
use score_engine::{Engine, Sounds, prepare};
use serde_json::{Value, json};

fn hit(instrument: &str, params: Value) -> Vec<f32> {
    sound(track("a", instrument, params, json!([{ "beat": 0 }])), 1.5)
}

fn note(instrument: &str, params: Value, hz: u32) -> Vec<f32> {
    let notes = json!([{ "beat": 0, "frequency": hz, "seconds": 1.0 }]);
    sound(track("a", instrument, params, notes), 1.5)
}

/// Average level of the frequencies in a range, given in hundreds of Hz.
fn band(signal: &[f32], range: std::ops::Range<u32>) -> f64 {
    let count = f64::from(range.end - range.start);
    range.map(|n| level(signal, 100.0 * n as f32)).sum::<f64>() / count
}

fn left_out(instrument: &str, params: Value) -> Vec<String> {
    let plan = plan(0, vec![track("a", instrument, params, json!([]))]);
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    let skipped = prepare(&plan, SAMPLE_RATE, &Sounds::new())
        .expect("a playable plan")
        .skipped;
    skipped.iter().map(ToString::to_string).collect()
}

#[test]
fn a_held_note_stops_soon_after_the_next_one_starts() {
    let params = json!({ "wave": "sine", "envelope": { "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01 } });
    let notes = json!([
        { "beat": 1, "frequency": 440, "seconds": 0.05, "slide": true },
        { "beat": 1.5, "frequency": 440, "seconds": 0.05 }
    ]);
    let heard = sound(track("a", "synth", params, notes), 1.9);
    assert!(peak(&heard[at(0.6)..at(0.74)]) > 0.01);
    assert_eq!(peak(&heard[at(0.85)..]), 0.0);
}

#[test]
fn a_longer_pitch_drop_makes_a_longer_kick() {
    let ends = |drop: f32| {
        let kick = hit("kick", json!({ "synth": { "pitchDrop": drop } }));
        kick.iter().rposition(|x| *x != 0.0).expect("a sound") as f32 / SAMPLE_RATE as f32
    };
    assert!((ends(0.1) - 0.35).abs() < 0.01, "{}", ends(0.1));
    assert!((ends(0.3) - 0.55).abs() < 0.01, "{}", ends(0.3));
}

#[test]
fn a_snare_has_a_body_and_a_rattle_around_its_tone() {
    let dark = hit("snare", json!({ "tone": 1500 }));
    let bright = hit("snare", json!({ "tone": 8000 }));
    let balance =
        |snare: &[f32]| band(&snare[..at(0.1)], 60..100) / band(&snare[..at(0.1)], 10..25);
    assert!(balance(&bright) > 4.0 * balance(&dark));
    let body = strongest(&bright[..at(0.06)], 50..400);
    assert!((90..=200).contains(&body), "body at {body} Hz");
}

#[test]
fn a_snare_rattles_for_its_decay() {
    let snare = hit("snare", json!({ "decay": 0.4 }));
    assert!(peak(&snare[at(0.2)..at(0.3)]) > 0.02);
    assert_eq!(peak(&snare[at(0.41)..]), 0.0);
    assert_eq!(peak(&hit("snare", json!({}))[at(0.13)..]), 0.0);
}

#[test]
fn a_hihat_is_all_top_end_and_opens() {
    let closed = hit("hihat", json!({}));
    assert!(band(&closed[..at(0.05)], 50..120) > 10.0 * band(&closed[..at(0.05)], 1..15));
    assert_eq!(peak(&closed[at(0.09)..]), 0.0);
    let open = hit("hihat", json!({ "open": true }));
    assert!(peak(&open[at(0.15)..at(0.25)]) > 0.005);
}

#[test]
fn noisy_drums_vary_from_hit_to_hit_but_not_from_play_to_play() {
    for drum in ["snare", "hihat"] {
        let twice = || {
            let notes = json!([{ "beat": 0 }, { "beat": 2 }]);
            sound(track("a", drum, json!({}), notes), 1.5)
        };
        let played = twice();
        assert!(played == twice(), "{drum}");
        assert!(played[..at(0.05)] != played[at(1.0)..at(1.05)], "{drum}");
    }
}

#[test]
fn a_synth_plays_the_written_pitch_with_every_wave() {
    for wave in ["sine", "triangle", "square", "sawtooth"] {
        let synth = note("synth", json!({ "wave": wave }), 220);
        assert_eq!(
            strongest(&synth[at(0.2)..at(0.9)], 100..1000),
            220,
            "{wave}"
        );
    }
}

#[test]
fn each_wave_has_its_own_overtones() {
    let overtone = |wave: &str, times: f32| {
        let synth = note("synth", json!({ "wave": wave }), 200);
        let steady = &synth[at(0.2)..at(0.9)];
        level(steady, 200.0 * times) / level(steady, 200.0)
    };
    assert!(overtone("sine", 2.0) < 0.001 && overtone("sine", 3.0) < 0.001);
    assert!((overtone("sawtooth", 2.0) - 0.5).abs() < 0.02);
    assert!(overtone("square", 2.0) < 0.001);
    assert!((overtone("square", 3.0) - 1.0 / 3.0).abs() < 0.02);
    assert!((overtone("triangle", 3.0) - 1.0 / 9.0).abs() < 0.02);
}

#[test]
fn a_synth_filter_keeps_the_part_it_is_named_after() {
    // A saw at 200 Hz, filtered at its fifth overtone.
    let kept = |filter: Value, hz: f32| {
        let level_with = |params| level(&note("synth", params, 200)[at(0.2)..at(0.9)], hz);
        level_with(json!({ "filter": filter })) / level_with(json!({}))
    };
    let filter = |kind: &str| json!({ "type": kind, "frequency": 1000, "Q": 3 });
    let shape = |kind: &str| [200.0, 1000.0, 5000.0].map(|hz| kept(filter(kind), hz));
    let [low, _, high] = shape("lowpass");
    assert!(low > 0.9 && high < 0.1, "lowpass {low} {high}");
    let [low, _, high] = shape("highpass");
    assert!(low < 0.1 && high > 0.9, "highpass {low} {high}");
    let [low, middle, high] = shape("bandpass");
    assert!(
        low < 0.2 && (middle - 1.0).abs() < 0.05 && high < 0.2,
        "bandpass {low} {middle} {high}"
    );
}

#[test]
fn a_synth_follows_its_envelope() {
    let envelope = json!({ "attack": 0.2, "decay": 0.2, "sustain": 0.25, "release": 0.1 });
    let synth = note(
        "synth",
        json!({ "wave": "sine", "envelope": envelope }),
        440,
    );
    let around = |seconds: f32| peak(&synth[at(seconds)..at(seconds + 0.005)]);
    let top = around(0.2);
    assert!((around(0.1) / top - 0.5).abs() < 0.05);
    assert!((around(0.7) / top - 0.25).abs() < 0.02);
    assert_eq!(peak(&synth[at(1.11)..]), 0.0);
}

#[test]
fn a_synth_note_falls_fast_at_first() {
    let envelope = json!({ "attack": 0, "decay": 0.4, "sustain": 0, "release": 0.4 });
    let falling = |seconds: f32| {
        let notes = json!([{ "beat": 0, "frequency": 440, "seconds": seconds }]);
        let params = json!({ "wave": "sine", "envelope": envelope });
        sound(track("a", "synth", params, notes), 1.0)
    };
    let left = |signal: &[f32]| peak(&signal[at(0.2)..at(0.205)]) / peak(&signal[..at(0.005)]);
    assert!((0.05..0.15).contains(&left(&falling(1.0))), "decay");
    assert!((0.05..0.15).contains(&left(&falling(0.001))), "release");
}

#[test]
fn a_high_triangle_has_no_false_tones() {
    // Folded back overtones of 3530 Hz land between its true ones.
    let synth = note("synth", json!({ "wave": "triangle" }), 3_530);
    let steady = &synth[at(0.2)..at(0.9)];
    let folded = 48_000.0 - 13.0 * 3_530.0;
    assert!(level(steady, folded) < 0.0005 * level(steady, 3_530.0));
}

#[test]
fn synth_notes_overlap() {
    let notes = json!([
        { "beat": 0, "frequency": 220, "seconds": 1.0 },
        { "beat": 1, "frequency": 330, "seconds": 0.5 }
    ]);
    let both = sound(track("a", "synth", json!({ "wave": "sine" }), notes), 1.0);
    let together = &both[at(0.6)..at(0.95)];
    assert!(level(together, 220.0) > 0.05 && level(together, 330.0) > 0.05);
}

#[test]
fn a_sax_is_strongest_around_its_filter_and_plays_one_note_at_a_time() {
    let sax = note("sax", json!({}), 200);
    assert_eq!(strongest(&sax[at(0.3)..at(0.9)], 150..3_000), 1_200);
    let notes = json!([
        { "beat": 0, "frequency": 220, "seconds": 1.0 },
        { "beat": 1, "frequency": 330, "seconds": 0.5 }
    ]);
    let both = sound(track("a", "sax", json!({}), notes), 1.0);
    let second = &both[at(0.55)..at(0.95)];
    assert!(level(second, 330.0) > 20.0 * level(second, 220.0));
}

/// A theremin as the resolver writes it: one held note per bar.
fn theremin(number: u64, hz: u32, params: Value) -> Value {
    let notes = json!([{ "beat": 0, "frequency": hz, "seconds": 2.0, "slide": true }]);
    plan(number, vec![track("a", "theremin", params, notes)])
}

fn two_bars(first: Value, second: Value) -> Vec<f32> {
    let engine = Engine::new(bar(&first), SAMPLE_RATE);
    let (one, engine) = frames(engine, 96_000);
    let (two, _) = frames(engine.next_bar(Some(bar(&second))).0, 96_000);
    [one, two].concat().iter().map(|frame| frame[0]).collect()
}

#[test]
fn a_theremin_never_breaks_between_bars() {
    let still = json!({ "vibratoDepth": 0 });
    let held = two_bars(theremin(0, 440, still.clone()), theremin(1, 440, still));
    let turn = |signal: &[f32]| {
        signal.windows(3).fold(0.0_f32, |most, x| {
            most.max((x[2] - 2.0 * x[1] + x[0]).abs())
        })
    };
    assert!(peak(&held[at(1.9)..at(2.1)]) > 0.1);
    assert!(turn(&held[at(1.9)..at(2.1)]) < 1.01 * turn(&held[at(1.0)..at(1.2)]));
}

#[test]
fn a_theremin_glides_to_a_new_note_and_takes_new_settings() {
    let still = json!({ "vibratoDepth": 0 });
    let moved = two_bars(
        theremin(0, 440, still.clone()),
        theremin(1, 660, still.clone()),
    );
    assert_eq!(strongest(&moved[at(2.2)..at(3.2)], 300..800), 660);

    let wide = json!({ "vibratoRate": 5, "vibratoDepth": 30 });
    let edited = two_bars(theremin(0, 440, still), theremin(1, 440, wide));
    let steadiness = |from: f32| level(&edited[at(from)..at(from + 1.0)], 440.0);
    assert!(steadiness(2.5) < 0.5 * steadiness(0.5));
}

#[test]
fn a_theremin_stops_when_its_track_is_removed() {
    let gone = two_bars(theremin(0, 440, json!({})), plan(1, vec![]));
    assert_eq!(peak(&gone[at(2.1)..]), 0.0);
}

#[test]
fn names_settings_inside_a_group_and_values_it_does_not_know() {
    let nothing: Vec<String> = Vec::new();
    let known =
        json!({ "wave": "sine", "filter": { "type": "highpass", "frequency": 300, "Q": 1 } });
    assert_eq!(left_out("synth", known), nothing);
    assert_eq!(
        left_out(
            "synth",
            json!({ "wave": "wavy", "filter": { "type": "comb", "cutoff": 300 } })
        ),
        [
            "a: 'filter.cutoff' does nothing on this instrument yet",
            "a: 'filter.type' does nothing on this instrument yet",
            "a: 'wave' does nothing on this instrument yet"
        ]
    );
    assert_eq!(
        left_out("hihat", json!({ "filter": { "Q": 1 } })),
        ["a: 'filter' does nothing on this instrument yet"]
    );
}

#[test]
fn names_settings_with_the_wrong_kind_of_value() {
    let wrong = [
        ("synth", json!({ "frequency": "high" }), "frequency"),
        ("synth", json!({ "filter": "lowpass" }), "filter"),
        (
            "synth",
            json!({ "envelope": { "attack": "slow" } }),
            "envelope.attack",
        ),
        ("synth", json!({ "wave": 3 }), "wave"),
        ("hihat", json!({ "open": 1 }), "open"),
        ("snare", json!({ "decay": "1/8" }), "decay"),
        ("kick", json!({ "gain": "loud" }), "gain"),
    ];
    for (instrument, params, name) in wrong {
        assert_eq!(
            left_out(instrument, params),
            [format!("a: '{name}' does nothing on this instrument yet")]
        );
    }
}

#[test]
fn extreme_settings_stay_finite() {
    let huge = json!({
        "frequency": 1e30, "pitchDrop": 0, "decay": 1e30, "tone": 1e30, "vibratoRate": 1e30, "vibratoDepth": 1e30,
        "filter": { "type": "bandpass", "frequency": 1e30, "Q": 1e30 },
        "envelope": { "attack": -1, "decay": 0, "sustain": 9, "release": 0 }
    });
    let notes = json!([{ "beat": 0, "frequency": 1e30, "seconds": 0.5, "slide": true }, { "beat": 1, "frequency": 1e-30, "seconds": 0.5 }]);
    for instrument in ["kick", "snare", "hihat", "synth", "sax", "theremin"] {
        let plan = plan(0, vec![track("a", instrument, huge.clone(), notes.clone())]);
        let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
        let bar = prepare(&plan, SAMPLE_RATE, &Sounds::new())
            .expect("a playable plan")
            .bar;
        let (signal, _) = frames(Engine::new(bar, SAMPLE_RATE), 96_000);
        assert!(
            signal
                .iter()
                .all(|frame| frame[0].is_finite() && frame[0].abs() <= 1.0),
            "{instrument}"
        );
    }
}
