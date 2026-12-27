//! Plays through a made-up device. Nothing here makes a sound.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]

use score_device::{AHEAD, Failure, Output};
use score_engine::Player;
use score_host::{Device, EngineEvent, Opened, Stage, open_silent};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// A bar lasts 0.4 s.
fn plan(bar: u64) -> String {
    plan_with(
        bar,
        r#"{"id":"kick-1","instrument":"kick909","muted":false,"params":{},"effects":[],"notes":[{"beat":0}]}"#,
    )
}

fn plan_with(bar: u64, track: &str) -> String {
    format!(r#"{{"version":1,"bar":{bar},"bpm":600,"beatsPerBar":4,"seed":1,"tracks":[{track}]}}"#)
}

fn sample(path: &str) -> String {
    format!(
        r#"{{"id":"sample-1","instrument":"sample","muted":false,"params":{{"path":{path:?}}},"effects":[],"notes":[{{"beat":0}}]}}"#
    )
}

const LONG: Duration = Duration::from_secs(10);

fn play(stage: &Stage, take: u32, lines: Vec<String>) -> Receiver<EngineEvent> {
    let (send, events) = channel();
    stage.play(take, lines, move |event| {
        let _ = send.send(event);
    });
    events
}

fn next(events: &Receiver<EngineEvent>) -> EngineEvent {
    events.recv_timeout(LONG).unwrap()
}

/// Events up to one that is wanted.
fn until(events: &Receiver<EngineEvent>, is_it: impl Fn(&EngineEvent) -> bool) -> Vec<EngineEvent> {
    let mut seen = Vec::new();
    loop {
        seen.push(next(events));
        if seen.last().is_some_and(&is_it) {
            return seen;
        }
    }
}

fn is_heard(event: &EngineEvent, wanted: u64) -> bool {
    matches!(event, EngineEvent::Heard { bar, .. } if *bar == wanted)
}

fn ended(events: &Receiver<EngineEvent>) -> Option<String> {
    match until(events, |event| matches!(event, EngineEvent::Ended { .. })).pop() {
        Some(EngineEvent::Ended { reason }) => reason,
        _ => panic!("it does not end"),
    }
}

#[test]
fn says_which_line_is_heard_after_it_was_worked_out() {
    let stage = Stage::new(open_silent);
    let events = play(&stage, 1, vec![plan(0), plan(1), plan(2)]);
    let seen = until(&events, |event| is_heard(event, 2));
    let heard: Vec<_> = seen
        .iter()
        .filter_map(|event| match event {
            EngineEvent::Heard {
                bar,
                line,
                repeated,
            } => Some((*bar, *line, *repeated)),
            _ => None,
        })
        .collect();
    assert_eq!(heard, [(0, 0, false), (1, 1, false), (2, 2, false)]);
    let place = |is_it: &dyn Fn(&EngineEvent) -> bool| seen.iter().position(is_it).unwrap();
    let worked_out = place(&|event| matches!(event, EngineEvent::Bar { bar: 1 }));
    assert!(worked_out < place(&|event| is_heard(event, 1)));
    stage.silence();
}

#[test]
fn a_bar_is_heard_when_it_is_time_and_not_before() {
    let stage = Stage::new(open_silent);
    // Before it plays, because on a busy computer this hears late that the first bar has begun.
    let started = Instant::now();
    let events = play(&stage, 1, vec![plan(0), plan(1), plan(2)]);
    until(&events, |event| is_heard(event, 2));
    let passed = started.elapsed();
    // Two bars. A busy computer can only make it later.
    assert!(passed > Duration::from_millis(740), "{passed:?}");
    stage.silence();
}

#[test]
fn an_edit_is_heard_at_the_next_bar_and_a_song_without_more_bars_repeats() {
    let stage = Stage::new(open_silent);
    let events = play(&stage, 1, vec![plan(0), plan(1)]);
    until(&events, |event| is_heard(event, 0));
    stage.send(1, vec![plan(1)]);
    let seen = until(&events, |event| is_heard(event, 2));
    let heard = |bar: u64, line: u64, repeated: bool| {
        seen.iter().any(|event| {
            matches!(event, EngineEvent::Heard { bar: b, line: l, repeated: r } if (*b, *l, *r) == (bar, line, repeated))
        })
    };
    assert!(heard(1, 2, false), "{seen:?}");
    assert!(heard(2, 2, true), "{seen:?}");
    stage.silence();
}

#[test]
fn stopping_ends_it_without_a_complaint() {
    for silences in [false, true] {
        let stage = Stage::new(open_silent);
        let events = play(&stage, 1, vec![plan(0)]);
        until(&events, |event| is_heard(event, 0));
        if silences {
            stage.silence();
        } else {
            stage.stop();
        }
        assert_eq!(ended(&events), None);
        // Twice does nothing more.
        stage.stop();
        stage.silence();
    }
}

#[test]
fn lines_of_a_song_that_was_replaced_are_dropped() {
    let stage = Stage::new(open_silent);
    let first = play(&stage, 1, vec![plan(0), plan(1)]);
    until(&first, |event| is_heard(event, 0));
    let second = play(&stage, 2, vec![plan(0), plan(1)]);
    assert_eq!(ended(&first), None);
    stage.send(1, vec!["this is no bar".into()]);
    stage.send(2, vec![plan(2)]);
    let seen = until(&second, |event| is_heard(event, 2));
    assert!(
        !seen.iter().any(
            |event| matches!(event, EngineEvent::Said { text } if text.contains("Bar not played"))
        ),
        "{seen:?}"
    );
    stage.silence();
}

#[test]
fn says_what_it_leaves_out_and_that_a_line_is_no_bar() {
    let stage = Stage::new(open_silent);
    let track = r#"{"id":"kick-1","instrument":"kick909","muted":false,"params":{"tone":3},"effects":[],"notes":[]}"#;
    let events = play(&stage, 1, vec![plan_with(0, track), "nonsense".into()]);
    let seen = until(
        &events,
        |event| matches!(event, EngineEvent::Said { text } if text.starts_with("Bar not played")),
    );
    assert!(seen.iter().any(
        |event| matches!(event, EngineEvent::Said { text } if text.contains("'tone' does nothing"))
    ));
    stage.silence();
}

#[test]
fn a_first_bar_that_cannot_be_played_ends_it_with_the_reason() {
    let stage = Stage::new(open_silent);
    let reason = ended(&play(&stage, 1, vec!["nonsense".into()])).unwrap();
    assert!(reason.starts_with("not a bar plan"), "{reason}");
}

#[test]
fn a_computer_without_speakers_is_explained() {
    let stage = Stage::new(|| Err("no audio output device found".into()));
    let reason = ended(&play(&stage, 1, vec![plan(0)]));
    assert_eq!(reason.as_deref(), Some("no audio output device found"));
}

#[test]
fn sound_files_come_from_this_computer_and_from_the_folder_of_the_song() {
    let stage = Stage::new(open_silent);
    for (path, expected) in [
        ("//far/away.wav", "on another computer"),
        (r"\\far\away.wav", "on another computer"),
        ("clap.wav", "Save the song first"),
    ] {
        let text = said_about(&stage, path);
        assert!(text.contains(expected), "{path}: {text}");
    }
}

/// What a song hears about a sound file.
fn said_about(stage: &Stage, path: &str) -> String {
    let events = play(stage, 1, vec![plan_with(0, &sample(path))]);
    let seen = until(
        &events,
        |event| matches!(event, EngineEvent::Said { text } if text.contains("cannot play")),
    );
    stage.silence();
    match seen.last() {
        Some(EngineEvent::Said { text }) => text.clone(),
        _ => panic!("nothing was said"),
    }
}

/// None of these names a computer that exists: this only checks that they are refused by their form.
#[cfg(windows)]
#[test]
fn no_form_of_a_path_reaches_another_computer_or_a_device() {
    let stage = Stage::new(open_silent);
    let two = ["//", r"\\", r"\/", r"/\"];
    let shares = two.iter().flat_map(|start| {
        [
            "127.0.0.1/none/a.wav",
            r"127.0.0.1\none\a.wav",
            "?/UNC/127.0.0.1/none/a.wav",
            r"?\UNC\127.0.0.1\none\a.wav",
            r".\UNC\127.0.0.1\none\a.wav",
            "./pipe/a",
            r".\C:\a.wav",
            r"?\Volume{1}\a.wav",
        ]
        .map(|rest| format!("{start}{rest}"))
    });
    let others = [
        r"\??\UNC\127.0.0.1\none\a.wav",
        r"\127.0.0.1\none\a.wav",
        "/127.0.0.1/none/a.wav",
        "C:a.wav",
        "http://127.0.0.1/a.wav",
    ];
    for path in shares.chain(others.map(String::from)) {
        let text = said_about(&stage, &path);
        assert!(
            text.contains("on another computer")
                || text.contains("Save the song first")
                || text.contains("a device"),
            "{path}: {text}"
        );
    }
    for name in [
        "NUL",
        "nul.wav",
        "COM1",
        "com9.wav",
        "LPT1 .wav",
        "CON",
        "AUX:",
        "PRN",
        "CONIN$",
        "COM\u{b9}",
    ] {
        for path in [
            format!(r"C:\songs\{name}"),
            format!(r"C:/{name}/a.wav"),
            format!(r"\\?\C:\{name}"),
        ] {
            let text = said_about(&stage, &path);
            assert!(text.contains("a device"), "{path}: {text}");
        }
    }
}

#[cfg(unix)]
#[test]
fn a_device_is_no_sound_file() {
    let text = said_about(&Stage::new(open_silent), "/dev/zero");
    assert!(text.contains("no file"), "{text}");
}

#[test]
fn a_sound_file_on_this_computer_plays() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("COMbo.wav");
    std::fs::write(&path, wav(4_800)).unwrap();
    let stage = Stage::new(open_silent);
    let events = play(
        &stage,
        1,
        vec![plan_with(0, &sample(path.to_str().unwrap()))],
    );
    let seen = until(&events, |event| is_heard(event, 1));
    let complains = seen
        .iter()
        .any(|event| matches!(event, EngineEvent::Said { text } if text.contains("cannot play")));
    assert!(!complains, "{seen:?}");
    stage.silence();
    let text = said_about(&stage, folder.path().to_str().unwrap());
    assert!(text.contains("no file"), "{text}");
}

#[cfg(unix)]
use std::os::unix::fs::symlink as link_to;
#[cfg(windows)]
use std::os::windows::fs::symlink_file as link_to;

/// Windows only lets some people make links. Those who cannot make one cannot follow this either.
#[test]
fn a_link_plays_when_it_stays_on_this_computer_and_is_not_followed_to_another() {
    let folder = tempfile::tempdir().unwrap();
    let at = |name: &str| folder.path().join(name);
    std::fs::write(at("kick.wav"), wav(4_800)).unwrap();
    if link_to("kick.wav", at("near.wav")).is_err() {
        return;
    }
    link_to(at("near.wav"), at("twice.wav")).unwrap();
    link_to("//127.0.0.1/none/a.wav", at("far.wav")).unwrap();
    link_to("far.wav", at("behind.wav")).unwrap();
    link_to("a.wav", at("b.wav")).unwrap();
    link_to("b.wav", at("a.wav")).unwrap();
    let stage = Stage::new(open_silent);
    let said = |name: &str| said_about(&stage, at(name).to_str().unwrap());
    for name in ["far.wav", "behind.wav"] {
        let text = said(name);
        assert!(text.contains("on another computer"), "{name}: {text}");
    }
    assert!(said("a.wav").contains("leads nowhere"));
    let near = plan_with(0, &sample(at("twice.wav").to_str().unwrap()));
    let seen = until(&play(&stage, 1, vec![near]), |event| is_heard(event, 1));
    let complains = |event: &EngineEvent| matches!(event, EngineEvent::Said { text } if text.contains("cannot play"));
    assert!(!seen.iter().any(complains), "{seen:?}");
    stage.silence();
}

/// Silence of so many frames, as a file.
fn wav(frames: u32) -> Vec<u8> {
    let length = frames * 4;
    let mut bytes = Vec::new();
    for (name, number) in [("RIFF", 36 + length), ("WAVEfmt ", 16)] {
        bytes.extend(name.bytes());
        bytes.extend(number.to_le_bytes());
    }
    bytes.extend([1_u16, 2].map(u16::to_le_bytes).concat());
    bytes.extend([48_000, 48_000 * 4].map(u32::to_le_bytes).concat());
    bytes.extend([4_u16, 16].map(u16::to_le_bytes).concat());
    bytes.extend(b"data");
    bytes.extend(length.to_le_bytes());
    bytes.resize(44 + length as usize, 0);
    bytes
}

/// A device that can be pulled out, and that remembers what was done with it.
struct Pulled {
    player: Player,
    heard: u64,
    log: Arc<Log>,
}

#[derive(Default)]
struct Log {
    /// How often it asked for sound.
    blocks: AtomicU64,
    is_gone: AtomicBool,
    fades: AtomicU64,
    dropped: AtomicBool,
    faded_at: Mutex<Option<Instant>>,
    /// From the start of the fade until the device was let go.
    fade: Mutex<Option<Duration>>,
}

impl Output for Pulled {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        if self.log.is_gone.load(Ordering::Relaxed) {
            return Err("the audio device is gone".into());
        }
        self.log.blocks.fetch_add(1, Ordering::Relaxed);
        let mut block = [0.0; 2 * 512];
        self.player.fill(&mut block, 2);
        self.heard += 512;
        Ok(Vec::new())
    }
}

