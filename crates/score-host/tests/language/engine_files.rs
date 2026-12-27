//! What the song language is made from comes from the engine. The files here are copies.

use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{env, fs};

const COPIES: &[&str] = &[
    "schema/bar-plan.schema.json",
    "schema/settings.json",
    "fixtures/theory.json",
    "fixtures/gains.json",
];

/// The folder of the version of the engine that `Cargo.toml` names.
fn engine() -> PathBuf {
    let found = Command::new(env!("CARGO"))
        .args(["metadata", "--locked", "--format-version", "1"])
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .output()
        .expect("cargo");
    let found: Value = serde_json::from_slice(&found.stdout).expect("a list of packages");
    let manifest = found["packages"]
        .as_array()
        .expect("packages")
        .iter()
        .find(|package| package["name"] == "score-engine")
        .and_then(|package| package["manifest_path"].as_str())
        .expect("the engine");
    Path::new(manifest)
        .ancestors()
        .nth(3)
        .expect("a repository")
        .to_owned()
}

fn read(path: &Path) -> String {
    fs::read_to_string(path)
        .unwrap_or_else(|error| panic!("{}: {error}", path.display()))
        .replace("\r\n", "\n")
}

/// Copy them again with `SCORE_UPDATE=1`, then run `pnpm generate`.
#[test]
fn the_copies_are_those_of_the_engine_that_is_used() {
    let engine = engine();
    let here = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    for file in COPIES {
        let theirs = read(&engine.join(file));
        if env::var("SCORE_UPDATE").is_ok() {
            fs::write(here.join(file), &theirs).expect("a writable file");
        }
        assert!(
            read(&here.join(file)) == theirs,
            "{file} is not from the version of the engine in Cargo.toml"
        );
    }
}
