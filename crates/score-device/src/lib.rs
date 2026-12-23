//! Plays the engine through the default audio device.

mod conduct;

pub use conduct::{conduct, Failure};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, FromSample, SampleFormat, SizedSample, StreamConfig, SupportedStreamConfig};
use score_engine::Player;
use std::fmt;

/// Samples converted at a time for devices that do not take `f32`.
const CHUNK: usize = 1_024;

/// Why there is no sound.
#[derive(Debug)]
pub enum DeviceError {
    /// No output device is connected.
    NoDevice,
    /// The device wants a sample format the player cannot write.
    Format(SampleFormat),
    /// The operating system refused.
    System(cpal::Error),
}

impl fmt::Display for DeviceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoDevice => write!(f, "no audio output device found"),
            Self::Format(format) => write!(f, "the audio device wants {format} samples"),
            Self::System(error) => write!(f, "the audio device failed: {error}"),
        }
    }
}

impl std::error::Error for DeviceError {}

impl From<cpal::Error> for DeviceError {
    fn from(error: cpal::Error) -> Self {
        Self::System(error)
    }
}

/// The default output device.
pub struct Speakers {
    device: Device,
    config: SupportedStreamConfig,
}

/// Sound that is playing. It stops when this is dropped.
pub struct Playing(#[allow(dead_code)] cpal::Stream);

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
    pub fn sample_rate(&self) -> u32 {
        self.config.sample_rate()
    }

    /// Start playing. `report` receives problems while playing, on a thread of its own or the audio
    /// thread, depending on the system.
    ///
    /// # Errors
    /// When the device does not start.
    pub fn play(
        &self,
        player: Player,
        report: impl FnMut(cpal::Error) + Send + 'static,
    ) -> Result<Playing, DeviceError> {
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
        mut player: Player,
        report: impl FnMut(cpal::Error) + Send + 'static,
    ) -> Result<Playing, DeviceError> {
        let config: StreamConfig = self.config.into();
        let channels = usize::from(config.channels).max(1);
        let mut samples = vec![0.0; CHUNK / channels * channels];
        let stream = self.device.build_output_stream(
            config,
            move |output: &mut [T], _: &cpal::OutputCallbackInfo| {
                for block in output.chunks_mut(samples.len()) {
                    let samples = &mut samples[..block.len()];
                    player.fill(samples, channels);
                    for (place, sample) in block.iter_mut().zip(samples) {
                        *place = T::from_sample(*sample);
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
