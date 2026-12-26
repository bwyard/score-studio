//! Plays through a made-up device that runs faster than real time.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]

use score_device::{Failure, Output, conduct};
use score_engine::{Player, Sound};
use std::io::Cursor;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{JoinHandle, sleep, spawn};
use std::time::Duration;

const RATE: u32 = 8_000;

struct Device {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Output for Device {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        Ok(Vec::new())
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            thread.join().unwrap();
        }
    }
}

/// Waits a moment, so every line has been read before the first bar line.
#[expect(clippy::unnecessary_wraps, reason = "a real device can fail to start")]
fn device(mut player: Player) -> Result<Device, Failure> {
    let stop = Arc::new(AtomicBool::new(false));
    let stopped = Arc::clone(&stop);
    let thread = spawn(move || {
        sleep(Duration::from_millis(300));
        let mut block = [0.0; 256];
        while !stopped.load(Ordering::Relaxed) {
            player.fill(&mut block, 1);
            sleep(Duration::from_micros(100));
        }
    });
    Ok(Device {
        stop,
        thread: Some(thread),
    })
}

fn plan(bar: u64, params: &str) -> String {
    format!(
        r#"{{"version":1,"bar":{bar},"bpm":600,"beatsPerBar":4,"seed":1,"tracks":[{{"id":"kick-1","instrument":"kick909","muted":false,"params":{params},"effects":[],"notes":[{{"beat":0}}]}}]}}"#
    )
}

fn play(lines: &[String]) -> (Result<(), Failure>, String, String) {
    play_with(lines, |_, _| Err("no files here".to_string()))
}

fn play_with(
    lines: &[String],
    load: impl FnMut(&str, u32) -> Result<Sound, String>,
) -> (Result<(), Failure>, String, String) {
    let (mut bar_lines, mut problems) = (Vec::new(), Vec::new());
    let input = Cursor::new(lines.join("\n"));
    let result = conduct(input, &mut bar_lines, &mut problems, RATE, load, device);
    let text = |bytes| String::from_utf8(bytes).unwrap();
    (result.map(drop), text(bar_lines), text(problems))
}

#[test]
fn plays_every_bar_rings_out_and_stops() {
    let (result, bar_lines, problems) = play(&[plan(0, "{}"), plan(1, "{}"), plan(2, "{}")]);
    result.unwrap();
    // A bar lasts 0.4 s, which is 3200 samples.
    let expected =
        [(1, false, 1), (2, false, 2), (3, false, 3), (4, true, 3)].map(|(bar, repeated, line)| {
            let sample = bar * 3_200;
            format!(
                "{{\"bar\":{bar},\"repeated\":{repeated},\"line\":{line},\"sample\":{sample}}}\n"
            )
        });
    assert!(bar_lines.starts_with(&expected.concat()), "{bar_lines}");
    assert_eq!(problems, "");
}

#[test]
fn keeps_playing_after_a_bar_it_cannot_read() {
    let bad = plan(2, "{}").replace("600", "\"600\"");
    let too_fast = plan(2, "{}").replace("600", "60000");
    let (result, bar_lines, problems) = play(&[
        plan(0, "{}"),
        plan(1, "{}"),
        bad.clone(),
        bad,
        too_fast,
        plan(2, "{}"),
    ]);
    result.unwrap();
    assert!(
        bar_lines.contains(r#"{"bar":2,"repeated":false,"#),
        "{bar_lines}"
    );
    // Lines that cannot be played are counted too.
    assert!(bar_lines.contains(r#""line":5,"#), "{bar_lines}");
    assert_eq!(problems.lines().count(), 2, "each problem once: {problems}");
    assert!(
        problems
            .lines()
            .all(|line| line.starts_with("Bar not played: "))
    );
}

#[test]
fn says_once_which_settings_do_nothing() {
    let params = r#"{"decay":0.2,"tone":900,"glide":null}"#;
    let (result, _, problems) = play(&[plan(0, params), plan(1, params)]);
    result.unwrap();
    assert_eq!(
        problems,
        "kick-1: 'tone' does nothing on this instrument yet\n"
    );
}

#[test]
fn stops_when_there_is_nothing_to_play() {
    let (result, ..) = play(&[]);
    assert_eq!(result.unwrap_err().to_string(), "no bars to play");
    let (result, ..) = play(&["{}".to_string()]);
    assert!(
        result
            .unwrap_err()
            .to_string()
            .starts_with("not a bar plan")
    );
}

#[test]
fn reads_a_sound_file_once_and_tries_again_when_it_failed() {
    let sample = |bar| plan(bar, r#"{"path":"clap.wav"}"#).replace("kick909", "sample");
    let mut asked = Vec::new();
    let (result, _, problems) = play_with(&[sample(0), sample(1), sample(2)], |path, rate| {
        asked.push((path.to_string(), rate));
        if asked.len() == 1 {
            Err("not there yet".to_string())
        } else {
            Ok(Sound::new(vec![[0.5; 2]; 100]))
        }
    });
    result.unwrap();
    assert_eq!(asked, vec![("clap.wav".to_string(), RATE); 2]);
    assert_eq!(problems, "kick-1: cannot play 'clap.wav': not there yet\n");
}

/// Holds the player and never asks it for anything. Says one thing, then is gone.
struct Unplugged {
    _player: Player,
    left: u32,
}

impl Output for Unplugged {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        self.left = self.left.checked_sub(1).ok_or("the audio device is gone")?;
        Ok(vec![format!("{} left", self.left)])
    }
}

#[test]
fn stops_when_the_device_is_gone_and_passes_on_every_problem_even_with_a_full_queue() {
    // More than there are bars, so it goes on after the queue is full.
    const PROBLEMS: u32 = 250;
    let expected: Vec<String> = (0..PROBLEMS).rev().map(|n| format!("{n} left")).collect();
    for count in [1, 200] {
        let lines: Vec<String> = (0..count).map(|number| plan(number, "{}")).collect();
        let mut problems = Vec::new();
        let result = conduct(
            Cursor::new(lines.join("\n")),
            &mut Vec::new(),
            &mut problems,
            RATE,
            |_, _| Err("no files here".to_string()),
            |player| {
                Ok(Unplugged {
                    _player: player,
                    left: PROBLEMS,
                })
            },
        );
        assert_eq!(
            result.map(drop).unwrap_err().to_string(),
            "the audio device is gone"
        );
        let problems = String::from_utf8(problems).unwrap();
        let passed_on: Vec<&str> = problems
            .lines()
            .filter(|line| line.ends_with("left"))
            .collect();
        assert_eq!(passed_on, expected, "{count} bars");
    }
}