impl Device for Pulled {
    fn heard(&self) -> u64 {
        self.heard
    }

    fn fade_out(&self) {
        self.log.fades.fetch_add(1, Ordering::Relaxed);
        *self.log.faded_at.lock().unwrap() = Some(Instant::now());
    }
}

impl Drop for Pulled {
    fn drop(&mut self) {
        let faded_at = *self.log.faded_at.lock().unwrap();
        *self.log.fade.lock().unwrap() = faded_at.map(|at| at.elapsed());
        self.log.dropped.store(true, Ordering::Relaxed);
    }
}

fn pulled(log: &Arc<Log>) -> Stage {
    let log = Arc::clone(log);
    Stage::new(move || {
        let log = Arc::clone(&log);
        Ok(Opened {
            sample_rate: 48_000,
            start: Box::new(move |player| {
                Ok(Box::new(Pulled {
                    player,
                    heard: 0,
                    log,
                }))
            }),
        })
    })
}

#[test]
fn a_device_that_disappears_ends_the_song_with_the_reason_and_another_can_start() {
    let log = Arc::new(Log::default());
    let stage = pulled(&log);
    let events = play(&stage, 1, vec![plan(0)]);
    until(&events, |event| is_heard(event, 0));
    log.is_gone.store(true, Ordering::Relaxed);
    assert_eq!(ended(&events).as_deref(), Some("the audio device is gone"));
    assert!(log.dropped.load(Ordering::Relaxed));

    log.is_gone.store(false, Ordering::Relaxed);
    let again = play(&stage, 2, vec![plan(0)]);
    until(&again, |event| is_heard(event, 0));
    stage.silence();
    assert_eq!(ended(&again), None);
}

