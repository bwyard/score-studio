//! Working ahead changes nothing about the sound.

#![allow(
    clippy::float_cmp,
    clippy::panic,
    clippy::unnecessary_box_returns,
    clippy::unwrap_used,
    reason = "exact comparisons on purpose, and a failure here is a failed test"
)]

use score_device::{AHEAD, Ahead, Watch, ahead, delay_from};
use score_engine::{Bar, Feed, Player, Sounds, player, prepare};
use std::thread::sleep;
use std::time::{Duration, Instant};

const RATE: u32 = 48_000;

fn bar(number: u64) -> Box<Bar> {
    bar_at(number, 280)
}

fn bar_at(number: u64, bpm: u32) -> Box<Bar> {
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
        r#"{{"version":1,"bar":{number},"bpm":{bpm},"beatsPerBar":4,"seed":1,"tracks":[{},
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
    let mut early = begun(ahead(stage, RATE, AHEAD).unwrap().0);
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

/// After the silent buffer that every device gets first.
fn begun(mut early: Ahead) -> Ahead {
    early.fill(&mut [9.0_f32; 2], 2);
    early
}

fn wait_until(mut is_so: impl FnMut() -> bool) -> bool {
    let started = Instant::now();
    while !is_so() {
        if started.elapsed() > Duration::from_secs(5) {
            return false;
        }
        sleep(Duration::from_millis(1));
    }
    true
}

/// What is said about gaps. A computer with many cores may also say that it has no room for so many threads.
fn gaps(watch: &mut Watch) -> Vec<String> {
    let mut problems = watch.check().unwrap();
    problems.retain(|problem| problem.contains("gap"));
    problems
}

#[test]
fn the_first_buffer_is_silent_and_takes_nothing() {
    let (_feed, stage) = playing();
    let (mut early, watch) = ahead(stage, RATE, AHEAD).unwrap();
    let ready = early.ready();
    let mut block = vec![9.0_f32; 2 * 48_000];
    early.fill(&mut block, 2);
    assert!(block.iter().all(|x| *x == 0.0));
    assert!(early.ready() >= ready);
    assert_eq!(watch.missing(), 0);
    // Loud enough within a few milliseconds of the kick.
    let mut block = [0.0_f32; 2 * 480];
    early.fill(&mut block, 2);
    assert!(block.iter().any(|x| x.abs() > 0.01));
}

#[test]
fn whole_numbers_and_more_channels_get_the_same_sound() {
    let listen = |channels: usize| {
        let (_feed, stage) = playing();
        let mut early = begun(ahead(stage, RATE, AHEAD).unwrap().0);
        let mut block = vec![1_i16; channels * 480];
        early.fill(&mut block, channels);
        block
    };
    let (stereo, four) = (listen(2), listen(4));
    assert!(stereo.iter().any(|x| x.abs() > 1_000));
    for (two, four) in stereo.chunks(2).zip(four.chunks(4)) {
        assert_eq!(four, [two[0], two[1], 0, 0]);
    }
}

#[test]
fn a_device_that_is_too_fast_gets_silence_and_a_word_about_it() {
    let (_feed, stage) = playing();
    let (early, mut watch) = ahead(stage, RATE, AHEAD).unwrap();
    let mut early = begun(early);
    assert_eq!(gaps(&mut watch), Vec::<String>::new());
    // Small pieces, so it is the computer that is too slow.
    let mut block = [9.0_f32; 2 * 64];
    while watch.missing() == 0 {
        early.fill(&mut block, 2);
    }
    assert_eq!(block.last(), Some(&0.0));
    let problems = gaps(&mut watch);
    assert_eq!(problems.len(), 1);
    assert!(problems[0].contains("could not keep up"), "{problems:?}");
    assert_eq!(gaps(&mut watch), Vec::<String>::new(), "once");
}

#[test]
fn a_device_that_takes_more_than_there_is_room_for_is_named() {
    let (_feed, stage) = playing();
    let delay = Duration::from_millis(20);
    let (early, mut watch) = ahead(stage, RATE, delay).unwrap();
    let mut early = begun(early);
    early.fill(&mut [0.0_f32; 2 * 1_024], 2);
    // Twice what it takes and a block of 256: 2304 frames.
    let problems = gaps(&mut watch);
    assert!(problems[0].contains("--ahead 48 or more"), "{problems:?}");
}

#[test]
fn it_never_recommends_more_than_can_be_chosen() {
    let (_feed, stage) = playing();
    let (early, mut watch) = ahead(stage, RATE, AHEAD).unwrap();
    let mut early = begun(early);
    early.fill(&mut vec![0.0_f32; 2 * 24_000], 2);
    let problems = gaps(&mut watch);
    assert!(
        problems[0].contains("than --ahead 1000 can"),
        "{problems:?}"
    );
}

#[test]
fn it_works_as_far_ahead_as_it_is_told() {
    let ready = |milliseconds: u64| {
        let (_feed, stage) = playing();
        let delay = Duration::from_millis(milliseconds);
        ahead(stage, RATE, delay).unwrap().0.ready()
    };
    // In blocks of 256 frames, so there can be one less.
    assert!((1_920 - 256..=1_920).contains(&ready(40)));
    assert!((9_600 - 256..=9_600).contains(&ready(200)));
    assert!(ready(0) > 0);
}

#[test]
fn it_stops_when_nobody_takes_the_sound_any_more() {
    let (_feed, stage) = playing();
    let (early, mut watch) = ahead(stage, RATE, AHEAD).unwrap();
    assert!(watch.is_working());
    drop(early);
    assert!(wait_until(|| !watch.is_working()));
    assert!(watch.check().is_err());
}

#[test]
fn it_counts_what_the_device_has_taken_and_not_what_is_worked_out() {
    let (_feed, stage) = playing();
    let (early, watch) = ahead(stage, RATE, AHEAD).unwrap();
    let mut early = begun(early);
    assert!(early.ready() > 1_000);
    assert_eq!(watch.heard(), 0);
    early.fill(&mut [0.0_f32; 2 * 1_000], 2);
    assert!(wait_until(|| watch.heard() == 1_000));
    // Silence that was put in for frames that were not ready is not counted.
    early.fill(&mut vec![0.0_f32; 2 * RATE as usize], 2);
    assert!(watch.missing() > 0);
    sleep(Duration::from_millis(20));
    assert_eq!(watch.heard(), 1_000 + u64::from(RATE) - watch.missing());
}

/// So many frames, with a fade that starts once `delay` is worked out.
fn listen(stage: Player, delay: Duration, frames: usize, fades: bool) -> Vec<f32> {
    let (early, watch) = ahead(stage, RATE, delay).unwrap();
    let mut early = begun(early);
    if fades {
        watch.fade_out();
    }
    let mut heard = Vec::new();
    while heard.len() < 2 * frames {
        assert!(wait_until(|| early.ready() >= 64));
        let mut block = [0.0_f32; 2 * 64];
        early.fill(&mut block, 2);
        heard.extend(block);
    }
    heard
}

#[test]
fn a_fade_goes_on_evenly_over_a_bar_line() {
    let sound = |fades| {
        // A bar of 12 126 frames, so the last block of it is a short one.
        let (mut feed, stage) = player(bar_at(0, 950), RATE);
        assert!(feed.send(bar_at(1, 950)).is_ok());
        listen(stage, Duration::from_millis(240), 13_000, fades)
    };
    let (full, faded) = (sound(false), sound(true));
    let gains: Vec<_> = full
        .iter()
        .zip(&faded)
        .enumerate()
        .filter(|(_, (full, _))| full.abs() > 0.02)
        .map(|(at, (full, faded))| (at / 2, faded / full))
        .collect();
    let fading = gains
        .iter()
        .filter(|(at, gain)| *at > 12_126 && *gain > 0.0);
    assert!(fading.count() > 50, "it is still fading after the bar line");
    for two in gains.windows(2) {
        let [(before, louder), (after, softer)] = two else {
            panic!("two of them")
        };
        let least = f32::from(u16::try_from(after - before).unwrap() + 1) / 960.0;
        assert!(
            louder - softer < least + 0.001,
            "{before}: {louder} to {softer}"
        );
    }
}

#[test]
fn it_fades_out_without_a_jump_and_stays_silent() {
    let sound = |fades| listen(playing().1, Duration::from_millis(20), 9_600, fades);
    let (full, faded) = (sound(false), sound(true));
    let loudest = |sound: &[f32]| sound.iter().fold(0.0_f32, |most, x| most.max(x.abs()));
    // What was worked out before is untouched: 20 ms, less one block that did not fit any more.
    let kept = 2 * (960 - 256);
    assert_eq!(faded[..kept], full[..kept]);
    // Two blocks later at most it has begun, and 20 ms after that it is over.
    let over = 2 * (960 + 2 * 256 + 960);
    assert!(loudest(&full[over..]) > 0.1);
    assert_eq!(loudest(&faded[over..]), 0.0);
    let is_softer = faded.iter().zip(&full).all(|(a, b)| a.abs() <= b.abs());
    assert!(is_softer);
}

#[test]
fn it_waits_for_a_bar_that_is_late() {
    // A bar lasts 0.4 s, and there is room for a second.
    let (mut feed, stage) = player(bar_at(0, 600), RATE);
    let (early, _watch) = ahead(stage, RATE, Duration::from_secs(1)).unwrap();
    assert_eq!(early.ready(), 19_200, "exactly one bar");
    sleep(Duration::from_millis(50));
    assert!(feed.next_played().is_none());
    feed.send(bar_at(1, 600)).unwrap();
    assert!(wait_until(|| early.ready() == 38_400));
    let played = feed.next_played().unwrap();
    assert_eq!((played.bar, played.repeated), (1, false));
}

#[test]
fn it_repeats_a_bar_when_the_next_one_does_not_come() {
    let (mut feed, stage) = player(bar_at(0, 600), RATE);
    let (early, _watch) = ahead(stage, RATE, Duration::from_secs(1)).unwrap();
    let mut early = begun(early);
    // Down to the last 40 ms.
    early.fill(&mut vec![0.0_f32; 2 * (19_200 - 1_900)], 2);
    assert!(wait_until(|| feed
        .next_played()
        .is_some_and(|played| played.repeated)));
}

#[test]
fn it_waits_less_for_a_late_bar_when_the_device_takes_a_lot_at_once() {
    let (mut feed, stage) = player(bar_at(0, 600), RATE);
    let (early, watch) = ahead(stage, RATE, Duration::from_secs(1)).unwrap();
    let mut early = begun(early);
    let mut block = vec![0.0_f32; 2 * 4_096];
    early.fill(&mut block, 2);
    early.fill(&mut block, 2);
    // More than twice as much is left, so there is still time.
    sleep(Duration::from_millis(50));
    assert!(feed.next_played().is_none());
    // 6912 frames are left, far more than 40 ms.
    early.fill(&mut block, 2);
    assert!(wait_until(|| feed
        .next_played()
        .is_some_and(|played| played.repeated)));
    assert_eq!(watch.missing(), 0);
}

#[test]
fn the_time_ahead_is_checked() {
    let read = |args: &[&str]| {
        let args: Vec<String> = args.iter().map(ToString::to_string).collect();
        delay_from(&args).map_err(|error| error.to_string())
    };
    assert_eq!(read(&[]), Ok(AHEAD));
    for good in ["20", "1000"] {
        let milliseconds = good.parse().unwrap();
        assert_eq!(
            read(&["--ahead", good]),
            Ok(Duration::from_millis(milliseconds))
        );
    }
    for bad in [
        &["--ahead", "19"][..],
        &["--ahead", "1001"],
        &["--ahead", "x"],
        &["--ahead"],
        &["40"],
    ] {
        assert!(
            read(bad).is_err_and(|error| error.contains("from 20 to 1000")),
            "{bad:?}"
        );
    }
}
