//! All tests of the engine in one program. As one for each file they took longer to build than to run.

#![allow(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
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

mod bars;
mod basic_voices;
mod buses;
mod commands;
mod common;
mod cores;
mod ducking;
mod edm_synths;
mod effects;
mod examples;
mod fm6;
mod instruments;
mod manners;
mod movement;
mod moving_settings;
mod options;
mod properties;
mod rain;
mod real_drums;
mod samples;
mod settings;
mod songs;
mod thesis;
mod timbres;
mod touch;
mod tuning;
mod voices;
