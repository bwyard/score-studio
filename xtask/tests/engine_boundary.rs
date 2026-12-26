//! The engine is everything in `crates`. It knows nothing of the song language and the app, so that other programs can
//! use it and it can move to a repository of its own.

#![allow(clippy::expect_used, reason = "a failure here is a failed test")]

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

/// Folders that the engine shares with the song language, as data.
const SHARED: &[&str] = &["fixtures", "schema"];

/// Tests that play the example songs. They stay with the songs when the engine moves.
const PLAYS_EXAMPLES: &[&str] = &[
    "crates/score-engine/tests/engine/examples.rs",
    "crates/score-engine/tests/engine/songs.rs",
];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).expect("a text file")
}

fn files(folder: &Path) -> Vec<PathBuf> {
    fs::read_dir(folder)
        .expect("a folder")
        .map(|entry| entry.expect("a readable entry").path())
        .flat_map(|path| {
            if path.is_dir() {
                files(&path)
            } else {
                vec![path]
            }
        })
        .collect()
}

/// Names of the folders in `crates`.
fn engine() -> BTreeSet<String> {
    fs::read_dir(root().join("crates"))
        .expect("the crates")
        .map(|entry| entry.expect("a readable entry").file_name())
        .map(|name| name.into_string().expect("a plain name"))
        .collect()
}

/// Where paths in quotes lead that start by going up: `"../../fixtures/plans"` leads to `fixtures`.
fn ways_out(code: &str) -> Vec<String> {
    code.lines()
        .flat_map(|line| line.split('"').skip(1).step_by(2))
        .filter(|text| text.starts_with("..") || text.starts_with("/.."))
        .filter_map(|text| {
            text.split('/')
                .find(|part| !part.is_empty() && *part != "..")
        })
        .map(ToString::to_string)
        .collect()
}

/// What a `Cargo.toml` depends on that is ours, but neither part of the engine nor of Prime.
fn strangers(manifest: &str, engine: &BTreeSet<String>) -> Vec<String> {
    let table: toml::Table = manifest.parse().expect("a valid Cargo.toml");
    ["dependencies", "dev-dependencies", "build-dependencies"]
        .iter()
        .filter_map(|kind| table.get(*kind)?.as_table())
        .flat_map(toml::Table::iter)
        .filter(|(name, how)| {
            let is_ours = name.starts_with("score") || how.get("path").is_some();
            is_ours && !engine.contains(*name)
        })
        .map(|(name, _)| name.clone())
        .collect()
}

#[test]
fn the_engine_needs_nothing_of_the_song_language_or_the_app() {
    let engine = engine();
    assert!(engine.contains("score-engine"));
    let complaints = files(&root().join("crates"))
        .iter()
        .flat_map(|path| {
            let name = path.strip_prefix(root()).expect("a file of ours");
            let name = name.to_string_lossy().replace('\\', "/");
            let found = if name.ends_with("Cargo.toml") {
                strangers(&read(path), &engine)
            } else if path.extension().is_some_and(|kind| kind == "rs") {
                ways_out(&read(path))
                    .into_iter()
                    .filter(|to| !SHARED.contains(&to.as_str()) && !engine.contains(to))
                    .filter(|to| to != "examples" || !PLAYS_EXAMPLES.contains(&name.as_str()))
                    .collect()
            } else {
                Vec::new()
            };
            found.into_iter().map(move |to| format!("{name}: {to}"))
        })
        .collect::<Vec<_>>();
    assert!(
        complaints.is_empty(),
        "the engine may not use these, see docs/adr/033-the-engine-is-its-own-product.md:\n{}",
        complaints.join("\n")
    );
}

#[test]
fn a_path_out_of_the_engine_is_found() {
    let code = r#"
include_str!("../../../packages/dsl/a.json");
join("../../fixtures/plans");
concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/studio");
let up = "../..";
let inside = "voices/rain.rs";
"#;
    assert_eq!(ways_out(code), ["packages", "fixtures", "apps"]);
}

#[test]
fn a_dependency_on_something_else_of_ours_is_found() {
    let engine = BTreeSet::from(["score-voices".to_owned()]);
    let manifest = r#"
[dependencies]
prime-osc.workspace = true
rayon = "1.10"
score-voices.workspace = true
score-studio.workspace = true

[dev-dependencies]
helper = { path = "../../apps/helper" }
"#;
    assert_eq!(strangers(manifest, &engine), ["score-studio", "helper"]);
}
