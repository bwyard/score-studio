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

use score_engine::{Skipped, Sounds, prepare};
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
