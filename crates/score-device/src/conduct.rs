use score_engine::{player, prepare, Bar, Feed, Played, Player};
use score_plan::{read_plan, BarPlan};
use std::collections::HashSet;
use std::error::Error;
use std::io::{self, BufRead, Write};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::thread::{sleep, spawn};
use std::time::Duration;

const POLL: Duration = Duration::from_millis(5);

/// Anything that stops the music.
pub type Failure = Box<dyn Error>;

/// Play bar plans, one line of JSON each.
///
/// A bar can be sent again to change it, as long as it has not started. Writes one line of JSON to
/// `bar_lines` for every bar line passed. When the input ends, plays what is left and stops.
///
/// A plan that cannot be played is explained in `problems`, and the last good bar plays again.
/// `start` connects the player to a device, which plays until what it returns is dropped.
///
/// # Errors
/// When the first plan cannot be played, the device does not start, or `bar_lines` is closed.
pub fn conduct<P>(
    plans: impl BufRead + Send + 'static,
    bar_lines: &mut impl Write,
    problems: &mut impl Write,
    sample_rate: u32,
    start: impl FnOnce(Player) -> Result<P, Failure>,
) -> Result<(), Failure> {
    let mut bars = Preparer {
        sample_rate,
        problems,
        reported: HashSet::new(),
    };
    let lines = read_lines(plans);
    let first = lines.recv().map_err(|_| "no bars to play")??;
    let (mut last, bar) = bars.read(&first)?;
    let (mut feed, player) = player(bar, sample_rate);
    let _playing = start(player)?;

    loop {
        report(&mut feed, bar_lines)?;
        match lines.recv_timeout(POLL) {
            Ok(line) => match bars.read(&line?) {
                Ok((plan, bar)) => {
                    send(&mut feed, bar, bar_lines)?;
                    last = plan;
                }
                Err(problem) => bars.say_once(format!("Bar not played: {problem}")),
            },
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    // An empty bar lets the last notes ring out. The bar after it is the first repeat.
    last.bar += 1;
    last.tracks.clear();
    send(&mut feed, bars.prepare(&last)?, bar_lines)?;
    while report(&mut feed, bar_lines)?.is_none_or(|played| played.bar <= last.bar) {
        sleep(POLL);
    }
    Ok(())
}

/// Reading waits for input, so it gets a thread of its own.
fn read_lines(input: impl BufRead + Send + 'static) -> Receiver<io::Result<String>> {
    let (lines, received) = channel();
    spawn(move || {
        for line in input.lines() {
            if lines.send(line).is_err() {
                break;
            }
        }
    });
    received
}

struct Preparer<'a, W> {
    sample_rate: u32,
    problems: &'a mut W,
    reported: HashSet<String>,
}

impl<W: Write> Preparer<'_, W> {
    fn read(&mut self, line: &str) -> Result<(BarPlan, Box<Bar>), Failure> {
        let plan = read_plan(line)?;
        let bar = self.prepare(&plan)?;
        Ok((plan, bar))
    }

    /// Prepare a bar, and say once for each thing the engine has to leave out.
    fn prepare(&mut self, plan: &BarPlan) -> Result<Box<Bar>, Failure> {
        let prepared = prepare(plan, self.sample_rate)?;
        for skipped in prepared.skipped {
            self.say_once(skipped.to_string());
        }
        Ok(prepared.bar)
    }

    fn say_once(&mut self, message: String) {
        if !self.reported.contains(&message) {
            // Nobody is reading the problems. The music goes on.
            let _ = writeln!(self.problems, "{message}");
            self.reported.insert(message);
        }
    }
}

fn send(feed: &mut Feed, bar: Box<Bar>, bar_lines: &mut impl Write) -> Result<(), Failure> {
    let mut waiting = feed.send(bar);
    while let Err(bar) = waiting {
        report(feed, bar_lines)?;
        sleep(POLL);
        waiting = feed.send(bar);
    }
    Ok(())
}

/// Write out the bar lines passed since the last call, and return the latest.
fn report(feed: &mut Feed, bar_lines: &mut impl Write) -> Result<Option<Played>, Failure> {
    let mut latest = None;
    while let Some(played) = feed.next_played() {
        let Played { bar, repeated, .. } = played;
        writeln!(bar_lines, r#"{{"bar":{bar},"repeated":{repeated}}}"#)?;
        latest = Some(played);
    }
    bar_lines.flush()?;
    Ok(latest)
}
