//! `BarPlan`: everything the engine needs to play one bar of a song.
//!
//! The types are generated from `schema/bar-plan.schema.json`, the same file the TypeScript types
//! come from. They check names and shapes but not number ranges, so the engine must still guard
//! against values such as a negative beat.
//!
//! Reading a plan allocates, so it must happen before the plan reaches the audio thread.

use std::fmt;

mod generated {
    #![allow(clippy::all)]
    typify::import_types!(schema = "../../schema/bar-plan.schema.json");
}

pub use generated::{BarPlan, EffectPlan, Fade, NotePlan, TrackPlan};

/// The format version this engine plays.
pub const PLAN_VERSION: u64 = 1;

/// Why a plan could not be read.
#[derive(Debug)]
pub enum PlanError {
    /// The text does not have the shape of a plan.
    Shape(serde_json::Error),
    /// The plan was written for another version of the engine.
    Version(u64),
}

impl fmt::Display for PlanError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Shape(error) => write!(f, "not a bar plan: {error}"),
            Self::Version(found) => {
                write!(
                    f,
                    "bar plan version {found}, but this engine plays version {PLAN_VERSION}"
                )
            }
        }
    }
}

impl std::error::Error for PlanError {}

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
