//! Settings of an instrument that move by themselves.

use crate::common::{self, SAMPLE_RATE, at, plan, sounds, track};
use score_engine::{Engine, prepare};
use serde_json::{Value, json};

/// The left side of a bar with one long note, and a movement if there is one.
fn play(instrument: &str, params: &Value, movement: &Value) -> Vec<f32> {
    let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 1.8 }]);
    let mut one = track("one", instrument, params.clone(), notes);
    one["movement"] = movement.clone();
    if instrument == "fmsynth" && params.get("cutoff").is_some() {
        one["params"] = json!({});
        one["effects"] = json!([{ "effect": "filter", "params": { "frequency": params["cutoff"], "Q": params["Q"], "moves": true } }]);
    }
    let bar = common::bar(&plan(0, vec![one]));
    let (frames, _) = common::frames(Engine::new(bar, SAMPLE_RATE), at(1.8));
    frames.iter().map(|[left, _]| *left).collect()
}

/// A movement that stays at one height.
fn held(setting: &str, height: f64) -> Value {
    json!([{ "setting": setting, "low": height, "high": height, "source": { "points": [0, 1] } }])
}

fn apart(one: &[f32], other: &[f32]) -> f32 {
    one.iter()
        .zip(other)
        .map(|(a, b)| (a - b).abs())
        .fold(0.0, f32::max)
}

#[test]
fn half_of_a_setting_is_the_setting_halved() {
    let share = |instrument, moving, name: &str| {
        (
            instrument,
            moving,
            json!({ name: 0.8 }),
            json!({ name: 0.4 }),
        )
    };
    for (instrument, setting, whole, half) in [
        (
            "fmsynth",
            "index",
            json!({ "modIndex": 8 }),
            json!({ "modIndex": 4 }),
        ),
        (
            "fm6",
            "index",
            json!({ "modIndex": 8 }),
            json!({ "modIndex": 4 }),
        ),
        (
            "fm6",
            "detune",
            json!({ "op1": { "detune": 40 } }),
            json!({ "op1": { "detune": 20 }, "op3": { "detune": 1.5 }, "op5": { "detune": -2 }, "op6": { "detune": 2 } }),
        ),
        (
            "supersaw",
            "detune",
            json!({ "detune": 40 }),
            json!({ "detune": 20 }),
        ),
        share("stringmachine", "detune", "ensemble"),
        (
            "kickHardstyle",
            "drive",
            json!({ "drive": 8 }),
            json!({ "drive": 4 }),
        ),
        share("bowed", "drive", "pressure"),
        share("blown", "drive", "breath"),
        share("rain", "drive", "density"),
        share("rain", "detune", "spread"),
        (
            "bass-303",
            "resonance",
            json!({ "resonance": 20 }),
            json!({ "resonance": 10 }),
        ),
        (
            "synth",
            "resonance",
            json!({ "filter": { "frequency": 600, "Q": 20 } }),
            json!({ "filter": { "frequency": 600, "Q": 10 } }),
        ),
        (
            "sax",
            "resonance",
            json!({ "filter": { "type": "lowpass", "Q": 20 } }),
            json!({ "filter": { "type": "lowpass", "Q": 10 } }),
        ),
        (
            "sax",
            "resonance",
            json!({ "filter": { "Q": 12 } }),
            json!({ "filter": { "Q": 6 } }),
        ),
        (
            "pad",
            "resonance",
            json!({ "filter": { "Q": 20 } }),
            json!({ "filter": { "Q": 10 } }),
        ),
        (
            "fmsynth",
            "resonance",
            json!({ "cutoff": 600, "Q": 20 }),
            json!({ "cutoff": 600, "Q": 10 }),
        ),
    ] {
        let moved = play(instrument, &whole, &held(setting, 0.5));
        let expected = play(instrument, &half, &json!([]));
        // A movement of the detune is heard from the first sample on, but starts one step late.
        assert!(
            apart(&moved, &expected) < 2e-2,
            "{instrument} {setting}: {}",
            apart(&moved, &expected)
        );
        let still = play(instrument, &whole, &json!([]));
        assert!(apart(&moved, &still) > 5e-2, "{instrument} {setting}");
        assert_eq!(
            play(instrument, &whole, &held(setting, 1.0)),
            still,
            "{instrument} {setting}"
        );
    }
}

#[test]
fn a_band_that_moves_is_as_narrow_as_its_share_of_the_ratio() {
    let band = |q: f64| json!({ "filter": { "type": "bandpass", "frequency": 600, "Q": q } });
    let moved = play("synth", &band(8.0), &held("resonance", 0.5));
    assert!(apart(&moved, &play("synth", &band(4.0), &json!([]))) < 1e-3);
}

