//! Every option in the documentation: its default, both ends of its range, and that it changes the sound.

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

mod common;

use common::{SAMPLE_RATE, at, frames, plan, sounds};
use score_engine::{Engine, prepare};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    num::NonZero,
    rc::Rc,
    thread,
};

/// Tracks that must sound the same, and tracks that must not.
#[derive(Deserialize)]
struct Trials {
    same: Vec<[Value; 2]>,
    different: Vec<[Value; 2]>,
}

/// Long enough for a sound file to end.
const SECONDS: f32 = 1.25;

type Heard = Result<Rc<Vec<[f32; 2]>>, String>;

/// How a track starts, or what the engine does not know about it.
fn play(track: &Value) -> Heard {
    let plan = score_plan::read_plan(&plan(0, vec![track.clone()]).to_string())
        .map_err(|problem| problem.to_string())?;
    let prepared = prepare(&plan, SAMPLE_RATE, sounds()).map_err(|problem| problem.to_string())?;
    if let Some(skipped) = prepared.skipped.first() {
        return Err(skipped.to_string());
    }
    let (heard, _) = frames(Engine::new(prepared.bar, SAMPLE_RATE), at(SECONDS));
    Ok(Rc::new(heard))
}

/// The largest difference between two sounds.
fn apart(a: &[[f32; 2]], b: &[[f32; 2]]) -> f32 {
    a.iter()
        .zip(b)
        .flat_map(|(a, b)| [(a[0] - b[0]).abs(), (a[1] - b[1]).abs()])
        .fold(0.0, f32::max)
}

fn problems((name, Trials { same, different }): &(&String, &Trials)) -> Vec<String> {
    let mut known: HashMap<String, Heard> = HashMap::new();
    let mut heard = |track: &Value| {
        known
            .entry(track.to_string())
            .or_insert_with(|| play(track))
            .clone()
    };
    let mut compare = |[a, b]: &[Value; 2]| Ok::<_, String>(apart(&heard(a)?, &heard(b)?));
    let mut wrong = |pair: &[Value; 2], is_wrong: fn(f32) -> bool, what: &str| match compare(pair) {
        Err(problem) => Some(format!("{name}: {problem}")),
        Ok(apart) if is_wrong(apart) => Some(format!(
            "{name}: {what} ({apart}): {} and {}",
            pair[0], pair[1]
        )),
        Ok(_) => None,
    };
    let differ = same
        .iter()
        .filter_map(|pair| wrong(pair, |apart| apart > 1e-6, "not the same"))
        .collect::<Vec<_>>();
    let agree = different
        .iter()
        .filter_map(|pair| wrong(pair, |apart| apart < 1e-4, "no difference"));
    differ.into_iter().chain(agree).collect()
}

#[test]
fn every_option_has_the_default_and_the_range_that_the_documentation_says() {
    let options: BTreeMap<String, Trials> =
        serde_json::from_str(include_str!("../../../fixtures/options.json"))
            .expect("options with their trials");
    assert!(options.len() > 120, "options are missing");
    let options: Vec<_> = options.iter().collect();
    let share = options
        .len()
        .div_ceil(thread::available_parallelism().map_or(1, NonZero::get));
    let wrong: Vec<String> = thread::scope(|scope| {
        let threads: Vec<_> = options
            .chunks(share)
            .map(|some| scope.spawn(move || some.iter().flat_map(problems).collect::<Vec<_>>()))
            .collect();
        threads
            .into_iter()
            .flat_map(|thread| thread.join().expect("a thread that ends"))
            .collect()
    });
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
