//! What the documentation says about options and commands: their defaults, their ranges, and where they change the sound.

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

use crate::common::{SAMPLE_RATE, at, frames, plan, sounds};
use score_engine::{Engine, prepare};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    env, fs,
    num::NonZero,
    rc::Rc,
    thread,
};

/// Tracks to compare.
#[derive(Deserialize)]
#[serde(default, deny_unknown_fields)]
#[derive(Default)]
struct Trials {
    /// Must sound the same.
    same: Vec<[Value; 2]>,
    /// Must sound different.
    different: Vec<[Value; 2]>,
    /// Must not be the very same, as the values at both sides of the end of a range would be if it was too wide.
    moved: Vec<[Value; 2]>,
    /// The first must be far closer to the second than to the two others, a semitone up and down.
    near: Vec<[Value; 4]>,
}

/// An instrument without and with each of some commands.
type Commands = BTreeMap<String, [Value; 2]>;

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

/// How much is left of one sound after taking away another.
fn left(a: &[[f32; 2]], b: &[[f32; 2]]) -> f32 {
    a.iter().zip(b).map(|(a, b)| (a[0] - b[0]).powi(2)).sum()
}

fn is_nearest([a, usual, up, down]: &[Value; 4]) -> Result<bool, String> {
    let [a, usual, up, down] = [play(a)?, play(usual)?, play(up)?, play(down)?];
    Ok(left(&a, &usual) * 10.0 < left(&a, &up).min(left(&a, &down)))
}

fn problems((name, trials): &(&String, &Trials)) -> Vec<String> {
    let Trials {
        same,
        different,
        moved,
        near,
    } = trials;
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
        .filter_map(|pair| wrong(pair, |apart| apart < 1e-4, "no difference"))
        .collect::<Vec<_>>();
    let still = moved
        .iter()
        .filter_map(|pair| wrong(pair, |apart| apart <= 1e-6, "the range is too wide"));
    let far = near.iter().filter_map(|four| match is_nearest(four) {
        Ok(true) => None,
        Ok(false) => Some(format!("{name}: another pitch without one")),
        Err(problem) => Some(format!("{name}: {problem}")),
    });
    let wrong = differ.into_iter().chain(agree).chain(still);
    wrong.chain(far).collect()
}

/// Do something with every item, on all cores.
fn on_all_cores<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> Vec<R> + Sync) -> Vec<R> {
    let cores = thread::available_parallelism().map_or(1, NonZero::get);
    let share = items.len().div_ceil(cores).max(1);
    let work = &work;
    thread::scope(|scope| {
        let threads: Vec<_> = items
            .chunks(share)
            .map(|some| scope.spawn(move || some.iter().flat_map(work).collect::<Vec<_>>()))
            .collect();
        threads
            .into_iter()
            .flat_map(|thread| thread.join().expect("a thread that ends"))
            .collect()
    })
}

/// The commands that change nothing on an instrument.
fn unmoved((name, commands): &(&String, &Commands)) -> Vec<(String, String)> {
    commands
        .iter()
        .filter(|(_, [without, with])| {
            let alone = play(without).expect("an instrument the engine has");
            play(with).map_or(true, |heard| apart(&alone, &heard) < 1e-4)
        })
        .map(|(command, _)| (command.clone(), (*name).clone()))
        .collect()
}

/// The pages say on which instruments a command does nothing. This writes that list with `SCORE_UPDATE=1`.
#[test]
fn every_command_does_nothing_only_where_the_documentation_says() {
    let instruments: BTreeMap<String, Commands> =
        serde_json::from_str(include_str!("../../../../fixtures/instruments.json"))
            .expect("instruments with their commands");
    assert!(instruments.len() > 35, "instruments are missing");
    let instruments: Vec<_> = instruments.iter().collect();
    let found = on_all_cores(&instruments, unmoved).into_iter().fold(
        BTreeMap::<String, Vec<String>>::new(),
        |mut all, (command, name)| {
            all.entry(command).or_default().push(name);
            all
        },
    );
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/unmoved.json");
    if env::var("SCORE_UPDATE").is_ok() {
        let text = serde_json::to_string_pretty(&found).expect("text");
        fs::write(file, text + "\n").expect("a writable file");
    }
    let stored: BTreeMap<String, Vec<String>> =
        serde_json::from_str(&fs::read_to_string(file).expect("a stored file")).expect("a list");
    assert_eq!(found, stored);
}

#[test]
fn every_option_has_the_default_and_the_range_that_the_documentation_says() {
    let options: BTreeMap<String, Trials> =
        serde_json::from_str(include_str!("../../../../fixtures/options.json"))
            .expect("options with their trials");
    assert!(options.len() > 120, "options are missing");
    let options: Vec<_> = options.iter().collect();
    let wrong = on_all_cores(&options, problems);
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
