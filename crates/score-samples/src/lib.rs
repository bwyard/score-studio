//! Reads sound files into memory for the engine: WAV, AIFF, FLAC, MP3 and Ogg Vorbis.

#![forbid(unsafe_code)]

use rubato::audioadapter_buffers::owned::InterleavedOwned;
use rubato::{Fft, FixedSync, Resampler};
use score_engine::{Frame, Sound};
use std::fs;
use std::io::{Cursor, ErrorKind};
use std::ops::RangeInclusive;
use std::panic::catch_unwind;
use std::path::Path;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::{MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;
use thiserror::Error as ThisError;

/// A longer sound would fill the memory.
const MOST_MINUTES: usize = 10;
/// Beyond these a file is damaged, and changing its rate would take minutes.
const SAMPLE_RATES: RangeInclusive<u32> = 1_000..=768_000;
/// Frames the resampler works on at a time.
const BLOCK: usize = 1024;

/// Why a sound file cannot be played.
#[derive(Debug, ThisError)]
pub enum LoadError {
    /// The path leads nowhere.
    #[error("there is no such file")]
    Missing,
    /// The file is there, but cannot be opened or read.
    #[error("{0}")]
    Unreadable(std::io::Error),
    /// No format this reads.
    #[error("not a sound file this can read ({0})")]
    NotASound(Error),
    /// A sound file without a single sample.
    #[error("there is no sound in it")]
    Empty,
    /// It would take too much memory.
    #[error("longer than {MOST_MINUTES} minutes")]
    TooLong,
    /// It stops making sense part of the way through.
    #[error("it is damaged")]
    Damaged,
    /// The file claims a sample rate nothing records at.
    #[error("a sample rate of {0} Hz makes no sense")]
    Rate(u32),
    /// It cannot be turned into the sample rate the engine plays at.
    #[error("cannot change its sample rate from {from} to {to}: {reason}")]
    SampleRate {
        /// The rate of the file, in Hz.
        from: u32,
        /// The rate that was asked for, in Hz.
        to: u32,
        /// What the resampler says.
        reason: String,
    },
}

/// Read a sound file, at the sample rate the engine plays at.
///
/// Takes a while for a long file, so call it away from the audio thread.
///
/// # Errors
/// When the file is missing, is not a sound, or is too long.
pub fn load(path: &Path, sample_rate: u32) -> Result<Sound, LoadError> {
    let kind = path.extension().and_then(|kind| kind.to_str());
    let bytes = fs::read(path).map_err(|error| match error.kind() {
        ErrorKind::NotFound => LoadError::Missing,
        _ => LoadError::Unreadable(error),
    })?;
    Ok(Sound::new(read(bytes, kind, sample_rate)?))
}

/// The sound in the bytes of a file. `kind` is the ending of its name, and only a hint.
///
/// Mono plays on both sides. Of more than two channels, the first two are kept.
///
/// # Errors
/// When the bytes are not a sound, or one that is too long.
pub fn read(bytes: Vec<u8>, kind: Option<&str>, sample_rate: u32) -> Result<Vec<Frame>, LoadError> {
    let kind = kind.map(str::to_string);
    // The decoders can panic on a damaged file, and that must not stop the music.
    let decoded =
        catch_unwind(|| decode(bytes, kind.as_deref())).unwrap_or(Err(LoadError::Damaged))?;
    if decoded.frames.is_empty() {
        return Err(LoadError::Empty);
    }
    if !SAMPLE_RATES.contains(&decoded.sample_rate) {
        return Err(LoadError::Rate(decoded.sample_rate));
    }
    resample(decoded, sample_rate)
}

struct Decoded {
    frames: Vec<Frame>,
    sample_rate: u32,
}

fn decode(bytes: Vec<u8>, kind: Option<&str>) -> Result<Decoded, LoadError> {
    let mut hint = Hint::new();
    if let Some(kind) = kind {
        hint.with_extension(kind);
    }
    let source = MediaSourceStream::new(
        Box::new(Cursor::new(bytes)),
        MediaSourceStreamOptions::default(),
    );
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            source,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(LoadError::NotASound)?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or(LoadError::Empty)?;
    let track_id = track.id;
    let codec = track
        .codec_params
        .as_ref()
        .and_then(|params| params.audio())
        .ok_or(LoadError::Empty)?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(codec, &AudioDecoderOptions::default())
        .map_err(LoadError::NotASound)?;

    let mut sound = Decoded {
        frames: Vec::new(),
        sample_rate: 0,
    };
    let mut samples: Vec<f32> = Vec::new();
    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => return Ok(sound),
            // A file that was cut short plays as far as it goes.
            Err(Error::IoError(error)) if error.kind() == ErrorKind::UnexpectedEof => {
                return Ok(sound);
            }
            Err(error) => return Err(LoadError::NotASound(error)),
        };
        if packet.track_id != track_id {
            continue;
        }
        let audio = match decoder.decode(&packet) {
            Ok(audio) => audio,
            // One damaged piece does not spoil the rest.
            Err(Error::DecodeError(_)) => continue,
            Err(error) => return Err(LoadError::NotASound(error)),
        };
        let sample_rate = audio.spec().rate();
        let channels = audio.spec().channels().count().max(1);
        audio.copy_to_vec_interleaved(&mut samples);
        sound.sample_rate = sample_rate;
        sound
            .frames
            .extend(samples.chunks_exact(channels).map(stereo));
        if sound.frames.len() / 60 / (sample_rate.max(1) as usize) >= MOST_MINUTES {
            return Err(LoadError::TooLong);
        }
    }
}

fn stereo(channels: &[f32]) -> Frame {
    match channels {
        [left, right, ..] => [*left, *right],
        [mono] => [*mono; 2],
        [] => [0.0; 2],
    }
}

fn resample(decoded: Decoded, sample_rate: u32) -> Result<Vec<Frame>, LoadError> {
    let Decoded {
        frames,
        sample_rate: from,
    } = decoded;
    if from == sample_rate {
        return Ok(frames);
    }
    let failed = |reason: String| LoadError::SampleRate {
        from,
        to: sample_rate,
        reason,
    };
    let count = frames.len();
    let input = InterleavedOwned::new_from(frames.into_flattened(), 2, count)
        .map_err(|error| failed(error.to_string()))?;
    let output = Fft::<f32>::new(
        from as usize,
        sample_rate as usize,
        BLOCK,
        2,
        FixedSync::Both,
    )
    .map_err(|error| failed(error.to_string()))?
    .process_all(&input, count, None)
    .map_err(|error| failed(error.to_string()))?;
    Ok(output.take_data().as_chunks::<2>().0.to_vec())
}
