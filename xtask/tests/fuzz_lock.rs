//! `fuzz` is a workspace of its own, so it has its own lock file, and updating one forgets the other.

#![allow(clippy::expect_used, reason = "a failure here is a failed test")]

use std::collections::BTreeSet;
use std::{fs, path::Path};

/// Name, version and checksum of every Prime crate, which decide how things sound.
fn prime_crates(lock: &str) -> BTreeSet<String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(lock);
    fs::read_to_string(path)
        .expect("a lock file")
        .replace("\r\n", "\n")
        .split("[[package]]\n")
        .filter(|package| package.starts_with("name = \"prime-"))
        .map(|package| package.lines().take(4).collect::<Vec<_>>().join(", "))
        .collect()
}

#[test]
fn fuzzing_builds_with_the_same_prime_as_the_engine() {
    let fuzz = prime_crates("fuzz/Cargo.lock");
    assert!(!fuzz.is_empty());
    assert_eq!(
        fuzz,
        prime_crates("Cargo.lock"),
        "update fuzz/Cargo.lock too"
    );
}
