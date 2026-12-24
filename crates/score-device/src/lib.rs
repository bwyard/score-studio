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
}

impl Playing {
    /// Stop after everything that is worked out has been heard.
    pub fn finish(self) {
        sleep(self.delay + HELD_BY_DEVICE);
    }
}

/// Whether a device that said this plays no more.
fn is_final(error: &cpal::Error) -> bool {
    matches!(
        error.kind(),
        ErrorKind::DeviceNotAvailable | ErrorKind::HostUnavailable | ErrorKind::StreamInvalidated
    )
}

impl Output for Playing {
    fn check(&mut self) -> Result<Vec<String>, Failure> {
        let (gone, passing): (Vec<_>, Vec<_>) = self.errors.try_iter().partition(is_final);
        if let Some(error) = gone.first() {
            return Err(format!("the audio device is gone ({error}). Start again to play on the one that is there now").into());
        }
        let problems = passing.iter().map(|error| format!("audio: {error}"));
        Ok(problems.chain(self.watch.check()?).collect())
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
