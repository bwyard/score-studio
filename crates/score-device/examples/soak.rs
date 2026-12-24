//! Plays a full EDM load for a long time, also on a busy computer, and counts the gaps in the sound.
//!
//! `cargo run --release -p score-device --example soak -- 60 600 16 80` plays 60 tracks for 600 seconds, with 16 other
//! threads that never rest, and works 80 ms ahead. A made-up device asks for 10 ms of sound every 10 ms. Put `speakers`
//! at the end for the real one, at a level nobody can hear. Fails when there was a gap or a bar came too late.

#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::indexing_slicing,
    clippy::unnecessary_box_returns,
    clippy::unwrap_used,
    reason = "a tool for the workbench, with numbers that stay small"
)]

use audio_thread_priority::promote_current_thread_to_real_time;
use score_device::{Ahead, Speakers, ahead};
use score_engine::{Bar, Player, Sounds, player, prepare};
use std::hint::black_box;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread::{JoinHandle, sleep, spawn};
use std::time::{Duration, Instant};

#[path = "../../score-engine/examples/shared/edm.rs"]
mod edm;

const PERIOD: Duration = Duration::from_millis(10);

fn bar(number: u64, tracks: usize, sample_rate: u32) -> Box<Bar> {
    let plan = edm::plan(number, tracks, 0.000_01).to_string();
    let plan = score_plan::read_plan(&plan).unwrap();
    prepare(&plan, sample_rate, &Sounds::new()).unwrap().bar
}

/// The least that was ready when the device asked, the longest it took to hand it over, and the gaps.
struct Seen {
    least: usize,
    longest: Duration,
    missing: u64,
}

/// Asks at fixed times, as a device does, however long the last answer took.
fn device(mut early: Ahead, sample_rate: u32, stop: Arc<AtomicBool>) -> JoinHandle<Seen> {
    spawn(move || {
        let frames = sample_rate as usize / 100;
        drop(promote_current_thread_to_real_time(480, sample_rate));
        let mut block = vec![0.0; 2 * frames];
        let mut next = Instant::now();
        let mut seen = Seen {
            least: usize::MAX,
            longest: Duration::ZERO,
            missing: 0,
        };
        while !stop.load(Ordering::Relaxed) {
            seen.least = seen.least.min(early.ready());
            let asked = Instant::now();
            early.fill(&mut block, 2);
            seen.longest = seen.longest.max(asked.elapsed());
            next += PERIOD;
            sleep(next.saturating_duration_since(Instant::now()));
        }
        seen.missing = early.missing();
        seen
    })
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let number = |place: usize, usual: u64| {
        args.get(place)
            .map_or(usual, |text| text.parse().unwrap_or(usual))
    };
    let (tracks, seconds) = (number(0, 60) as usize, number(1, 60));
    let (hogs, delay) = (number(2, 0), Duration::from_millis(number(3, 80)));
    let speakers = args
        .iter()
        .any(|arg| arg == "speakers")
        .then(|| Speakers::find().unwrap());
    let sample_rate = speakers.as_ref().map_or(48_000, Speakers::sample_rate);

    let stop = Arc::new(AtomicBool::new(false));
    for _ in 0..hogs {
        let stop = Arc::clone(&stop);
        spawn(move || {
            let mut x = 1.0_f64;
            while !stop.load(Ordering::Relaxed) {
                x = black_box(x.sqrt() + 1.0);
            }
        });
    }

    let (mut feed, stage): (_, Player) = player(bar(0, tracks, sample_rate), sample_rate);
    let problems = Arc::new(AtomicU64::new(0));
    let started = Instant::now();
    let heard = Arc::clone(&problems);
    let report = move |problem: String| {
        heard.fetch_add(1, Ordering::Relaxed);
        eprintln!("{:.1} s: {problem}", started.elapsed().as_secs_f64());
    };
    let mut early = None;
    let mut playing = None;
    if let Some(speakers) = &speakers {
        playing = Some(speakers.play(stage, delay, report).unwrap());
    } else {
        let ready = ahead(stage, sample_rate, delay, report).unwrap();
        early = Some(device(ready, sample_rate, Arc::clone(&stop)));
    }

    let (mut next, mut late, mut waiting) = (1, 0, None);
    while started.elapsed() < Duration::from_secs(seconds) {
        let ready = waiting
            .take()
            .unwrap_or_else(|| bar(next, tracks, sample_rate));
        match feed.send(ready) {
            Ok(_) => next += 1,
            Err(full) => {
                waiting = Some(full);
                sleep(Duration::from_millis(5));
            }
        }
        while let Some(played) = feed.next_played() {
            late += u64::from(played.repeated);
        }
    }
    stop.store(true, Ordering::Relaxed);
    drop(playing);
    let gaps = problems.load(Ordering::Relaxed);
    println!(
        "{tracks} tracks, {seconds} s, {hogs} busy threads, {delay:?} ahead: {gaps} gap reports, {late} late bars"
    );
    let missing = early.map_or(0, |device| {
        let seen = device.join().unwrap();
        println!(
            "  least ready {:.1} ms, longest hand-over {:.3} ms, {} frames missing",
            seen.least as f64 * 1_000.0 / f64::from(sample_rate),
            seen.longest.as_secs_f64() * 1_000.0,
            seen.missing
        );
        seen.missing
    });
    if gaps + late + missing == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
