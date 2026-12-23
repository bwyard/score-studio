//! Plays bar plans from standard input, one JSON plan per line, and stops after the last.

use score_device::Speakers;
use score_engine::{player, prepare, Bar, Feed};
use score_plan::{read_plan, BarPlan};
use std::collections::HashSet;
use std::error::Error;
use std::io::BufRead;
use std::thread::sleep;
use std::time::Duration;

const POLL: Duration = Duration::from_millis(5);

fn main() -> Result<(), Box<dyn Error>> {
    let speakers = Speakers::find()?;
    let sample_rate = speakers.sample_rate();
    let mut reported = HashSet::new();
    let mut ready = |plan: &BarPlan| -> Result<Box<Bar>, Box<dyn Error>> {
        let prepared = prepare(plan, sample_rate)?;
        for skipped in prepared.skipped {
            let message = skipped.to_string();
            if reported.insert(message.clone()) {
                eprintln!("{message}");
            }
        }
        Ok(prepared.bar)
    };

    let mut plans = std::io::stdin()
        .lock()
        .lines()
        .map(|line| -> Result<BarPlan, Box<dyn Error>> { Ok(read_plan(&line?)?) });
    let mut last = plans.next().ok_or("no bars to play")??;
    let (mut feed, player) = player(ready(&last)?, sample_rate);
    let _playing = speakers.play(player, |error| eprintln!("audio: {error}"))?;
    for plan in plans {
        last = plan?;
        send(&mut feed, ready(&last)?);
    }

    // An empty bar lets the last notes ring out. The bar after it is the first repeat.
    last.bar += 1;
    last.tracks.clear();
    send(&mut feed, ready(&last)?);
    let end = last.bar;
    while !std::iter::from_fn(|| feed.next_played()).any(|played| played.bar > end) {
        sleep(POLL);
    }
    Ok(())
}

fn send(feed: &mut Feed, bar: Box<Bar>) {
    let mut waiting = feed.send(bar);
    while let Err(bar) = waiting {
        sleep(POLL);
        waiting = feed.send(bar);
    }
}
