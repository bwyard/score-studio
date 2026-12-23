//! `fuzz` is a workspace of its own, so it has its own lock file, and updating one forgets the other.

#![allow(clippy::expect_used, reason = "a failure here is a failed test")]

use std::collections::BTreeSet;
use std::{fs, path::Path};

/// The exact commit of everything that comes from git.
fn git_sources(lock: &str) -> BTreeSet<String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(lock);
    fs::read_to_string(path)
        .expect("a lock file")
        .lines()
        .filter(|line| line.starts_with("source = \"git+"))
        .map(ToString::to_string)
        .collect()
}

#[test]
fn fuzzing_builds_with_the_same_commits_as_the_engine() {
    let fuzz = git_sources("fuzz/Cargo.lock");
    assert!(!fuzz.is_empty());
    assert!(
        fuzz.is_subset(&git_sources("Cargo.lock")),
        "update fuzz/Cargo.lock too: {fuzz:?}"
    );
}
