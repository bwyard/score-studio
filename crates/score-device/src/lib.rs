//! Plays the engine through the default audio device, or renders it to a file.

#![forbid(unsafe_code)]

mod ahead;
mod conduct;
mod preparer;
mod render;
mod wav;

pub use ahead::{AHEAD, Ahead, Watch, ahead, delay_from};
pub use conduct::{Output, conduct};
pub use render::render;
pub use wav::write_wav;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{
    Device, ErrorKind, FromSample, SampleFormat, SizedSample, StreamConfig, SupportedStreamConfig,
};
use score_engine::Player;
use std::error::Error;
use std::fmt;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread::sleep;
use std::time::Duration;
use thiserror::Error as ThisError;

/// Anything that stops the music.
pub type Failure = Box<dyn Error>;

/// The most a device usually holds itself, after what is worked out ahead.
const HELD_BY_DEVICE: Duration = Duration::from_millis(50);

/// Why there is no sound.
#[derive(Debug, ThisError)]
pub enum DeviceError {
    /// No output device is connected.
    #[error("no audio output device found")]
    NoDevice,
    /// The device wants a sample format the player cannot write.
    #[error("the audio device wants {0} samples")]
    Format(SampleFormat),
    /// The operating system refused.
    #[error("the audio device failed: {0}")]
    System(#[from] cpal::Error),
    /// It gave no threads to work on.
    #[error("the engine could not start: {0}")]
    Threads(#[from] rayon::ThreadPoolBuildError),
}

/// The default output device.
#[derive(Debug)]
pub struct Speakers {
    device: Device,
    config: SupportedStreamConfig,
}

/// Sound that is playing. It stops when this is dropped.
pub struct Playing {
    #[expect(dead_code, reason = "held only to be dropped")]
    stream: cpal::Stream,
    delay: Duration,
    watch: Watch,
    errors: Receiver<cpal::Error>,
    /// The last thing the device complained about.
    complaint: Option<String>,
}

impl Playing {
    /// Stop after everything that is worked out has been heard.
    pub fn finish(self) {
        sleep(self.delay + HELD_BY_DEVICE);
    }

    /// Frames the device has taken since the start, see [`Watch::heard`].
    #[must_use]
    pub fn heard(&self) -> u64 {
        self.watch.heard()
    }

    /// Fade the sound out for good, see [`Watch::fade_out`]. It is silent when [`Playing::finish`] returns.
    pub fn fade_out(&self) {
        self.watch.fade_out();
    }
}

/// Whether a device that said this plays no more.
fn is_final(error: &cpal::Error) -> bool {
    match error.kind() {
        ErrorKind::DeviceNotAvailable | ErrorKind::HostUnavailable => true,
        // On Windows it only means that another device is the default now, and the old one plays on.
        ErrorKind::StreamInvalidated => !cfg!(windows),
        _ => false,
    }
}

/// What to tell somebody about an error that does not stop the sound.
fn explain(error: &cpal::Error) -> String {
    if error.kind() == ErrorKind::StreamInvalidated {
        "audio: another device is the default now. The sound stays on the old one until you start again".into()
    } else {
        format!("audio: {error}")
    }
}

/// Why no more sound is worked out. A device that gives up looks the same as a mistake in the engine, so what it
/// complained about comes first.
fn stopped(failure: Failure, complaint: Option<&str>) -> Failure {
    complaint.map_or(failure, |complaint| {
        format!("the sound stopped. The last problem was: {complaint}").into()
    })
}

impl Output for Playing {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        let (gone, passing): (Vec<_>, Vec<_>) = self.errors.try_iter().partition(is_final);
        if let Some(error) = gone.first() {
            return Err(format!("the audio device is gone ({error}). Start again to play on the one that is there now").into());
        }
        let mut problems: Vec<_> = passing.iter().map(explain).collect();
        self.complaint = problems.last().cloned().or(self.complaint.take());
        let watched = self.watch.check();
        problems.extend(watched.map_err(|failure| stopped(failure, self.complaint.as_deref()))?);
        Ok(problems)
    }
}

impl fmt::Debug for Playing {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Playing").finish_non_exhaustive()
    }
}

impl Speakers {
    /// # Errors
    /// When there is no output device, or it does not answer.
    pub fn find() -> Result<Self, DeviceError> {
        let device = cpal::default_host()
            .default_output_device()
            .ok_or(DeviceError::NoDevice)?;
        let config = device.default_output_config()?;
        Ok(Self { device, config })
    }

    /// The rate bars must be prepared for.
    #[must_use]
    pub fn sample_rate(&self) -> u32 {
        self.config.sample_rate()
    }

    /// Start playing, with the sound worked out `delay` ahead, usually [`AHEAD`].
    ///
    /// # Errors
    /// When the device does not start.
    pub fn play(&self, player: Player, delay: Duration) -> Result<Playing, DeviceError> {
        let (ahead, watch) = ahead(player, self.sample_rate(), delay)?;
        let (tell, errors) = channel();
        let stream = match self.config.sample_format() {
            SampleFormat::F32 => self.start::<f32>(ahead, tell),
            SampleFormat::I16 => self.start::<i16>(ahead, tell),
            SampleFormat::I32 => self.start::<i32>(ahead, tell),
            SampleFormat::U16 => self.start::<u16>(ahead, tell),
            format => Err(DeviceError::Format(format)),
        }?;
        Ok(Playing {
            stream,
            delay,
            watch,
            errors,
            complaint: None,
        })
    }

    fn start<T: SizedSample + FromSample<f32>>(
        &self,
        mut ahead: Ahead,
        tell: Sender<cpal::Error>,
    ) -> Result<cpal::Stream, DeviceError> {
        let config: StreamConfig = self.config.into();
        let channels = usize::from(config.channels);
        let stream = self.device.build_output_stream(
            config,
            move |output: &mut [T], _: &cpal::OutputCallbackInfo| ahead.fill(output, channels),
            move |error| {
                // Nobody listens any more once the sound is being stopped.
                let _ = tell.send(error);
            },
            None,
        )?;
        stream.play()?;
        Ok(stream)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_device_that_is_gone_ends_the_music() {
        let ends = |kind: ErrorKind| is_final(&kind.into());
        assert!(ends(ErrorKind::DeviceNotAvailable));
        assert!(ends(ErrorKind::HostUnavailable));
        assert!(!ends(ErrorKind::DeviceChanged));
        assert!(!ends(ErrorKind::Xrun));
        assert_eq!(ends(ErrorKind::StreamInvalidated), !cfg!(windows));
    }

    #[test]
    fn another_default_device_is_explained() {
        let said = explain(&ErrorKind::StreamInvalidated.into());
        assert!(said.contains("stays on the old one"), "{said}");
        let said = explain(&ErrorKind::Xrun.into());
        assert!(!said.contains("stays on the old one"), "{said}");
    }

    #[test]
    fn the_engine_is_not_blamed_for_a_device_that_complained() {
        let why = |complaint| stopped("a mistake".into(), complaint).to_string();
        assert_eq!(why(None), "a mistake");
        assert!(why(Some("audio: broken")).ends_with("audio: broken"));
    }
}
