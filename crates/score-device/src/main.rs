//! Plays bar plans from standard input. See [`score_device::conduct`].

#![forbid(unsafe_code)]

use score_device::{Failure, Speakers, conduct};
use score_samples::load;
use std::io::{BufReader, stderr, stdin, stdout};
use std::path::Path;

fn main() -> Result<(), Failure> {
    let speakers = Speakers::find()?;
    conduct(
        BufReader::new(stdin()),
        &mut stdout(),
        &mut stderr(),
        speakers.sample_rate(),
        |path, sample_rate| load(Path::new(path), sample_rate).map_err(|error| error.to_string()),
        |player| Ok(speakers.play(player, |error| eprintln!("audio: {error}"))?),
    )
}
