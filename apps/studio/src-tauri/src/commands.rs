//! What the window can ask for. Each only hands its question on to `score-host`.

#![allow(
    clippy::needless_pass_by_value,
    reason = "Tauri gives a command its arguments by value"
)]

use score_host::{EngineEvent, Files, LastSession, OpenedSong, Stage, Where};
use std::path::PathBuf;
use tauri::ipc::Channel;
use tauri::{State, WebviewWindow, command};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

/// A sentence to show.
type Problem = String;

#[command]
pub fn play(stage: State<'_, Stage>, take: u32, lines: Vec<String>, events: Channel<EngineEvent>) {
    stage.play(take, lines, move |event| {
        // The window may be closing.
        let _ = events.send(event);
    });
}

#[command]
pub fn send(stage: State<'_, Stage>, take: u32, lines: Vec<String>) {
    stage.send(take, lines);
}

#[command]
pub fn stop(stage: State<'_, Stage>) {
    stage.stop();
}

#[command]
pub fn silence(stage: State<'_, Stage>) {
    stage.silence();
}

fn songs(window: &WebviewWindow) -> FileDialogBuilder<tauri::Wry> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .add_filter("Songs", &["js", "mjs"])
}

fn path_of(chosen: tauri_plugin_dialog::FilePath) -> Result<PathBuf, Problem> {
    chosen
        .into_path()
        .map_err(|_| "That is not a file on this computer.".into())
}

/// Ask for a file and open it. `None` when somebody changed their mind.
#[command(async)]
pub fn open_song(
    window: WebviewWindow,
    files: State<'_, Files>,
) -> Result<Option<OpenedSong>, Problem> {
    let Some(chosen) = songs(&window).blocking_pick_file() else {
        return Ok(None);
    };
    files
        .open(path_of(chosen)?)
        .map(Some)
        .map_err(|error| error.to_string())
}

/// Save to the song's file, or ask where when it has none or `another` is wanted.
#[command(async)]
pub fn save_song(
    window: WebviewWindow,
    files: State<'_, Files>,
    text: String,
    name: String,
    another: bool,
) -> Result<Option<OpenedSong>, Problem> {
    let place = if files.has_file() && !another {
        Where::Here
    } else {
        let Some(chosen) = songs(&window).set_file_name(name).blocking_save_file() else {
            return Ok(None);
        };
        Where::To(path_of(chosen)?)
    };
    files
        .save(&text, place)
        .map(Some)
        .map_err(|error| error.to_string())
}

#[command(async)]
pub fn new_song(files: State<'_, Files>) -> Result<(), Problem> {
    files.start_new().map_err(|error| error.to_string())
}

/// Keep unsaved work for the next time. Without a text there is none.
#[command(async)]
pub fn keep_work(
    files: State<'_, Files>,
    name: String,
    text: Option<String>,
) -> Result<(), Problem> {
    files.keep(&name, text).map_err(|error| error.to_string())
}

#[command(async)]
pub fn last_session(files: State<'_, Files>) -> Option<LastSession> {
    files.last()
}
