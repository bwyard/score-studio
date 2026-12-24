//! Plays bar plans from standard input. See [`score_device::conduct`].
//!
//! `--ahead 40` works the sound out 40 ms before it is heard.

#![forbid(unsafe_code)]

use score_device::{AHEAD, Failure, Speakers, conduct};
use score_samples::load;
use std::io::{BufReader, stderr, stdin, stdout};
use std::path::Path;
use std::time::Duration;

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
        |player| Ok(speakers.play(player, delay, |error| eprintln!("audio: {error}"))?),
    )?;
    playing.finish();
    Ok(())
}

fn delay_from(args: &[String]) -> Result<Duration, Failure> {
    match args {
        [] => Ok(AHEAD),
        [name, milliseconds] if name == "--ahead" => {
            Ok(Duration::from_millis(milliseconds.parse()?))
        }
        _ => Err("usage: score-play [--ahead <milliseconds>]".into()),
    }
}
