//! Plays the engine through the default audio device, or renders it to a file.

#![forbid(unsafe_code)]

mod ahead;
mod conduct;
mod preparer;
mod render;
mod wav;

pub use ahead::{AHEAD, Ahead, ahead};
pub use conduct::conduct;
pub use render::render;
pub use wav::write_wav;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, FromSample, SampleFormat, SizedSample, StreamConfig, SupportedStreamConfig};
use score_engine::Player;
use std::error::Error;
use std::fmt;
use thiserror::Error as ThisError;

/// Anything that stops the music.
pub type Failure = Box<dyn Error>;

/// Samples converted at a time for devices that do not take `f32`.
const CHUNK: usize = 1_024;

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
}

/// The default output device.
#[derive(Debug)]
pub struct Speakers {
    device: Device,
    config: SupportedStreamConfig,
}

/// Sound that is playing. It stops when this is dropped.
pub struct Playing(#[expect(dead_code, reason = "held only to be dropped")] cpal::Stream);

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

    /// Start playing, a little [`AHEAD`]. `report` receives problems while playing, on a thread of its own or the
    /// audio thread, depending on the system.
    ///
    /// # Errors
    /// When the device does not start.
    pub fn play(
        &self,
        player: Player,
        report: impl Fn(String) + Clone + Send + 'static,
    ) -> Result<Playing, DeviceError> {
        let player = ahead(player, self.sample_rate(), report.clone());
        let report = move |error: cpal::Error| report(error.to_string());
        match self.config.sample_format() {
            SampleFormat::F32 => self.start::<f32>(player, report),
            SampleFormat::I16 => self.start::<i16>(player, report),
            SampleFormat::I32 => self.start::<i32>(player, report),
            SampleFormat::U16 => self.start::<u16>(player, report),
            format => Err(DeviceError::Format(format)),
        }
    }

    fn start<T: SizedSample + FromSample<f32>>(
        &self,
        mut player: Ahead,
        report: impl FnMut(cpal::Error) + Send + 'static,
    ) -> Result<Playing, DeviceError> {
        let config: StreamConfig = self.config.into();
        let channels = usize::from(config.channels).max(1);
        let mut samples = vec![0.0; CHUNK / channels * channels];
        let stream = self.device.build_output_stream(
            config,
            move |output: &mut [T], _: &cpal::OutputCallbackInfo| {
                for block in output.chunks_mut(samples.len()) {
                    if let Some(samples) = samples.get_mut(..block.len()) {
                        player.fill(samples, channels);
                        for (place, sample) in block.iter_mut().zip(samples) {
                            *place = T::from_sample(*sample);
                        }
                    }
                }
            },
            report,
            None,
        )?;
        stream.play()?;
        Ok(Playing(stream))
    }
}
