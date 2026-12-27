//! Turns bar plans into sound, one sample at a time.
//!
//! [`prepare`] reads a plan ahead of time and may allocate. [`Engine::step`] takes the engine and
//! returns one stereo frame and the next engine, and never allocates. The sound is therefore a
//! function of the bars played and the time.
//!
//! [`player`] connects an engine to an audio device. [`Player::fill`] is the `HARDWARE BOUNDARY`:
//! the only place that writes into memory owned by something else.

#![forbid(unsafe_code)]

mod bar;
mod duck;
mod effects;
mod engine;
mod motion;
mod player;

pub use bar::{Bar, MAX_TRACKS, PrepareError, Prepared, Skipped, TEMPO, prepare, sound_paths};
pub use effects::{EFFECTS, effect_settings};
pub use engine::Engine;
pub use player::{Feed, Played, Player, QUEUED_BARS, player, write_frame};
pub use score_voices::engine::Sounds;
pub use score_voices::{Frame, Sound};
use score_voices::{convert, params};
