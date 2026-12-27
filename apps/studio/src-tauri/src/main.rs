//! The window of Score. The music and the files are in `score-host`, and the screen is in `../src`.

#![forbid(unsafe_code)]
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;

use score_host::{Files, Stage, open_silent, open_speakers};
use std::thread::spawn;
use tauri::webview::PageLoadEvent;
use tauri::{App, Manager, RunEvent};
use tauri_plugin_window_state::StateFlags;

/// Set to `silent`, there is no sound: the engine plays for a device that is made up. For tests, and for a computer
/// without speakers.
const OUTPUT: &str = "SCORE_OUTPUT";

/// What a window gets back when the app starts again.
const WHERE_IT_WAS: StateFlags = StateFlags::SIZE
    .union(StateFlags::POSITION)
    .union(StateFlags::MAXIMIZED)
    .union(StateFlags::FULLSCREEN);

fn stage() -> Stage {
    if std::env::var(OUTPUT).is_ok_and(|output| output == "silent") {
        Stage::new(open_silent)
    } else {
        Stage::new(open_speakers)
    }
}

fn set_up(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(Files::new(app.path().app_local_data_dir()?));
    app.manage(stage());
    let app = app.handle().clone();
    spawn(move || app.state::<Files>().tidy());
    Ok(())
}

fn main() -> tauri::Result<()> {
    let app = tauri::Builder::default()
        // Two windows would write over each other's unsaved work. This has to be the first plugin.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(WHERE_IT_WAS)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::play,
            commands::send,
            commands::stop,
            commands::silence,
            commands::open_song,
            commands::save_song,
            commands::new_song,
            commands::keep_work,
            commands::last_session,
        ])
        .on_page_load(|webview, payload| {
            // A window that is loaded again has forgotten the song, so nobody could stop it.
            if payload.event() == PageLoadEvent::Started
                && let Some(stage) = webview.try_state::<Stage>()
            {
                stage.silence();
            }
        })
        .setup(set_up)
        .build(tauri::generate_context!())?;
    app.run(|app, event| {
        if matches!(event, RunEvent::Exit)
            && let Some(stage) = app.try_state::<Stage>()
        {
            stage.silence();
        }
    });
    Ok(())
}
