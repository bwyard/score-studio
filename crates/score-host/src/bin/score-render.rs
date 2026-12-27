//! Renders bar plans from standard input to a WAV file. See [`score_device::write_wav`].

#![forbid(unsafe_code)]

use score_device::{Failure, write_wav};
use score_samples::load;
use std::env;
use std::io::{stderr, stdin};
use std::path::{Path, PathBuf};

const SAMPLE_RATE: u32 = 48_000;

fn main() -> Result<(), Failure> {
    let path = env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("usage: score-render <file.wav>")?;
    let seconds = write_wav(
        &path,
        stdin().lock(),
        &mut stderr(),
        SAMPLE_RATE,
        |path, rate| load(Path::new(path), rate).map_err(|error| error.to_string()),
    )?;
    println!("{} ({seconds:.1} s)", path.display());
    Ok(())
}
