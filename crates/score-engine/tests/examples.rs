//! Every example song has to play in full.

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

use score_engine::{Sounds, prepare};
use serde_json::Value;
use std::{fs, path::PathBuf};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn example_names() -> Vec<String> {
    fs::read_dir(root().join("examples"))
        .expect("examples exists")
        .map(|entry| entry.expect("readable entry").path())
        .filter(|path| path.extension().is_some_and(|kind| kind == "js"))
        .map(|path| path.file_stem().expect("a name").to_string_lossy().into())
        .collect()
}

fn left_out(name: &str) -> Vec<String> {
    let path = root().join(format!("fixtures/plans/{name}.json"));
    let text = fs::read_to_string(&path).unwrap_or_else(|_| panic!("no stored plans for {name}"));
    let plans: Vec<Value> = serde_json::from_str(&text).expect("a list of plans");
    plans
        .iter()
        .flat_map(|plan| {
            let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
            prepare(&plan, 48_000, &Sounds::new())
                .expect("a playable plan")
                .skipped
        })
        .map(|skipped| skipped.to_string())
        .collect()
}

#[test]
fn every_example_plays_in_full() {
    let names = example_names();
    assert!(names.len() >= 10);
    for name in names {
        assert_eq!(left_out(&name), Vec::<String>::new(), "{name}");
    }
}