#[test]
fn a_band_on_the_whole_track_moves_as_one_in_every_note_does() {
    let of = |q: f64, movement: Value| {
        let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 1.8 }]);
        let mut one = track("one", "fmsynth", json!({}), notes);
        one["movement"] = movement;
        one["effects"] = json!([{ "effect": "filter", "params": { "type": "bandpass", "frequency": 600, "Q": q, "moves": true } }]);
        common::sound(one, 1.8)
    };
    let moved = of(8.0, held("resonance", 0.5));
    assert!(apart(&moved, &of(4.0, json!([]))) < 1e-3);
    assert!(apart(&moved, &of(8.0, json!([]))) > 1e-2);
}

/// The largest step between two samples.
fn step(sound: &[f32]) -> f32 {
    sound
        .windows(2)
        .map(|pair| (pair[0] - pair[1]).abs())
        .fold(0.0, f32::max)
}

fn square(setting: &str) -> Value {
    json!([{ "setting": setting, "low": 0, "high": 1, "source": { "shape": "square", "phase": 0, "turns": 4 } }])
}

/// The sharpest corner in a sound, which is what a click is in one that is smooth by itself.
fn corner(sound: &[f32]) -> f32 {
    sound
        .windows(3)
        .map(|three| (three[0] - 2.0 * three[1] + three[2]).abs())
        .fold(0.0, f32::max)
}

#[test]
fn a_square_wave_does_not_click() {
    for (instrument, setting, params, most) in [
        ("kick808", "drive", json!({ "drive": 3, "decay": 4 }), 0.005),
        (
            "synth",
            "resonance",
            json!({ "wave": "sine", "filter": { "type": "bandpass", "frequency": 220, "Q": 15 } }),
            0.02,
        ),
    ] {
        let [sound, still] =
            [square(setting), json!([])].map(|movement| play(instrument, &params, &movement));
        assert!(apart(&sound, &still) > 0.05, "{instrument} does not move");
        let corner = corner(&sound[at(0.3)..]);
        assert!(corner < most, "{instrument} {setting}: {corner}");
    }
}

#[test]
fn a_reed_with_a_moving_resonance_is_no_louder_than_with_any_that_stays() {
    let of = |q: f64, movement: Value| {
        common::peak(&play("sax", &json!({ "filter": { "Q": q } }), &movement))
    };
    let loudest = [0.1, 0.5, 1.0, 2.0, 5.0, 15.0]
        .map(|q| of(q, json!([])))
        .into_iter()
        .fold(0.0, f32::max);
    for shape in ["sine", "square"] {
        let movement = json!([{ "setting": "resonance", "low": 0, "high": 1, "source": { "shape": shape, "phase": 0, "turns": 4 } }]);
        let moving = of(15.0, movement);
        assert!(moving < 1.2 * loudest, "{shape}: {moving}, {loudest}");
    }
}

#[test]
fn a_bar_that_moves_starts_and_ends_without_a_click() {
    let of = |number: u64, movement: Value| {
        let notes = if number == 0 {
            json!([{ "beat": 0 }])
        } else {
            json!([])
        };
        let mut one = track("one", "kick808", json!({ "drive": 10, "decay": 12 }), notes);
        one["movement"] = movement;
        common::bar(&plan(number, vec![one]))
    };
    let bars = [json!([]), held("drive", 0.1), json!([])];
    let mut engine = Engine::new(of(0, bars[0].clone()), SAMPLE_RATE);
    let mut heard = Vec::new();
    for next in 1..=bars.len() {
        let (frames, played) = common::frames(engine, at(2.0));
        heard.extend(frames.iter().map(|[left, _]| *left));
        let following = bars
            .get(next)
            .map(|movement| of(next as u64, movement.clone()));
        engine = played.next_bar(following).0;
    }
    let loud = |from: f32| common::peak(&heard[at(from)..at(from + 0.1)]);
    assert!(loud(2.1) < 0.8 * loud(1.9), "{} {}", loud(2.1), loud(1.9));
    assert!(loud(4.1) > 1.2 * loud(3.9), "{} {}", loud(4.1), loud(3.9));
    // A sine this deep takes small steps by itself.
    for line in [2.0, 4.0] {
        let near = step(&heard[at(line - 0.01)..at(line + 0.02)]);
        assert!(near < 0.02, "{line}: {near}");
    }
}

