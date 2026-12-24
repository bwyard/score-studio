//! Working ahead changes nothing about the sound.

#![allow(
    clippy::float_cmp,
    clippy::panic,
    clippy::unnecessary_box_returns,
    clippy::unwrap_used,
    reason = "exact comparisons on purpose, and a failure here is a failed test"
)]

use score_device::{AHEAD, ahead};
use score_engine::{Bar, Feed, Player, Sounds, player, prepare};
use std::sync::mpsc::channel;
use std::thread::sleep;
use std::time::Duration;

const RATE: u32 = 48_000;

fn bar(number: u64) -> Box<Bar> {
    let tracks: Vec<String> = ["supersaw", "kick909", "pad", "hihat808", "bass-303", "guitar"]
        .iter()
        .map(|name| {
            format!(
                r#"{{"id":"{name}","instrument":"{name}","muted":false,"params":{{}},"effects":[{{"effect":"reverb","params":{{}}}}],
                "notes":[{{"beat":0,"frequency":220,"seconds":0.4}},{{"beat":1.37,"frequency":330,"seconds":0.4}}],"out":"all"}}"#
            )
        })
        .collect();
    let plan = format!(
        r#"{{"version":1,"bar":{number},"bpm":280,"beatsPerBar":4,"seed":1,"tracks":[{},
        {{"id":"all","instrument":"bus","muted":false,"params":{{}},"effects":[{{"effect":"compressor","params":{{}}}}],"notes":[]}}]}}"#,
        tracks.join(",")
    );
    let plan = score_plan::read_plan(&plan).unwrap();
    prepare(&plan, RATE, &Sounds::new()).unwrap().bar
}

fn playing() -> (Feed, Player) {
    let (mut feed, stage) = player(bar(0), RATE);
    for number in 1..4 {
        assert!(feed.send(bar(number)).is_ok());
    }
    (feed, stage)
}

#[test]
fn it_is_the_same_sound_on_any_number_of_cores_and_in_blocks_of_any_size() {
    let (_feed, mut alone) = playing();
    let mut expected = vec![0.0; 2 * 150_000];
    alone.fill(&mut expected, 2);
    assert!(expected.iter().any(|x| x.abs() > 0.1));

    let (_feed, stage) = playing();
    let mut early = ahead(stage, RATE, AHEAD, |problem| panic!("{problem}")).unwrap();
    let mut heard = Vec::new();
    for size in [64, 441, 7, 480, 1_024].iter().cycle() {
        let mut block = vec![0.0; 2 * size];
        // Faster than a real device, but never faster than the sound is worked out.
        while early.ready() < *size {
            sleep(Duration::from_millis(1));
        }
        early.fill(&mut block, 2);
        heard.extend(block);
        if heard.len() >= expected.len() {
            break;
        }
    }
    let first_difference = expected.iter().zip(&heard).position(|(a, b)| a != b);
    assert_eq!(first_difference, None);
}

#[test]
fn a_device_that_is_too_fast_gets_silence_and_a_word_about_it() {
    let (_feed, stage) = playing();
    let (tell, told) = channel();
    let mut early = ahead(stage, RATE, AHEAD, move |problem| {
        // Nobody listens any more after the first one.
        let _ = tell.send(problem);
    })
    .unwrap();
    let ready = early.ready();
    let mut block = vec![9.0; 2 * (ready + 48_000)];
    early.fill(&mut block, 2);
    assert_eq!(block.last(), Some(&0.0));
    let problem = told.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(problem.contains("could not keep up"), "{problem}");
}

#[test]
fn it_works_as_far_ahead_as_it_is_told() {
    let ready = |milliseconds: u64| {
        let (_feed, stage) = playing();
        let delay = Duration::from_millis(milliseconds);
        ahead(stage, RATE, delay, |_| {}).unwrap().ready()
    };
    // In blocks of 256 frames, so there can be one less.
    assert!((1_920 - 256..=1_920).contains(&ready(40)));
    assert!((9_600 - 256..=9_600).contains(&ready(200)));
    assert!(ready(0) > 0);
}
