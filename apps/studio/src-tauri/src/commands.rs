//! What the window can ask for. Each only hands its question on to `score-host`.

#![allow(
    clippy::needless_pass_by_value,
    reason = "Tauri gives a command its arguments by value"
)]

use score_host::{
    EngineEvent, FileError, Files, LastSession, Moment, OpenedSong, Saving, Stage, Where,
};
use serde::Deserialize;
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
///
/// `song` is the number the window gives it, so that later calls can say which song they are about.
#[command(async)]
pub fn open_song(
    window: WebviewWindow,
    files: State<'_, Files>,
    song: u32,
) -> Result<Option<OpenedSong>, Problem> {
    let Some(chosen) = songs(&window).blocking_pick_file() else {
        return Ok(None);
    };
    files
        .open(path_of(chosen)?, song)
        .map(Some)
        .map_err(|error| error.to_string())
}

/// Where the window wants a song to go.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Place {
    /// Its own file.
    Here,
    /// Its own file, over what another program wrote there.
    Over,
    /// A file that somebody is asked for.
    Another,
}

/// Save to the song's file, or ask where when it has none or another is wanted.
#[command(async)]
pub fn save_song(
    window: WebviewWindow,
    files: State<'_, Files>,
    text: String,
    name: String,
    place: Place,
    turn: u32,
) -> Result<Saving, Problem> {
    let place = match place {
        Place::Here if files.has_file() => Where::Here,
        Place::Over => Where::Over,
        _ => {
            let Some(chosen) = songs(&window).set_file_name(name).blocking_save_file() else {
                return Ok(Saving::Cancelled);
            };
            Where::To(path_of(chosen)?)
        }
    };
    match files.save(&text, place, turn) {
        Ok(song) => Ok(Saving::Saved(song)),
        Err(FileError::Changed(_)) => Ok(Saving::Changed),
        Err(error) => Err(error.to_string()),
    }
}

#[command(async)]
pub fn new_song(files: State<'_, Files>, song: u32) -> Result<(), Problem> {
    files.start_new(song).map_err(|error| error.to_string())
}

/// Keep unsaved work for the next time. Without a text there is none.
#[command(async)]
pub fn keep_work(
    files: State<'_, Files>,
    name: String,
    text: Option<String>,
    song: u32,
    turn: u32,
) -> Result<(), Problem> {
    files
        .keep(&name, text, Moment { song, turn })
        .map_err(|error| error.to_string())
}

#[command(async)]
pub fn last_session(files: State<'_, Files>, song: u32) -> Option<LastSession> {
    files.last(song)
}
