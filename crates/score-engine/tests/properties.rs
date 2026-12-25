//! What must hold for every plan, however strange its numbers are.
#![allow(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::float_cmp,
    clippy::unnecessary_box_returns,
    reason = "a failure here is a failed test"
)]

use proptest::collection::vec;
use proptest::prelude::*;
use proptest::sample::select;
use score_engine::{Bar, Engine, Sound, Sounds, prepare};
use serde_json::{Map, Value, json};
use std::sync::LazyLock;

const RATE: u32 = 8_000;
const FRAMES: usize = 4_000;

const INSTRUMENTS: &[&str] = &[
    "kick",
    "kick909",
    "snare",
    "hihat",
    "hihat808",
    "hihatopen808",
    "synth",
    "bass-303",
    "sax",
    "theremin",
    "sample",
    "bus",
    "kick808",
    "kickHardcore",
    "snare909",
    "clap909",
    "cowbell808",
    "hihat909",
    "hihatopen909",
    "crash",
    "ride",
    "shaker",
    "tambourine",
    "tom",
    "conga",
    "rimshot",
    "arp",
    "subsynth",
    "wavetable",
    "trumpet",
    "pad",
    "fmsynth",
    "fm6",
    "reese",
    "bass808",
    "donk",
    "noise",
    "hoover",
    "synclead",
    "piano",
    "rhodes",
    "guitar",
    "clavinet",
    "hammond",
    "kazoo",
];
const EFFECTS: &[&str] = &[
    "distortion",
    "saturation",
    "delay",
    "filter",
    "eq",
    "compressor",
    "limiter",
    "gate",
    "bitcrusher",
    "stereo-widener",
    "chorus",
    "flanger",
    "phaser",
    "autopan",
    "reverb",
    "sparkle",
];
const SETTINGS: &[&str] = &[
    "Q",
    "bits",
    "ceiling",
    "damp",
    "depth",
    "drive",
    "high",
    "knee",
    "low",
    "makeup",
    "mid",
    "preDelay",
    "ratio",
    "size",
    "stages",
    "threshold",
    "voices",
    "width",
    "accentAmount",
    "amount",
    "attack",
    "clickDecay",
    "clickLevel",
    "cutoff",
    "decay",
    "endFreq",
    "envDepth",
    "feedback",
    "fit",
    "frequency",
    "gain",
    "glide",
    "keyLock",
    "loop",
    "mix",
    "mode",
    "open",
    "pitchDrop",
    "pitchFall",
    "rate",
    "release",
    "resonance",
    "slideTime",
    "startFreq",
    "sustain",
    "time",
    "tone",
    "type",
    "vibratoDepth",
    "vibratoRate",
    "wave",
    "modRatio",
    "modIndex",
    "unison",
    "detune",
    "toneDecay",
    "noiseDecay",
    "toneNoiseRatio",
    "algorithm",
    "touch",
    "pitchFrom",
    "fixed",
    "level",
    "sound",
    "q",
];
const GROUPS: &[&str] = &[
    "ampAdsr",
    "envelope",
    "filter",
    "filterAdsr",
    "synth",
    "modAdsr",
    "op1",
    "op2",
    "op6",
];
const WORDS: &[&str] = &[
    "sine", "triangle", "square", "sawtooth", "lowpass", "bandpass", "highpass", "soft", "hard",
    "foldback", "bell", "half", "",
];

/// As loud as a file can be, and different on every frame.
static SOUNDS: LazyLock<Sounds> = LazyLock::new(|| {
    let frames = (0_u8..200).map(|n| {
        let loud = if n % 3 == 0 { -1.0 } else { 1.0 };
        [loud, f32::from(n) / 200.0]
    });
    Sounds::from([("noise.wav".to_string(), Ok(Sound::new(frames.collect())))])
});

fn number() -> impl Strategy<Value = f64> {
    prop_oneof![
        4 => 0.0..2.0,
        2 => 0.0..20_000.0,
        1 => select(vec![0.0, -0.0, -1.0, 1e-300, 1e-30, 1e9, 1e300, -1e300, f64::MAX]),
    ]
}

fn setting() -> impl Strategy<Value = Value> {
    prop_oneof![
        6 => number().prop_map(Value::from),
        2 => select(WORDS).prop_map(Value::from),
        1 => any::<bool>().prop_map(Value::from),
        1 => Just(Value::Null),
    ]
}

fn flat_settings() -> impl Strategy<Value = Map<String, Value>> {
    vec((select(SETTINGS), setting()), 0..8).prop_map(|pairs| {
        pairs
            .into_iter()
            .map(|(name, value)| (name.to_string(), value))
            .collect()
    })
}

fn settings() -> impl Strategy<Value = Value> {
    (
        flat_settings(),
        vec((select(GROUPS), flat_settings()), 0..3),
    )
        .prop_map(|(flat, groups)| {
            let groups = groups
                .into_iter()
                .map(|(name, inner)| (name.to_string(), Value::Object(inner)));
            let mut all: Map<String, Value> = flat.into_iter().chain(groups).collect();
            // The one group inside another: how a filter opens.
            let opens = all.get("envelope").cloned();
            if let (Some(Value::Object(filter)), Some(opens)) = (all.get_mut("filter"), opens) {
                filter.insert("adsr".to_string(), opens);
            }
            Value::Object(all)
        })
}

