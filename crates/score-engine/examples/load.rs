//! How much of real time the engine needs. Run with `cargo run --release -p score-engine --example load`.
//! Add `-- Mixed 32` for one load and one number of tracks, and `one-core` to leave out the measurement with all cores.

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

use score_engine::{Bar, Engine, Sounds, player, prepare};
use serde_json::json;
use std::time::Instant;

#[path = "shared/edm.rs"]
mod edm;

const SAMPLE_RATE: u32 = 48_000;
const BLOCK: usize = 480;
const BARS: u64 = 16;

#[derive(Clone, Copy, Debug)]
enum Load {
    /// Four kinds of instrument, and every bass moves in all four ways.
    Mixed,
    /// The same, and every track moves in every way it can.
    AllMoving,
    /// Nothing but basses, moving in all four ways.
    Basses,
    /// The first, with every track in one of two groups with a compressor and an equaliser, and sent to a hall.
    Buses,
    /// The first, with a reverb of its own on every track.
    Reverbs,
    /// A chord of four notes on every beat, each track with another instrument.
    Chords,
    /// The shape of a full EDM drop: drums, layered basses, stacked chords, leads and arps, ducked, in groups with shared rooms.
    Edm,
}

const CHORDS: [&str; 9] = [
    "supersaw", "pad", "guitar", "fmsynth", "fm6", "hammond", "trumpet", "rhodes", "subsynth",
];

/// Every track plays on every 16th note at 140 BPM. A load, not music.
fn bar(number: u64, count: usize, load: Load) -> Box<Bar> {
    let tracks: Vec<_> = (0..count)
        .map(|n| {
            let kind = if matches!(load, Load::Basses) { 2 } else { n % 4 };
            let instrument = match load {
                Load::Chords => CHORDS[n % CHORDS.len()],
                _ => ["kick909", "hihat808", "bass-303", "hihat"][kind],
            };
            let effects = json!([
                { "effect": "distortion", "params": { "amount": 0.2 } },
                { "effect": "delay", "params": { "time": 0.375 } }
            ]);
            let effects = match load {
                Load::Chords => json!([]),
                Load::Reverbs => json!([{ "effect": "reverb", "params": {} }]),
                _ if kind == 2 => effects,
                _ => json!([]),
            };
            let grouped = matches!(load, Load::Buses);
            let out = if n % 2 == 0 { "low" } else { "high" };
            let movement: Vec<_> = ["level", "pan", "pitch", "filter"]
                .iter()
                .filter(|_| kind == 2 || matches!(load, Load::AllMoving))
                .map(|setting| json!({ "setting": setting, "low": 0, "high": 1, "source": { "shape": "sine", "phase": 0, "turns": 4 } }))
                .collect();
            let notes: Vec<_> = (0..16)
                .map(|step| match load {
                    Load::Chords => json!({ "beat": step / 4, "frequency": 220 + 55 * (step % 4), "seconds": 0.4 }),
                    _ => json!({ "beat": f64::from(step) / 4.0, "frequency": 110, "seconds": 0.1 }),
                })
                .collect();
            let mut track = json!({ "id": n.to_string(), "instrument": instrument, "muted": false, "params": {}, "effects": effects, "movement": movement, "notes": notes });
            if grouped {
                track["out"] = json!(out);
                track["sends"] = json!([{ "to": "hall", "amount": 0.2 }]);
            }
            track
        })
        .chain(buses(load))
        .collect();
    let plan = json!({ "version": 1, "bar": number, "bpm": 140, "beatsPerBar": 4, "seed": 1, "tracks": tracks });
    let plan = if matches!(load, Load::Edm) {
        edm::plan(number, count, 1.0)
    } else {
        plan
    };
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    prepare(&plan, SAMPLE_RATE, &Sounds::new())
        .expect("a playable plan")
        .bar
}

fn buses(load: Load) -> Vec<serde_json::Value> {
    if !matches!(load, Load::Buses) {
        return vec![];
    }
    let glue = json!([{ "effect": "compressor", "params": {} }, { "effect": "eq", "params": { "low": 2 } }]);
    let hall = json!([{ "effect": "reverb", "params": { "size": 1, "mix": 1 } }]);
    [("low", glue.clone()), ("high", glue), ("hall", hall)]
        .map(|(id, effects)| {
            json!({ "id": id, "instrument": "bus", "muted": false, "params": {}, "effects": effects, "notes": [] })
        })
        .into()
}

fn main() {
    let wanted: Vec<String> = std::env::args().skip(1).collect();
    let is_wanted = |name: String| wanted.is_empty() || wanted.contains(&name);
    let loads = [
        Load::Mixed,
        Load::AllMoving,
        Load::Basses,
        Load::Buses,
        Load::Reverbs,
        Load::Chords,
        Load::Edm,
    ];
    for load in loads
        .into_iter()
        .filter(|load| is_wanted(format!("{load:?}")))
    {
        println!("{load:?}");
        let sizes = [3, 8, 20, 32, 60, 120];
        let one_size = sizes
            .iter()
            .any(|tracks| wanted.contains(&tracks.to_string()));
        for tracks in sizes {
            if !one_size || wanted.contains(&tracks.to_string()) {
                measure(tracks, load, wanted.contains(&"one-core".to_string()));
            }
        }
    }
}

fn measure(tracks: usize, load: Load, only_one_core: bool) {
    let (mut feed, mut player) = player(bar(0, tracks, load), SAMPLE_RATE);
    for number in 1..BARS {
        assert!(feed.send(bar(number, tracks, load)).is_ok());
    }
    let mut buffer = [0.0; BLOCK * 2];
    let one = timed(|| player.fill(&mut buffer, 2));
    if only_one_core {
        println!("{tracks:>2} tracks: one core {one}");
        return;
    }

    let mut engine = Some(Engine::new(bar(0, tracks, load), SAMPLE_RATE));
    let mut frames = [[0.0; 2]; BLOCK];
    let all = timed(|| {
        // Every bar is the same, so the engine can play the first one again.
        engine = engine
            .take()
            .map(|engine| engine.render_on_all_cores(&mut frames));
    });
    println!("{tracks:>2} tracks: one core {one}, all cores {all}");
}

/// Share of real time, and the slowest block.
fn timed(mut play: impl FnMut()) -> String {
    let seconds = BARS as f64 * 4.0 * 60.0 / 140.0;
    let blocks = (seconds * f64::from(SAMPLE_RATE)) as usize / BLOCK;
    let started = Instant::now();
    let slowest = (0..blocks)
        .map(|_| {
            let block = Instant::now();
            play();
            block.elapsed()
        })
        .max()
        .unwrap_or_default();
    format!(
        "{:>5.1}% (slowest 10 ms: {:.2} ms)",
        100.0 * started.elapsed().as_secs_f64() / seconds,
        slowest.as_secs_f64() * 1_000.0
    )
}
