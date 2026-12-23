//! Plays bar plans from standard input. See [`score_device::conduct`].

#![forbid(unsafe_code)]

use score_device::{Failure, Speakers, conduct};
use std::io::{BufReader, stderr, stdin, stdout};

fn main() -> Result<(), Failure> {
    let speakers = Speakers::find()?;
    conduct(
        BufReader::new(stdin()),
        &mut stdout(),
        &mut stderr(),
        speakers.sample_rate(),
        |player| Ok(speakers.play(player, |error| eprintln!("audio: {error}"))?),
    )
}
