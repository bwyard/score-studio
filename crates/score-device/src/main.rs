//! Plays bar plans from standard input. See [`score_device::conduct`].
//!
//! `--ahead 40` works the sound out 40 ms before it is heard.

#![forbid(unsafe_code)]

use score_device::{Failure, Speakers, conduct, delay_from};
use score_samples::load;
use std::io::{BufReader, stderr, stdin, stdout};
use std::path::Path;

#[expect(
    clippy::bufreader_stdin,
    reason = "a locked stdin cannot move to the thread that reads it"
)]
fn main() -> Result<(), Failure> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let delay = delay_from(&args)?;
    let speakers = Speakers::find()?;
    let playing = conduct(
        BufReader::new(stdin()),
        &mut stdout(),
        &mut stderr(),
        speakers.sample_rate(),
        |path, sample_rate| load(Path::new(path), sample_rate).map_err(|error| error.to_string()),
        |player| Ok(speakers.play(player, delay)?),
    )?;
    playing.finish();
    Ok(())
}
