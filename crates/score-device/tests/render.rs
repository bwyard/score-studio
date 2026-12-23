//! A rendered file is what the speakers would have played.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::float_cmp,
    reason = "a failure here is a failed test"
)]

use score_device::{Failure, render, write_wav};
use score_engine::{Frame, Sound, Sounds, player, prepare};
use std::io::Cursor;
use std::path::{Path, PathBuf};

const RATE: u32 = 48_000;

fn plan(bar: u64, instrument: &str) -> String {
    format!(
        r#"{{"version":1,"bar":{bar},"bpm":130,"beatsPerBar":4,"seed":1,"tracks":[{{"id":"a","instrument":"{instrument}","muted":false,"params":{{"path":"a.wav"}},"effects":[{{"effect":"delay","params":{{"time":0.3}}}}],"notes":[{{"beat":0}},{{"beat":3.5}}]}}]}}"#
    )
}

fn no_files(_: &str, _: u32) -> Result<Sound, String> {
    Err("no files here".to_string())
}

fn heard(lines: &[String]) -> (Result<(), Failure>, Vec<Frame>, String) {
    let (mut frames, mut problems) = (Vec::new(), Vec::new());
    let input = Cursor::new(lines.join("\n"));
    let result = render(input, &mut problems, RATE, no_files, |frame| {
        frames.push(frame);
        Ok(())
    });
    (result, frames, String::from_utf8(problems).unwrap())
}

fn file(name: &str) -> PathBuf {
    Path::new(env!("CARGO_TARGET_TMPDIR")).join(name)
}

#[test]
fn a_render_is_exactly_what_plays_live() {
    let lines: Vec<String> = (0..3).map(|bar| plan(bar, "hihat808")).collect();
    let (result, rendered, _) = heard(&lines);
    result.unwrap();

    let bar = |line: &String| {
        let plan = score_plan::read_plan(line).unwrap();
        prepare(&plan, RATE, &Sounds::new()).unwrap().bar
    };
    let (mut feed, mut player) = player(bar(&lines[0]), RATE);
    for line in &lines[1..] {
        assert!(feed.send(bar(line)).is_ok());
    }
    let ending = lines[2].replace(r#""bar":2"#, r#""bar":3"#);
    let start = ending.find(r#""tracks""#).unwrap();
    assert!(
        feed.send(bar(&format!(r#"{}"tracks":[]}}"#, &ending[..start])))
            .is_ok()
    );
    let mut live = vec![0.0; rendered.len() * 2];
    live.chunks_mut(960).for_each(|block| player.fill(block, 2));

    assert!(rendered.iter().any(|frame| frame[0].abs() > 0.01));
    let first_difference = rendered
        .as_flattened()
        .iter()
        .zip(&live)
        .position(|(a, b)| a != b);
    assert_eq!(first_difference, None);
}

#[test]
fn a_bar_that_cannot_be_played_stops_the_render() {
    let (result, frames, _) = heard(&[plan(0, "kick"), "{}".to_string()]);
    assert!(
        result
            .unwrap_err()
            .to_string()
            .starts_with("not a bar plan")
    );
    assert_ne!(frames.len(), 0);
    let (nothing, ..) = heard(&[]);
    assert_eq!(nothing.unwrap_err().to_string(), "no bars to play");
}

#[test]
fn says_what_is_left_out() {
    let (result, _, problems) = heard(&[plan(0, "sample"), plan(1, "sample")]);
    result.unwrap();
    assert_eq!(problems, "a: cannot play 'a.wav': no files here\n");
}

#[test]
fn a_wav_file_holds_the_whole_sound() {
    let lines = [plan(0, "kick"), plan(1, "kick")];
    let (_, frames, _) = heard(&lines);
    let path = file("whole.wav");
    let input = Cursor::new(lines.join("\n"));
    let seconds = write_wav(&path, input, &mut Vec::new(), RATE, no_files).unwrap();
    assert!((seconds - 3.0 * 240.0 / 130.0).abs() < 0.001, "{seconds}");

    let read = score_samples::read(std::fs::read(&path).unwrap(), Some("wav"), RATE).unwrap();
    assert_eq!(read.len(), frames.len());
    for (read, frame) in read.as_flattened().iter().zip(frames.as_flattened()) {
        assert!((read - frame).abs() < 1e-6);
    }
}

#[test]
fn never_writes_over_a_song_and_leaves_no_file_behind_a_failure() {
    let song = file("song.js");
    std::fs::write(&song, "a song").unwrap();
    let input = Cursor::new(plan(0, "kick"));
    let refused = write_wav(&song, input, &mut Vec::new(), RATE, no_files).unwrap_err();
    assert!(refused.to_string().ends_with("does not end in .wav"));
    assert_eq!(std::fs::read_to_string(&song).unwrap(), "a song");

    let path = file("never.wav");
    assert!(write_wav(&path, Cursor::new("{}"), &mut Vec::new(), RATE, no_files).is_err());
    assert!(!path.exists());
}

#[test]
fn a_render_that_fails_halfway_keeps_the_file_from_before() {
    let path = file("kept.wav");
    let write = |lines: &str| {
        let input = Cursor::new(lines.to_string());
        write_wav(&path, input, &mut Vec::new(), RATE, no_files)
    };
    std::fs::write(&path, "an earlier render").unwrap();
    assert!(
        write(&format!(
            "{}
{{}}",
            plan(0, "kick")
        ))
        .is_err()
    );
    assert_eq!(std::fs::read(&path).unwrap(), b"an earlier render");
    assert!(!file("kept.wav.part").exists());

    write(&plan(0, "kick")).unwrap();
    assert_ne!(std::fs::read(&path).unwrap(), b"an earlier render");
    assert!(!file("kept.wav.part").exists());
}
