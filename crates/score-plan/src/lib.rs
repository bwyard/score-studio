//! `BarPlan`: everything the engine needs to play one bar of a song.
//!
//! The types are generated from `schema/bar-plan.schema.json`, the same file the TypeScript types
//! come from. They check names and shapes but not number ranges, so the engine must still guard
//! against values such as a negative beat.
//!
//! Reading a plan allocates, so it must happen before the plan reaches the audio thread.

#![forbid(unsafe_code)]

use thiserror::Error;

mod generated {
    #![allow(
        missing_docs,
        clippy::all,
        clippy::pedantic,
        reason = "generated from the schema"
    )]
    typify::import_types!(schema = "../../schema/bar-plan.schema.json");
}

/// Cargo does not see that the macro reads this file, and would keep the old types after a change.
const _: &str = include_str!("../../../schema/bar-plan.schema.json");

pub use generated::{
    BarPlan, Curve, Duck as DuckPlan, EffectPlan, Fade, Movement as MovementPlan, MovementSetting,
    MovementSource, NotePlan, TrackPlan, Wave, WaveShape,
};

/// The format version this engine plays.
pub const PLAN_VERSION: u64 = 1;

/// Why a plan could not be read.
#[derive(Debug, Error)]
pub enum PlanError {
    /// The text does not have the shape of a plan.
    #[error("not a bar plan: {0}")]
    Shape(#[source] serde_json::Error),
    /// The plan was written for another version of the engine.
    #[error("bar plan version {0}, but this engine plays version {PLAN_VERSION}")]
    Version(u64),
}

/// Read a plan written by the resolver.
///
/// # Errors
/// When the text is not a plan, or was written for another version of the engine.
pub fn read_plan(json: &str) -> Result<BarPlan, PlanError> {
    let plan: BarPlan = serde_json::from_str(json).map_err(PlanError::Shape)?;
    let version = u64::from(plan.version);
    if version == PLAN_VERSION {
        Ok(plan)
    } else {
        Err(PlanError::Version(version))
    }
}
