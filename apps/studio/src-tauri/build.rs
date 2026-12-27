//! Makes the permissions of the window's commands, and reads the settings of the app.

#![forbid(unsafe_code)]

use std::error::Error;
use std::fs;

/// Everything the window can ask for. The window's capability allows each by name.
const COMMANDS: &[&str] = &[
    "play",
    "send",
    "stop",
    "silence",
    "open_song",
    "save_song",
    "new_song",
    "keep_work",
    "last_session",
];

fn main() -> Result<(), Box<dyn Error>> {
    // Tauri wants the built window to be there, also when only the Rust is checked.
    fs::create_dir_all("../dist")?;
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))?;
    Ok(())
}