fn note() -> impl Strategy<Value = Value> {
    (
        number(),
        number().prop_filter("above 0", |hz| *hz > 0.0),
        number(),
        any::<bool>(),
        any::<bool>(),
        (number(), -1.0..=1.0, number()),
        prop_oneof![2 => Just(json!({})), 1 => settings()],
    )
        .prop_map(|(beat, frequency, seconds, accent, slide, (level, pan, filter), params)| {
            json!({
                "beat": beat, "frequency": frequency, "seconds": seconds, "accent": accent, "slide": slide,
                "level": level, "pan": pan, "filter": filter, "params": params
            })
        })
}

fn duck() -> impl Strategy<Value = Value> {
    let sources = vec(select(&["track-0", "track-1", "track-2", "gone"][..]), 0..3);
    (sources, 0.0..=1.0, number(), number(), any::<bool>()).prop_map(
        |(sources, amount, attack, release, rises)| {
            json!({ "sources": sources, "amount": amount, "attack": attack, "release": release, "rises": rises })
        },
    )
}

fn movement() -> impl Strategy<Value = Value> {
    let shapes = select(&["sine", "triangle", "square", "sawtooth"][..]);
    let wave = (shapes, 0.0..=1.0, number()).prop_map(
        |(shape, phase, turns)| json!({ "shape": shape, "phase": phase, "turns": turns }),
    );
    let curve = vec(0.0..=1.0, 2..5).prop_map(|points| json!({ "points": points }));
    (
        select(&["level", "pan", "pitch", "filter"][..]),
        (-1e9..1e9, -1e9..1e9),
        prop_oneof![wave, curve],
    )
        .prop_map(|(setting, (low, high), source)| {
            json!({ "setting": setting, "low": low, "high": high, "source": source })
        })
}

fn track() -> impl Strategy<Value = Value> {
    let effect = (select(EFFECTS), settings())
        .prop_map(|(effect, params)| json!({ "effect": effect, "params": params }));
    (
        select(INSTRUMENTS),
        settings(),
        vec(effect, 0..3),
        vec(note(), 0..6),
        (number(), -1.0..=1.0),
        (0.0..=1.0, 0.0..=1.0),
        (
            proptest::option::of(select(&["a", "b"][..])),
            proptest::option::of(duck()),
            vec(movement(), 0..4),
        ),
        (proptest::option::of(0_usize..5), vec((0_usize..5, 0.0..=1.0), 0..6)),
    )
        .prop_map(|(instrument, params, effects, notes, (gain, pan), (from, to), (choke, duck, movement), (out, sends))| {
            let mut track = json!({
                "id": "", "instrument": instrument, "muted": false, "params": params, "effects": effects,
                "notes": notes, "gain": gain, "pan": pan, "fade": { "from": from, "to": to }
            });
            if instrument == "sample" {
                track["params"]["path"] = json!("noise.wav");
            }
            track["movement"] = json!(movement);
            if let Some(duck) = duck {
                track["duck"] = duck;
            }
            // Also to tracks that are no bus, that come before it, or that are not there.
            if let Some(out) = out {
                track["out"] = json!(format!("track-{out}"));
            }
            track["sends"] = sends
                .iter()
                .map(|(to, amount)| json!({ "to": format!("track-{to}"), "amount": amount }))
                .collect();
            if let Some(choke) = choke {
                track["chokeGroup"] = json!(choke);
            }
            track
        })
}

fn plan(number: u64) -> impl Strategy<Value = Value> {
    (vec(track(), 0..5), 300.0..1_000.0, 1_u64..3, any::<i64>()).prop_map(
        move |(mut tracks, bpm, beats, seed)| {
            for (index, track) in tracks.iter_mut().enumerate() {
                track["id"] = json!(format!("track-{index}"));
            }
            json!({ "version": 1, "bar": number, "bpm": bpm, "beatsPerBar": beats, "seed": seed, "tracks": tracks })
        },
    )
}

fn bar(plan: &Value) -> Box<Bar> {
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    prepare(&plan, RATE, &SOUNDS).expect("a playable plan").bar
}

/// Changes to the second bar as soon as it is due, then repeats it.
fn play(first: &Value, second: &Value) -> Vec<[f32; 2]> {
    let start = (Engine::new(bar(first), RATE), Some(bar(second)));
    (0..FRAMES)
        .scan(Some(start), |state, _| {
            let (engine, waiting) = state.take()?;
            let (engine, waiting) = if engine.at_bar_line() && waiting.is_some() {
                (engine.next_bar(waiting).0, None)
            } else {
                (engine, waiting)
            };
            let (frame, engine) = engine.step();
            *state = Some((engine, waiting));
            Some(frame)
        })
        .collect()
}

proptest! {
    #[test]
    fn every_sample_is_a_number_between_minus_one_and_one(first in plan(0), second in plan(1)) {
        let frames = play(&first, &second);
        let bad = frames
            .iter()
            .position(|frame| frame.iter().any(|x| !x.is_finite() || x.abs() > 1.0));
        prop_assert_eq!(bad.map(|place| (place, frames[place])), None);
    }

    #[test]
    fn the_same_bars_always_give_the_same_sound(first in plan(0), second in plan(1)) {
        prop_assert!(play(&first, &second) == play(&first, &second));
    }

    #[test]
    fn a_silent_mix_is_silent(plan in plan(0)) {
        let mut silent = plan;
        for track in silent["tracks"].as_array_mut().expect("tracks") {
            track["gain"] = json!(0);
        }
        prop_assert!(play(&silent, &silent).iter().all(|frame| *frame == [0.0; 2]));
    }
}
