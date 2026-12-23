//! Reading every plan the resolver wrote, and refusing broken ones.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]

use score_plan::{BarPlan, PLAN_VERSION, PlanError, read_plan};
use serde_json::{Value, json};
use std::{fs, path::PathBuf};

fn stored_plans() -> Vec<(String, Vec<Value>)> {
    let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/plans");
    fs::read_dir(folder)
        .expect("fixtures/plans exists")
        .map(|entry| entry.expect("readable entry").path())
        .map(|path| {
            let text = fs::read_to_string(&path).expect("readable plan");
            (
                path.display().to_string(),
                serde_json::from_str(&text).expect("a list of plans"),
            )
        })
        .collect()
}

/// JSON has one number type and Rust has two, so `1` and `1.0` count as equal.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, a)| b.get(key).is_some_and(|b| same(a, b)))
        }
        _ => a == b,
    }
}

fn minimal() -> Value {
    json!({ "version": 1, "bar": 0, "bpm": 120, "beatsPerBar": 4, "seed": 1, "tracks": [] })
}

#[test]
fn reads_every_plan_the_resolver_writes_without_losing_anything() {
    let songs = stored_plans();
    assert_ne!(songs.len(), 0);
    for (name, plans) in songs {
        for plan in plans {
            let read: BarPlan =
                read_plan(&plan.to_string()).unwrap_or_else(|error| panic!("{name}: {error}"));
            assert!(
                same(&serde_json::to_value(&read).expect("plain data"), &plan),
                "{name}"
            );
        }
    }
}

#[test]
fn refuses_fields_it_does_not_know() {
    let mut plan = minimal();
    assert!(read_plan(&plan.to_string()).is_ok());
    plan["swing"] = json!(0.5);
    assert!(matches!(
        read_plan(&plan.to_string()),
        Err(PlanError::Shape(_))
    ));
}

#[test]
fn refuses_other_versions() {
    let mut plan = minimal();
    plan["version"] = json!(2);
    let error = read_plan(&plan.to_string()).expect_err("version 2 is unknown");
    assert!(matches!(error, PlanError::Version(2)));
    assert_eq!(
        error.to_string(),
        "bar plan version 2, but this engine plays version 1"
    );
}

#[test]
fn plays_the_version_the_schema_describes() {
    let schema: Value = serde_json::from_str(include_str!("../../../schema/bar-plan.schema.json"))
        .expect("valid schema");
    assert_eq!(
        schema["properties"]["version"]["maximum"],
        json!(PLAN_VERSION)
    );
}
