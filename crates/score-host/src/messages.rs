//! What crosses the border to the window. The types come from the same schema as those of the window.

mod generated {
    #![allow(
        missing_docs,
        clippy::all,
        clippy::pedantic,
        reason = "generated from the schema"
    )]
    typify::import_types!(schema = "../../schema/studio-engine.schema.json");
}

/// Cargo does not see that the macro reads this file, and would keep the old types after a change.
const _: &str = include_str!("../../../schema/studio-engine.schema.json");

pub use generated::{EngineEvent, KeptWork, LastSession, OpenedSong, Saving};
