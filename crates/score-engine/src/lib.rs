//! Turns bar plans into sound, one sample at a time.
//!
//! [`prepare`] reads a plan ahead of time and may allocate. [`Engine::step`] takes the engine and
//! returns one stereo frame and the next engine, and never allocates. The sound is therefore a
//! function of the bars played and the time.
//!
//! [`player`] connects an engine to an audio device. [`Player::fill`] is the `HARDWARE BOUNDARY`:
//! the only place that writes into memory owned by something else.

mod bar;
mod effects;
mod engine;
mod params;
mod player;
mod voices;

pub use bar::{prepare, Bar, PrepareError, Prepared, Skipped, MAX_TRACKS};
pub use engine::Engine;
pub use player::{player, Feed, Played, Player, QUEUED_BARS};
