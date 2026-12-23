use crate::{Failure, render};
use hound::{SampleFormat, WavSpec, WavWriter};
use score_engine::Sound;
use std::fs::{self, File};
use std::io::{BufRead, BufWriter, Write};
use std::path::Path;

/// Full level in 24 bits.
const FULL: f32 = 8_388_607.0;

/// [`render`] bar plans to a 24-bit stereo WAV file, and return its length in seconds.
///
/// It is written beside `path`, as `.wav.part`, and moved there once it is whole. A failure leaves an
/// earlier file as it was.
///
/// # Errors
/// When the file is not called `.wav`, so a song is never overwritten by mistake, when it cannot be
/// written, or when the bars cannot be rendered.
pub fn write_wav(
    path: &Path,
    plans: impl BufRead,
    problems: &mut impl Write,
    sample_rate: u32,
    load: impl FnMut(&str, u32) -> Result<Sound, String>,
) -> Result<f64, Failure> {
    if path
        .extension()
        .is_none_or(|kind| !kind.eq_ignore_ascii_case("wav"))
    {
        return Err(format!("{} does not end in .wav", path.display()).into());
    }
    let part = path.with_extension("wav.part");
    let written = write_whole(&part, plans, problems, sample_rate, load)
        .and_then(|seconds| Ok(fs::rename(&part, path).map(|()| seconds)?));
    if written.is_err() {
        // It may not exist, and the first failure is the one to explain.
        let _ = fs::remove_file(&part);
    }
    written
}

fn write_whole(
    path: &Path,
    plans: impl BufRead,
    problems: &mut impl Write,
    sample_rate: u32,
    load: impl FnMut(&str, u32) -> Result<Sound, String>,
) -> Result<f64, Failure> {
    let spec = WavSpec {
        channels: 2,
        sample_rate,
        bits_per_sample: 24,
        sample_format: SampleFormat::Int,
    };
    // Made when there is something to write, so a song that cannot be played leaves no file.
    let mut file: Option<WavWriter<BufWriter<File>>> = None;
    render(plans, problems, sample_rate, load, |frame| {
        let writer = match &mut file {
            Some(writer) => writer,
            none => none.insert(WavWriter::create(path, spec)?),
        };
        for sample in frame {
            writer.write_sample(in_24_bits(sample))?;
        }
        Ok(())
    })?;
    let writer = file.ok_or("no sound to write")?;
    let seconds = f64::from(writer.duration()) / f64::from(sample_rate);
    writer.finalize()?;
    Ok(seconds)
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "within 24 bits, because the engine never passes 1"
)]
fn in_24_bits(sample: f32) -> i32 {
    (sample.clamp(-1.0, 1.0) * FULL).round() as i32
}