#[test]
fn stopping_fades_once_and_silence_takes_the_device_away_at_once() {
    let log = Arc::new(Log::default());
    let stage = pulled(&log);
    let events = play(&stage, 1, vec![plan(0)]);
    until(&events, |event| is_heard(event, 0));
    stage.stop();
    assert_eq!(ended(&events), None);
    assert_eq!(log.fades.load(Ordering::Relaxed), 1);
    // What was worked out ahead, and 20 ms to fade.
    let fade = log.fade.lock().unwrap().unwrap();
    assert!(fade >= AHEAD + Duration::from_millis(20), "{fade:?}");

    log.dropped.store(false, Ordering::Relaxed);
    let events = play(&stage, 2, vec![plan(0)]);
    until(&events, |event| is_heard(event, 0));
    stage.silence();
    // Not a moment later: this is for somebody whose ears hurt.
    assert!(log.dropped.load(Ordering::Relaxed));
    assert_eq!(log.fades.load(Ordering::Relaxed), 1);
}

#[test]
fn silence_also_ends_what_is_fading_out() {
    for replaces in [false, true] {
        let log = Arc::new(Log::default());
        let stage = pulled(&log);
        let events = play(&stage, 1, vec![plan(0)]);
        until(&events, |event| is_heard(event, 0));
        if replaces {
            // Another song, whose device never starts, so the log is only about the first.
            stage.play(2, vec!["no bar".into()], |_| ());
        } else {
            stage.stop();
        }
        // The fade begins here, not when the song is looked at the next time.
        assert_eq!(log.fades.load(Ordering::Relaxed), 1);
        assert!(!log.dropped.load(Ordering::Relaxed));
        stage.silence();
        assert!(log.dropped.load(Ordering::Relaxed));
    }
}

