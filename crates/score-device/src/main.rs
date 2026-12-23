//! Plays bar plans from standard input, one JSON plan per line.
//!
//! A bar can be sent again to change it, as long as it has not started. Writes one line of JSON to
//! standard output for every bar line passed. When the input ends, plays what is left and stops.

use score_device::Speakers;
use score_engine::{player, prepare, Bar, Feed, Played};
use score_plan::{read_plan, BarPlan};
use std::collections::HashSet;
use std::error::Error;
use std::io::{BufRead, Write};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::thread::{sleep, spawn};
use std::time::Duration;

const POLL: Duration = Duration::from_millis(5);

type Failure = Box<dyn Error>;

fn main() -> Result<(), Failure> {
    let speakers = Speakers::find()?;
    let mut bars = Preparer {
        sample_rate: speakers.sample_rate(),
        reported: HashSet::new(),
    };
    let lines = read_input();
    let mut last = read_plan(&lines.recv().map_err(|_| "no bars to play")??)?;
    let (mut feed, player) = player(bars.prepare(&last)?, speakers.sample_rate());
    let _playing = speakers.play(player, |error| eprintln!("audio: {error}"))?;

    loop {
        report(&mut feed)?;
        match lines.recv_timeout(POLL) {
            Ok(line) => {
                // A bar that cannot be played must not stop the music: the last good one repeats.
                match bars.read(&line?) {
                    Ok((plan, bar)) => {
                        send(&mut feed, bar)?;
                        last = plan;
                    }
                    Err(problem) => bars.say_once(format!("Bar not played: {problem}")),
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    // An empty bar lets the last notes ring out. The bar after it is the first repeat.
    last.bar += 1;
    last.tracks.clear();
    send(&mut feed, bars.prepare(&last)?)?;
    while report(&mut feed)?.is_none_or(|played| played.bar <= last.bar) {
        sleep(POLL);
    }
    Ok(())
}

/// Reading waits for input, so it gets a thread of its own.
fn read_input() -> Receiver<std::io::Result<String>> {
    let (lines, received) = channel();
    spawn(move || {
        for line in std::io::stdin().lock().lines() {
            if lines.send(line).is_err() {
                break;
            }
        }
    });
    received
}

struct Preparer {
    sample_rate: u32,
    reported: HashSet<String>,
}

impl Preparer {
    /// Prepare a bar, and say once for each thing the engine has to leave out.
    fn prepare(&mut self, plan: &BarPlan) -> Result<Box<Bar>, Failure> {
        let prepared = prepare(plan, self.sample_rate)?;
        for skipped in prepared.skipped {
            self.say_once(skipped.to_string());
        }
        Ok(prepared.bar)
    }

    fn read(&mut self, line: &str) -> Result<(BarPlan, Box<Bar>), Failure> {
        let plan = read_plan(line)?;
        let bar = self.prepare(&plan)?;
        Ok((plan, bar))
    }

    fn say_once(&mut self, message: String) {
        if self.reported.insert(message.clone()) {
            eprintln!("{message}");
        }
    }
}

fn send(feed: &mut Feed, bar: Box<Bar>) -> Result<(), Failure> {
    let mut waiting = feed.send(bar);
    while let Err(bar) = waiting {
        report(feed)?;
        sleep(POLL);
        waiting = feed.send(bar);
    }
    Ok(())
}

/// Write out the bar lines passed since the last call, and return the latest.
fn report(feed: &mut Feed) -> Result<Option<Played>, Failure> {
    let mut output = std::io::stdout().lock();
    let mut latest = None;
    while let Some(played) = feed.next_played() {
        let Played { bar, repeated, .. } = played;
        writeln!(output, r#"{{"bar":{bar},"repeated":{repeated}}}"#)?;
        latest = Some(played);
    }
    output.flush()?;
    Ok(latest)
}
