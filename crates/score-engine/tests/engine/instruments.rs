//! What every instrument with a pitch has to do, whatever it sounds like.

use crate::common::{SAMPLE_RATE, at, bar, frames, level, peak, plan, sound, track};
use score_engine::{Engine, Sounds, prepare};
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
    "fm6",
    "reese",
    "bass808",
    "donk",
    "hoover",
    "synclead",
    "piano",
    "bowed",
    "blown",
    "stringmachine",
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
            "wobble" | "bass-guitar" | "bass808" | "reese" => ("bass-303", 110.0),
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
    let own_lows = ["fmsynth", "hammond", "wobble", "reese", "hoover"];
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

/// How much the level at the pitch and the whole level of a short note differ when it is played 8 times, in dB.
fn spread(instrument: &str, params: Value, hz: f64) -> [f64; 2] {
    let decibels = |values: Vec<f64>| {
        let most = values.iter().copied().fold(0.0, f64::max);
        let least = values.iter().copied().fold(f64::MAX, f64::min);
        20.0 * (most / least).log10()
    };
    let notes: Vec<Value> = (0..8)
        .map(|n| json!({ "beat": f64::from(n) / 2.0, "frequency": hz, "seconds": 0.2 }))
        .collect();
    let engine = Engine::new(
        bar(&plan(0, vec![track("a", instrument, params, json!(notes))])),
        SAMPLE_RATE,
    );
    let heard: Vec<f32> = frames(engine, at(2.0))
        .0
        .iter()
        .map(|[left, right]| f32::midpoint(*left, *right))
        .collect();
    let hits: Vec<&[f32]> = heard.chunks(at(0.25)).map(|hit| &hit[..at(0.2)]).collect();
    [
        decibels(hits.iter().map(|hit| level(hit, hz as f32)).collect()),
        decibels(hits.iter().map(|hit| f64::from(loudness(hit))).collect()),
    ]
}

#[test]
fn the_same_note_again_is_as_loud_and_as_deep_as_before() {
    let instruments = PITCHED.iter().filter(|name| **name != "wavetable");
    for instrument in instruments {
        for hz in [55.0, 110.0, 440.0] {
            let params = match *instrument {
                "hammond" => json!({}),
                "pluck" | "karplus" | "guitar" | "acoustic-guitar" | "bass-guitar" | "clavinet"
                | "piano" => {
                    json!({ "envelope": { "release": 0.01 } })
                }
                // Its ensemble is there to change the sound from one moment to the next. It has a test of its own.
                "stringmachine" => {
                    json!({ "ensemble": 0, "envelope": { "attack": 0.005, "release": 0.01 } })
                }
                _ => json!({ "envelope": { "attack": 0.005, "release": 0.01 } }),
            };
            let [lowest, whole] = spread(instrument, params, hz);
            assert!(
                lowest < 3.0 && whole < 3.0,
                "{instrument} at {hz} Hz: {lowest} dB, {whole} dB"
            );
        }
    }
}

#[test]
fn an_ensemble_changes_the_level_of_a_note_only_so_much() {
    for ensemble in [0.8, 1.0] {
        for hz in [55.0, 110.0, 440.0] {
            let params =
                json!({ "ensemble": ensemble, "envelope": { "attack": 0.005, "release": 0.01 } });
            let [_, whole] = spread("stringmachine", params, hz);
            assert!(whole < 7.0, "{ensemble} at {hz} Hz: {whole} dB");
        }
    }
}