#[test]
fn a_song_that_reads_a_long_file_fades_out_at_once() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("long.wav");
    std::fs::write(&path, wav(48_000 * 240)).unwrap();
    let log = Arc::new(Log::default());
    let stage = pulled(&log);
    let events = play(&stage, 1, vec![plan(0)]);
    until(&events, |event| is_heard(event, 0));
    stage.send(1, vec![plan_with(1, &sample(path.to_str().unwrap()))]);
    std::thread::sleep(Duration::from_millis(30));
    stage.stop();
    assert_eq!(log.fades.load(Ordering::Relaxed), 1);
    stage.silence();
    assert!(log.dropped.load(Ordering::Relaxed));
    assert_eq!(ended(&events), None);
}

#[test]
fn silence_does_not_wait_for_a_device_that_is_slow_to_start() {
    let (go, wait) = channel::<()>();
    let wait = Mutex::new(wait);
    let log = Arc::new(Log::default());
    let kept = Arc::clone(&log);
    let wait = Arc::new(wait);
    let stage = Stage::new(move || {
        let (log, wait) = (Arc::clone(&kept), Arc::clone(&wait));
        Ok(Opened {
            sample_rate: 48_000,
            start: Box::new(move |player| {
                wait.lock().unwrap().recv_timeout(LONG)?;
                Ok(Box::new(Pulled {
                    player,
                    heard: 0,
                    log,
                }))
            }),
        })
    });
    let events = play(&stage, 1, vec![plan(0)]);
    stage.silence();
    go.send(()).unwrap();
    assert_eq!(ended(&events), None);
    assert!(log.dropped.load(Ordering::Relaxed));
    assert_eq!(
        log.blocks.load(Ordering::Relaxed),
        0,
        "it never got to play"
    );
}
