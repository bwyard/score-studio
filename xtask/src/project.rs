//! What differs between projects made from the template: which crates get mutation and semver checks,
//! and which ignored integration tests need real hardware.

pub const MUTATION_PACKAGES: &[&str] = &[
    "score-effects",
    "score-engine",
    "score-plan",
    "score-theory",
    "score-voices",
];

pub const SEMVER_PACKAGES: &[&str] = &[];

/// `(package, integration test)` pairs whose `#[ignore]` tests need real hardware; run by `cargo xtask hw-test`.
pub const HARDWARE_TESTS: &[(&str, &str)] = &[];
