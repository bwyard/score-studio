//! The instruments of Score, one note at a time.
//!
//! [`Instrument::named`] sets one up and may allocate, [`Instrument::names`] lists them, and [`Instrument::settings`]
//! what can be set. [`LiveNote`] plays one: start, turn, release. [`LiveNotes`] plays many by their keys. The engine plays
//! the same voices, at times it knows ahead.
//!
//! Full level is 1. One note can pass it: a bass-303 gets to 1.6 as usual, a rimshot to 1.5, and none to more than 2.2.
//! Notes add up, so 24 that start together can reach about 20. [`LiveNotes`] holds its sum
//! back to the 2.2 of one note, which is still too much for the speakers. So turn every sum down, or limit it to 1.

#![forbid(unsafe_code)]

#[doc(hidden)]
pub mod convert;
mod hits;
mod instrument;
mod live;
mod motion;
#[doc(hidden)]
pub mod params;
mod sound;
mod stretch;
mod voices;

pub use instrument::{Instrument, Setting, Unknown};
pub use live::{Key, Knobs, LiveNote, LiveNotes};
pub use params::{Accepts, Listed, Unit, Usual};
pub use sound::{Frame, Sound};

/// What only the engine needs, to start the same voices at times it knows ahead.
#[doc(hidden)]
pub mod engine {
    pub use crate::motion::Motion;
    pub use crate::sound::Sounds;
    pub use crate::voices::{Instrument, MOST_NOTES, Missing, Note, Voice, louder};
}
