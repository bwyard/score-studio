#![allow(dead_code)]

use score_engine::{Bar, Engine, Frame, Sound, Sounds, prepare};
use serde_json::{Value, json};
use std::sync::LazyLock;

pub const SAMPLE_RATE: u32 = 48_000;

pub fn track(id: &str, instrument: &str, params: Value, notes: Value) -> Value {
    json!({ "id": id, "instrument": instrument, "muted": false, "gain": 1.0, "params": params, "effects": [], "notes": notes })
}

/// One bar of 4 beats at 120 BPM, so a beat is half a second.
pub fn plan(bar: u64, tracks: Vec<Value>) -> Value {
    json!({ "version": 1, "bar": bar, "bpm": 120, "beatsPerBar": 4, "seed": 7, "tracks": tracks })
}

/// A test tone in `tone.wav`, higher on the right.
pub fn sounds() -> &'static Sounds {
    static SOUNDS: LazyLock<Sounds> = LazyLock::new(|| {
        let side = |n: u16, hz: f32| {
            (f32::from(n) * hz * std::f32::consts::TAU / SAMPLE_RATE as f32).sin() * 0.5
        };
        let tone = (0..24_000).map(|n| [side(n, 200.0), side(n, 300.0)]);
        Sounds::from([("tone.wav".to_string(), Ok(Sound::new(tone.collect())))])
    });
    &SOUNDS
}

/// More than any bar here lasts.
const MOST: usize = 60 * SAMPLE_RATE as usize;

/// Play up to the next bar line, in blocks of at most the sizes given. An engine that never gets there fails, before it
/// fills the memory.
pub fn play_bar(
    engine: Engine,
    mut sizes: impl FnMut() -> usize,
    render: impl Fn(Engine, &mut [Frame]) -> Engine,
) -> (Vec<Frame>, Engine) {
    let mut engine = engine;
    let mut heard = Vec::new();
    while heard.is_empty() || !engine.at_bar_line() {
        let mut block = vec![[9.0; 2]; engine.until_bar_line(sizes())];
        assert!(
            !block.is_empty() && heard.len() < MOST,
            "the bar never ends"
        );
        engine = render(engine, &mut block);
        heard.append(&mut block);
    }
    (heard, engine)
}

pub fn bar(plan: &Value) -> Box<Bar> {
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    let prepared = prepare(&plan, SAMPLE_RATE, sounds()).expect("a playable plan");
    assert_eq!(prepared.skipped, []);
    prepared.bar
}

/// A sound file as a record, and one that follows the tempo.
fn samples(number: u64) -> [Value; 2] {
    let is_odd = number % 2 == 1;
    [
        track(
            "sample",
            "sample",
            json!({ "path": "tone.wav", "rate": 1.3, "loop": is_odd }),
            json!([{ "beat": 0 }, { "beat": 2 }]),
        ),
        track(
            "stretched",
            "sample",
            json!({ "path": "tone.wav", "fit": 0.4, "loop": !is_odd }),
            json!([{ "beat": 0 }, { "beat": 1.5, "pitch": 3, "params": { "loop": is_odd } }]),
        ),
    ]
}

/// The same notes with settings of their own, others in every bar.
fn own(notes: &Value, number: u64) -> Value {
    let mut notes = notes.clone();
    notes[1]["params"] = json!({ "modIndex": 1 + number % 9, "envelope": { "release": 0.3 } });
    notes[2]["params"] = json!({ "modRatio": 2, "glide": 0.1 });
    notes
}