#[test]
fn a_setting_moves_without_a_jump() {
    let rising = |setting: &str| json!([{ "setting": setting, "low": 0, "high": 1, "source": { "points": [0, 1] } }]);
    for (instrument, setting, params) in [
        ("fmsynth", "index", json!({ "modIndex": 4, "modRatio": 1 })),
        (
            "kickHardstyle",
            "drive",
            json!({ "drive": 1.5, "decay": 2 }),
        ),
    ] {
        let [moving, still] =
            [rising(setting), json!([])].map(|movement| play(instrument, &params, &movement));
        assert!(apart(&moving, &still) > 0.05, "{instrument} does not move");
        let [moving, still] = [moving, still].map(|sound| step(&sound));
        assert!(moving < 1.1 * still, "{instrument}: {moving}, {still}");
    }
}

#[test]
fn a_little_drive_is_close_to_none_and_as_loud() {
    let loud = |drive: f64| {
        let sound = play("kick808", &json!({ "drive": drive }), &json!([]));
        (sound.iter().map(|x| x * x).sum::<f32>() / 86_400.0).sqrt()
    };
    assert!((loud(0.01) / loud(0.0) - 1.0).abs() < 0.02);
    assert!((loud(0.999) / loud(1.0) - 1.0).abs() < 0.01);
}

#[test]
fn a_movement_that_an_instrument_has_no_use_for_is_named() {
    for (instrument, setting) in [
        ("synth", "index"),
        ("fmsynth", "detune"),
        ("kick909", "drive"),
        ("kick", "resonance"),
    ] {
        let mut one = track("one", instrument, json!({}), json!([]));
        one["movement"] = held(setting, 0.5);
        let plan = serde_json::from_value(plan(0, vec![one])).expect("a plan");
        let skipped = prepare(&plan, SAMPLE_RATE, sounds())
            .expect("a bar")
            .skipped;
        assert_eq!(skipped.len(), 1, "{instrument} {setting}: {skipped:?}");
    }
}

#[test]
fn a_long_note_of_many_waves_follows_its_resonance() {
    let of = |q: f64, movement: Value| {
        let params = json!({ "filter": { "Q": q }, "envelope": { "attack": 0, "sustain": 1 } });
        play("pad", &params, &movement)
    };
    let rising = of(
        20.0,
        json!([{ "setting": "resonance", "low": 0, "high": 1, "source": { "points": [0, 1] } }]),
    );
    let [none, all] = [0.0, 20.0].map(|q| of(q, json!([])));
    let end = at(1.75)..at(1.8);
    let to_all = apart(&rising[end.clone()], &all[end.clone()]);
    let to_none = apart(&rising[end.clone()], &none[end]);
    assert!(to_all < 0.25 * to_none, "{to_all} {to_none}");
}

/// A song that moves the filter means the one behind these. The sounds themselves stay as bright as they were set.
#[test]
fn a_moving_filter_behind_an_instrument_does_not_change_the_instrument_too() {
    let filter =
        |hz: u16| json!([{ "effect": "filter", "params": { "frequency": hz, "moves": true } }]);
    let sweep = json!([{ "setting": "filter", "low": -2, "high": 2, "source": { "shape": "sine", "phase": 0.2, "turns": 3 } }]);
    let play = |tracks: Vec<Value>| -> Vec<f32> {
        let bar = common::bar(&plan(0, tracks));
        let (frames, _) = common::frames(Engine::new(bar, SAMPLE_RATE), at(1.8));
        frames.iter().map(|[left, _]| *left).collect()
    };
    for instrument in [
        "rain",
        "bowed",
        "blown",
        "stringmachine",
        "piano",
        "fmsynth",
    ] {
        let one = |octaves: u8, effects: Value| {
            let notes = json!([{ "beat": 0, "frequency": 880, "seconds": 1.5, "filter": octaves }]);
            let mut one = track("one", instrument, json!({}), notes);
            one["effects"] = effects;
            one
        };
        // The same filter on the bus that the dry sound goes through.
        let mut own = one(0, filter(1_000));
        own["movement"] = sweep.clone();
        let mut dry = one(0, json!([]));
        dry["out"] = json!("behind");
        let mut behind = track("behind", "bus", json!({}), json!([]));
        behind["effects"] = filter(1_000);
        behind["movement"] = sweep.clone();
        // A note with a filter two octaves up.
        let raised = play(vec![one(2, filter(1_000))]);
        for (what, heard, wanted) in [
            ("a sweep", play(vec![own]), play(vec![dry, behind])),
            ("a note", raised, play(vec![one(0, filter(4_000))])),
        ] {
            let loudest = common::peak(&wanted);
            assert!(loudest > 0.01, "{instrument} is silent");
            let most = apart(&heard, &wanted) / loudest;
            assert!(most < 1e-3, "{instrument}: {most} apart in {what}");
        }
    }
}
