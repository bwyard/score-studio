//! Plays bar plans from standard input. See [`score_device::conduct`].

use score_device::{conduct, Failure, Speakers};
use std::io::{stderr, stdin, stdout, BufReader};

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