#[test]
fn an_fm_synth_that_bends_itself_brings_no_false_tones() {
    // Bending at the pitch itself leaves only whole multiples of it. Listens up to 18 kHz.
    let hz = 1_760.0;
    for (index, feedback) in [(3, 1.0), (6, 1.0), (10, 0.0), (10, 0.5), (10, 1.0)] {
        let params = json!({
            "modRatio": 1, "modIndex": index, "feedback": feedback,
            "modAdsr": { "attack": 0, "decay": 0, "sustain": 1 }
        });
        let notes = json!([{ "beat": 0, "frequency": hz, "seconds": 0.8 }]);
        let heard = sound(track("a", "fmsynth", params, notes), 0.7);
        let heard = &heard[at(0.1)..];
        let of = |wanted: fn(f32) -> bool| {
            (50..1_800)
                .map(|n| n as f32 * 10.0)
                .filter(|place| wanted((place / 1_760.0).fract()))
                .map(|place| level(heard, place))
                .fold(0.0, f64::max)
        };
        let tones = (1..12)
            .map(|n| level(heard, hz * n as f32))
            .fold(0.0, f64::max);
        let between = of(|place| (0.1..0.9).contains(&place));
        let below = 20.0 * (between / tones).log10();
        assert!(
            below < -40.0,
            "index {index}, feedback {feedback}: {below} dB"
        );
    }
}

#[test]
fn a_plucked_string_rings_until_it_is_let_go() {
    for instrument in ["pluck", "karplus", "guitar", "acoustic-guitar"] {
        let play = |note: Value| play(instrument, json!([note]), 1.0);
        let left = play(json!({ "beat": 0, "frequency": 220 }));
        let stopped = play(json!({ "beat": 0, "frequency": 220, "seconds": 0.1 }));
        assert_eq!(left[..at(0.09)], stopped[..at(0.09)], "{instrument}");
        assert!(peak(&left[at(0.3)..]) > 0.001, "{instrument}");
        assert!(peak(&stopped[at(0.3)..]) < 0.0001, "{instrument}");
    }
}

#[test]
fn a_string_let_go_at_once_does_not_click() {
    let params = json!({ "envelope": { "release": 0 } });
    let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 0.3 }]);
    let heard = sound(track("a", "bass-guitar", params, notes), 0.4);
    let sharpest = |part: &[f32]| {
        part.windows(3)
            .map(|x| (x[0] - 2.0 * x[1] + x[2]).abs())
            .fold(0.0, f32::max)
    };
    assert!(sharpest(&heard[at(0.29)..]) < 3.0 * sharpest(&heard[at(0.2)..at(0.29)]));
}

#[test]
fn a_wave_that_morphs_goes_on_from_note_to_note() {
    let of = |number: u64| {
        let notes = json!([{ "beat": 0, "frequency": 220, "seconds": 0.2 }]);
        let track = track(
            "a",
            "wavetable",
            json!({ "filter": { "frequency": 20_000 } }),
            notes,
        );
        let engine = Engine::new(bar(&plan(number, vec![track])), SAMPLE_RATE);
        let heard: Vec<f32> = frames(engine, at(0.2))
            .0
            .iter()
            .map(|frame| frame[0])
            .collect();
        level(&heard, 440.0) / level(&heard, 660.0)
    };
    // Bars of 2 seconds: a saw at the start has even overtones, and later on they are weaker.
    let bars: Vec<f64> = (0..3).map(of).collect();
    assert!(
        bars.iter().any(|even| *even < 0.5 * bars[0]) || bars[0] < 0.5 * bars[1],
        "{bars:?}"
    );
}

#[test]
fn a_setting_that_does_nothing_is_named() {
    let skipped = |instrument: &str, params: Value| {
        let track = track(
            "a",
            instrument,
            params,
            json!([{ "beat": 0, "frequency": 440 }]),
        );
        let plan = score_plan::read_plan(&plan(0, vec![track]).to_string()).expect("a valid plan");
        prepare(&plan, SAMPLE_RATE, &Sounds::new())
            .expect("a playable plan")
            .skipped
            .len()
    };
    assert_eq!(skipped("trumpet", json!({ "detune": 20 })), 1);
    assert_eq!(skipped("supersaw", json!({ "detune": 20 })), 0);
    assert_eq!(
        skipped("snare909", json!({ "decay": 1, "noiseDecay": 1 })),
        1
    );
    assert_eq!(skipped("snare909", json!({ "decay": 1 })), 0);
}
