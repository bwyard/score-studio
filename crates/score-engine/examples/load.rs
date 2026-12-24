//! How much of real time the engine needs. Run with `cargo run --release -p score-engine --example load`.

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

use score_engine::{Bar, Sounds, player, prepare};
use serde_json::json;
use std::time::Instant;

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
}

/// Every track plays on every 16th note at 140 BPM. A load, not music.
fn bar(number: u64, tracks: usize, load: Load) -> Box<Bar> {
    let tracks: Vec<_> = (0..tracks)
        .map(|n| {
            let kind = if matches!(load, Load::Basses) { 2 } else { n % 4 };
            let instrument = ["kick909", "hihat808", "bass-303", "hihat"][kind];
            let effects = json!([
                { "effect": "distortion", "params": { "amount": 0.2 } },
                { "effect": "delay", "params": { "time": 0.375 } }
            ]);
            let effects = if kind == 2 { effects } else { json!([]) };
            let movement: Vec<_> = ["level", "pan", "pitch", "filter"]
                .iter()
                .filter(|_| kind == 2 || matches!(load, Load::AllMoving))
                .map(|setting| json!({ "setting": setting, "low": 0, "high": 1, "source": { "shape": "sine", "phase": 0, "turns": 4 } }))
                .collect();
            let notes: Vec<_> = (0..16)
                .map(|step| json!({ "beat": f64::from(step) / 4.0, "frequency": 110, "seconds": 0.1 }))
                .collect();
            json!({ "id": n.to_string(), "instrument": instrument, "muted": false, "params": {}, "effects": effects, "movement": movement, "notes": notes })
        })
        .collect();
    let plan = json!({ "version": 1, "bar": number, "bpm": 140, "beatsPerBar": 4, "seed": 1, "tracks": tracks });
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    prepare(&plan, SAMPLE_RATE, &Sounds::new())
        .expect("a playable plan")
        .bar
}

fn main() {
    for load in [Load::Mixed, Load::AllMoving, Load::Basses] {
        println!("{load:?}");
        for tracks in [3, 8, 20, 32, 64] {
            measure(tracks, load);
        }
    }
}

fn measure(tracks: usize, load: Load) {
    let (mut feed, mut player) = player(bar(0, tracks, load), SAMPLE_RATE);
    for number in 1..BARS {
        assert!(feed.send(bar(number, tracks, load)).is_ok());
    }
    let seconds = BARS as f64 * 4.0 * 60.0 / 140.0;
    let blocks = (seconds * f64::from(SAMPLE_RATE)) as usize / BLOCK;
    let mut buffer = [0.0; BLOCK * 2];
    let started = Instant::now();
    let slowest = (0..blocks)
        .map(|_| {
            let block = Instant::now();
            player.fill(&mut buffer, 2);
            block.elapsed()
        })
        .max()
        .unwrap_or_default();
    println!(
        "{tracks:>2} tracks: {:>5.1}% of real time, slowest 10 ms block {:.2} ms",
        100.0 * started.elapsed().as_secs_f64() / seconds,
        slowest.as_secs_f64() * 1_000.0
    );
}
