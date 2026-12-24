//! Every command in the documentation, given to the engine as its example writes it.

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

use score_engine::{Engine, Skipped, Sounds, prepare};
use serde_json::Value;
use std::{collections::BTreeMap, env, fs, path::PathBuf};

type Ignored = BTreeMap<String, Vec<String>>;

fn fixture(file: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures")
        .join(file)
}

fn stored<T: serde::de::DeserializeOwned>(file: &str) -> T {
    let text = fs::read_to_string(fixture(file)).expect("a stored file");
    serde_json::from_str(&text).expect("JSON of the right shape")
}

/// What the engine leaves out. The sound files that examples name do not exist, which is fine.
fn left_out(plans: &[Value]) -> Vec<String> {
    plans
        .iter()
        .flat_map(|plan| {
            let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
            prepare(&plan, 48_000, &Sounds::new())
                .expect("a playable plan")
                .skipped
        })
        .filter(|skipped| !matches!(skipped, Skipped::Sound { .. }))
        .map(|skipped| skipped.to_string())
        .collect()
}

/// A command that stops reaching the engine, or a setting under a name the engine does not know,
/// changes this list. The documentation says "does nothing yet" for everything on it.
#[test]
fn the_engine_ignores_only_what_the_documentation_says() {
    let commands: BTreeMap<String, Vec<Value>> = stored("commands.json");
    assert!(commands.len() > 100, "the examples are missing");
    let ignored: Ignored = commands
        .iter()
        .map(|(name, plans)| (name.clone(), left_out(plans)))
        .filter(|(_, left_out)| !left_out.is_empty())
        .collect();
    if env::var("SCORE_UPDATE").is_ok() {
        let text = serde_json::to_string_pretty(&ignored).expect("text");
        fs::write(fixture("ignored.json"), text + "\n").expect("a writable file");
    }
    assert_eq!(ignored, stored::<Ignored>("ignored.json"));
}

/// Highest and average level of two bars.
fn levels(plan: &Value) -> [f32; 2] {
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    let bar = prepare(&plan, 48_000, &Sounds::new())
        .expect("a playable plan")
        .bar;
    let start = Engine::new(bar, 48_000);
    let heard: Vec<f32> = (0..192_000)
        .scan(Some(start), |engine, _| {
            let (frame, next) = engine.take()?.step();
            *engine = Some(next);
            Some(frame[0])
        })
        .collect();
    let highest = heard.iter().fold(0.0, |most: f32, x| most.max(x.abs()));
    let average = (heard.iter().map(|x| x * x).sum::<f32>() / heard.len() as f32).sqrt();
    [highest, average].map(|level| 20.0 * level.log10())
}

/// Words for a compressor change the shape of a hit, not how loud the track is.
#[test]
fn punch_stands_out_and_smooth_and_soft_even_out_at_the_same_loudness() {
    let commands: BTreeMap<String, Vec<Value>> = stored("commands.json");
    let effects = |word: &str| {
        let (_, plans) = commands
            .iter()
            .find(|(name, _)| name.rsplit('.').next() == Some(word))
            .expect("an example");
        plans[0]["tracks"][0]["effects"].clone()
    };
    for (instrument, frequency) in [("kick", 50), ("synth", 110)] {
        let levels = |effects: Value| {
            levels(&serde_json::json!({
                "version": 1, "bar": 0, "bpm": 120, "beatsPerBar": 4, "seed": 1,
                "tracks": [{
                    "id": "a", "instrument": instrument, "muted": false, "params": {}, "effects": effects,
                    "gain": 0.3, "notes": [{ "beat": 0, "frequency": frequency }, { "beat": 2, "frequency": frequency }]
                }]
            }))
        };
        let [highest, average] = levels(serde_json::json!([]));
        for word in ["punch", "smooth", "soft"] {
            let [peak, loudness] = levels(effects(word));
            let shape = (peak - loudness) - (highest - average);
            assert!(
                (loudness - average).abs() < 3.5,
                "{instrument}.{word}: {average} dB became {loudness}"
            );
            assert!(
                if word == "punch" {
                    shape > 0.5
                } else {
                    shape < 0.5
                },
                "{instrument}.{word}: {shape} dB"
            );
        }
    }
}
