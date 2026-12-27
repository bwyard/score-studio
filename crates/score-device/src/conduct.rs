use crate::Failure;
use crate::preparer::{Preparer, silence_after};
use score_engine::{Bar, Feed, Played, Player, Sound, player};
use std::collections::VecDeque;
use std::io::{self, BufRead, Write};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::thread::{sleep, spawn};
use std::time::Duration;

const POLL: Duration = Duration::from_millis(5);

/// What plays the sound, for as long as it is held.
pub trait Output {
    /// What went wrong since the last call, to show to somebody.
    ///
    /// # Errors
    /// When it plays no more.
    fn check(&mut self) -> Result<Vec<String>, Failure>;
}

/// Play bar plans, one line of JSON each.
///
/// A bar can be sent again to change it, as long as it has not started. Writes one line of JSON to
/// `bar_lines` for every bar line passed: the bar, whether an older one plays again, the line
/// of `plans` that plays, counted from 0, and the sample at which it starts. When the input ends, plays what is left and stops.
///
/// A plan that cannot be played is explained in `problems`, and the last good bar plays again.
/// `load` reads a sound file at a sample rate, or says why it cannot. Each file is read once, before
/// the first bar that plays it. One that failed is tried again with every bar, so a file can be added
/// while the song plays. Bars wait while a file is read, so a long one can make a bar repeat.
///
/// `start` connects the player to a device, which plays until the [`Output`] it returns is dropped. That is given back at the end,
/// because the last bar line can be worked out before it is heard.
///
/// # Errors
/// When the first plan cannot be played, the device does not start or plays no more, or `bar_lines` is closed.
pub fn conduct<P: Output>(
    plans: impl BufRead + Send + 'static,
    bar_lines: &mut impl Write,
    problems: &mut impl Write,
    sample_rate: u32,
    load: impl FnMut(&str, u32) -> Result<Sound, String>,
    start: impl FnOnce(Player) -> Result<P, Failure>,
) -> Result<P, Failure> {
    let mut bars = Preparer::new(sample_rate, load, problems);
    let input = read_lines(plans);
    let first = input.recv().map_err(|_| "no bars to play")??;
    let (mut last, bar) = bars.read(&first)?;
    let (feed, player) = player(bar, sample_rate);
    let mut lines = Lines::new(feed);
    let mut playing = start(player)?;
    let mut number = 1;

    loop {
        lines.report(bar_lines)?;
        tell(&mut playing, &mut bars)?;
        match input.recv_timeout(POLL) {
            Ok(line) => {
                match bars.read(&line?) {
                    Ok((plan, bar)) => {
                        lines.send(bar, number, bar_lines, || tell(&mut playing, &mut bars))?;
                        last = plan;
                    }
                    Err(problem) => bars.say_once(format!("Bar not played: {problem}")),
                }
                number += 1;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    // An empty bar lets the last notes ring out. The bar after it is the first repeat.
    last = silence_after(&last);
    let silence = bars.prepare(&last)?;
    lines.send(silence, number, bar_lines, || tell(&mut playing, &mut bars))?;
    while lines
        .report(bar_lines)?
        .is_none_or(|played| played.bar <= last.bar)
    {
        tell(&mut playing, &mut bars)?;
        sleep(POLL);
    }
    Ok(playing)
}

/// Pass on what went wrong with the sound.
fn tell<L: FnMut(&str, u32) -> Result<Sound, String>, W: Write>(
    playing: &mut impl Output,
    bars: &mut Preparer<L, W>,
) -> Result<(), Failure> {
    for problem in playing.check()? {
        bars.say(&problem);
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

/// The player's feed, and which line of the input each bar in it came from.
struct Lines {
    feed: Feed,
    /// Revisions and their lines, from the one playing on.
    sent: VecDeque<(u64, u64)>,
}

impl Lines {
    /// The first bar has revision 0 and came from line 0.
    fn new(feed: Feed) -> Self {
        Self {
            feed,
            sent: VecDeque::from([(0, 0)]),
        }
    }

    fn send(
        &mut self,
        bar: Box<Bar>,
        line: u64,
        bar_lines: &mut impl Write,
        mut check: impl FnMut() -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        let mut waiting = self.feed.send(bar);
        loop {
            match waiting {
                Ok(revision) => {
                    self.sent.push_back((revision, line));
                    return Ok(());
                }
                Err(bar) => {
                    self.report(bar_lines)?;
                    // Without a device the queue would stay full.
                    check()?;
                    sleep(POLL);
                    waiting = self.feed.send(bar);
                }
            }
        }
    }

    /// Write out the bar lines passed since the last call, and return the latest.
    fn report(&mut self, bar_lines: &mut impl Write) -> Result<Option<Played>, Failure> {
        let mut latest = None;
        while let Some(played) = self.feed.next_played() {
            let line = self.line_of(played.revision);
            let Played {
                bar,
                repeated,
                sample,
                ..
            } = played;
            writeln!(
                bar_lines,
                r#"{{"bar":{bar},"repeated":{repeated},"line":{line},"sample":{sample}}}"#
            )?;
            latest = Some(played);
        }
        bar_lines.flush()?;
        Ok(latest)
    }

    /// Revisions only go up, so older ones are forgotten.
    fn line_of(&mut self, revision: u64) -> u64 {
        while self
            .sent
            .front()
            .is_some_and(|(older, _)| *older < revision)
        {
            self.sent.pop_front();
        }
        self.sent.front().map_or(0, |(_, line)| *line)
    }
}
