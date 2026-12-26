//! The instruments of Score, one note at a time.
//!
//! [`Instrument::named`] sets one up and may allocate. [`LiveNote`] plays it: start, turn, release. The engine starts the
//! same voices with [`Instrument::start`], at times it knows ahead.

#![forbid(unsafe_code)]

pub mod convert;
mod hits;
mod live;
mod motion;
/// Settings as a song writes them.
pub mod params;
mod sound;
mod stretch;
mod voices;

pub use live::{Key, Knobs, LiveNote, Setting, Unknown};
pub use motion::Motion;
pub use sound::{Frame, Sound, Sounds};
pub use voices::{Instrument, MOST_NOTES, Missing, Note, Voice, louder};