/// A test signal that uses every voice and effect. Not music.
pub fn everything(number: u64) -> Value {
    let beats = json!([{ "beat": 0 }, { "beat": 1 }, { "beat": 2 }, { "beat": 3 }]);
    let bass = json!([
        { "beat": 0.1, "frequency": 110, "seconds": 0.2, "slide": true },
        { "beat": 1.1, "frequency": 220, "seconds": 0.2, "accent": true, "level": 0.6, "pan": 0.4, "filter": 1 },
        { "beat": 3.3, "frequency": 110, "seconds": 0.2, "slide": true }
    ]);
    let drone = track(
        "drone",
        "theremin",
        json!({}),
        json!([{ "beat": 0, "frequency": 330, "seconds": 2, "slide": true }]),
    );
    let mut synth = track(
        "synth",
        "synth",
        json!({ "filter": { "Q": 6 } }),
        bass.clone(),
    );
    synth["movement"] = json!([
        { "setting": "level", "low": 0.2, "high": 1, "source": { "shape": "triangle", "phase": 0.3, "turns": 1.5 + number as f64 } },
        { "setting": "pan", "low": -1, "high": 1, "source": { "shape": "sine", "phase": 0, "turns": 0.5 } },
        { "setting": "pitch", "low": -1, "high": 1, "source": { "points": vec![0.5; 2 + number as usize % 5] } },
        { "setting": "filter", "low": -2, "high": 2, "source": { "shape": "square", "phase": 0, "turns": 4 } }
    ]);
    // Settings that change from bar to bar, some needing more memory.
    synth["effects"] = json!([
        { "effect": "distortion", "params": { "amount": 0.2 } },
        { "effect": "delay", "params": { "time": 0.2 + 0.3 * number as f64, "feedback": 0.5 } },
        { "effect": "chorus", "params": { "voices": 2 + number % 3 } },
        { "effect": "filter", "params": { "frequency": 2_000, "moves": true } }
    ]);
    synth["sends"] = json!([{ "to": "space", "amount": 0.3 }]);
    // Ducks under two tracks, by another amount in every bar.
    let mut ducked = track("bass", "bass-303", json!({}), bass.clone());
    ducked["duck"] = json!({
        "sources": ["kick", "snare"], "amount": 0.3 + 0.2 * (number % 3) as f64, "attack": 0.003, "release": 0.3,
        "rises": number % 4 == 3
    });
    ducked["effects"] = json!([
        { "effect": "bitcrusher", "params": { "bits": 8 } },
        { "effect": "phaser", "params": {} },
        { "effect": "gate", "params": {} }
    ]);
    let mut sax = track("sax", "sax", json!({}), bass.clone());
    sax["effects"] = json!([
        { "effect": "flanger", "params": {} },
        { "effect": "autopan", "params": {} },
        { "effect": "stereo-widener", "params": { "width": 1.6 } }
    ]);
    let mut kick = track("kick", "kick909", json!({}), beats.clone());
    kick["out"] = json!("drums");
    // Buses that come, go and change their size.
    let mut drums = track("drums", "bus", json!({}), json!([]));
    drums["effects"] = json!([
        { "effect": "eq", "params": { "low": 3, "high": -2 } },
        { "effect": "compressor", "params": { "makeup": 2 } },
        { "effect": "limiter", "params": {} }
    ]);
    drums["sends"] = json!([{ "to": "space", "amount": 0.1 * (number % 3) as f64 }]);
    let mut space = track("space", "bus", json!({}), json!([]));
    space["effects"] =
        json!([{ "effect": "reverb", "params": { "size": 0.2 * (number % 5) as f64, "mix": 1 } }]);
    let [sample, stretched] = samples(number);
    plan(
        number,
        vec![
            kick,
            track("hat", "hihat808", json!({ "decay": 0.7 }), beats),
            ducked,
            track("body", "kick", json!({}), json!([{ "beat": 2.5 }])),
            track(
                "snare",
                "snare",
                json!({}),
                json!([{ "beat": 1 }, { "beat": 3 }]),
            ),
            track("noise", "hihat", json!({}), json!([{ "beat": 0.5 }])),
            sax,
            sample,
            stretched,
            drone,
            synth,
            track("kick808", "kick808", json!({}), json!([{ "beat": 0 }])),
            track("snare909", "snare909", json!({}), json!([{ "beat": 1 }])),
            track("clap", "clap909", json!({}), json!([{ "beat": 3 }])),
            track(
                "cowbell",
                "cowbell808",
                json!({}),
                json!([{ "beat": 2.75 }]),
            ),
            track("stack", "wobble", json!({}), bass.clone()),
            track("morph", "wavetable", json!({}), bass.clone()),
            track("fm", "dx7-lead", json!({}), own(&bass, number)),
            track("string", "guitar", json!({}), bass.clone()),
            track("organ", "hammond", json!({}), bass),
            drums,
            space,
        ],
    )
}

pub fn frames(engine: Engine, count: usize) -> (Vec<[f32; 2]>, Engine) {
    let mut frames = vec![[0.0; 2]; count];
    let engine = engine.render(&mut frames);
    (frames, engine)
}

/// Left channel of one bar, before the overall level and limiting.
pub fn sound(track: Value, seconds: f32) -> Vec<f32> {
    let engine = Engine::new(bar(&plan(0, vec![track])), SAMPLE_RATE);
    let count = (seconds * SAMPLE_RATE as f32) as usize;
    frames(engine, count)
        .0
        .iter()
        .map(|frame| frame[0])
        .collect()
}

pub fn peak(signal: &[f32]) -> f32 {
    signal.iter().fold(0.0, |peak, x| peak.max(x.abs()))
}

pub fn at(seconds: f32) -> usize {
    (seconds * SAMPLE_RATE as f32) as usize
}

/// Level of one frequency.
pub fn level(signal: &[f32], hz: f32) -> f64 {
    let (re, im) = signal
        .iter()
        .enumerate()
        .fold((0.0, 0.0), |(re, im), (n, &x)| {
            let angle = std::f64::consts::TAU * f64::from(hz) * n as f64 / f64::from(SAMPLE_RATE);
            (
                re + f64::from(x) * angle.cos(),
                im + f64::from(x) * angle.sin(),
            )
        });
    2.0 * re.hypot(im) / signal.len() as f64
}

/// The strongest whole-number frequency in a range.
pub fn strongest(signal: &[f32], range: std::ops::Range<u32>) -> u32 {
    range
        .max_by(|&a, &b| level(signal, a as f32).total_cmp(&level(signal, b as f32)))
        .expect("a range with frequencies")
}
