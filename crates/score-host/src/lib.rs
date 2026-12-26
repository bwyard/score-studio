//! What the app does outside its window: it plays the bars the window sends, and keeps songs in files.
//!
//! It knows nothing of windows, so everything in it is tested without one.

#![forbid(unsafe_code)]

mod device;
mod files;
mod messages;
mod places;
mod sound;

pub use device::{Device, Opened, Silent, open_silent, open_speakers};
pub use files::{FileError, Files, Where};
pub use messages::{EngineEvent, KeptWork, LastSession, OpenedSong};
pub use sound::Stage;
