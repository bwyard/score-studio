//! The instruments. A voice is one sounding note, and holds a copy of the settings it started with,
//! so an edit never changes a note that is already playing.

mod bass303;
mod hihat808;
mod kick909;

use crate::params::Params;
use bass303::{Bass303, Bass303Settings};
use hihat808::{Hihat808, Hihat808Settings};
use kick909::{Kick909, Kick909Settings};
use prime_osc::{AdsrParams, AdsrStage, AdsrState};

/// What a note asks of an instrument.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    pub frequency: Option<f32>,
    /// Samples until release.
    pub gate: u32,
    pub accent: bool,
    pub slide: bool,
    pub seed: u32,
}

/// An instrument with its settings read from the plan.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Instrument {
    Kick909(Kick909Settings),
    Hihat808(Hihat808Settings),
    Bass303(Bass303Settings),
}

impl Instrument {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        match name {
            "kick909" => Some(Self::Kick909(Kick909Settings::read(params))),
            "hihat808" => Some(Self::Hihat808(Hihat808Settings::read(params, false))),
            "hihatopen808" => Some(Self::Hihat808(Hihat808Settings::read(params, true))),
            "bass-303" => Some(Self::Bass303(Bass303Settings::read(params))),
            _ => None,
        }
    }

    pub fn default_gain(&self) -> f32 {
        match self {
            Self::Kick909(_) => 0.9,
            Self::Hihat808(_) | Self::Bass303(_) => 0.7,
        }
    }

    /// Seconds until release when the plan does not say.
    pub fn default_seconds(&self) -> f32 {
        match self {
            Self::Kick909(_) | Self::Hihat808(_) => 0.0,
            Self::Bass303(settings) => settings.amp.attack + settings.amp.decay,
        }
    }

    /// True when a new note ends the one before it.
    pub fn one_note_at_a_time(&self) -> bool {
        matches!(self, Self::Bass303(_))
    }

    pub fn start(&self, note: Note) -> Voice {
        match self {
            Self::Kick909(settings) => Voice::Kick909(Kick909::start(*settings, note.seed)),
            Self::Hihat808(settings) => Voice::Hihat808(Hihat808::start(*settings)),
            Self::Bass303(settings) => Voice::Bass303(Bass303::start(*settings, note)),
        }
    }
}

/// One sounding note.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Voice {
    Kick909(Kick909),
    Hihat808(Hihat808),
    Bass303(Bass303),
}

impl Voice {
    /// The next sample, and the voice after it. `None` once the note has ended.
    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        match self {
            Self::Kick909(voice) => and_then(voice.step(sample_rate), Self::Kick909),
            Self::Hihat808(voice) => and_then(voice.step(sample_rate), Self::Hihat808),
            Self::Bass303(voice) => and_then(voice.step(sample_rate), Self::Bass303),
        }
    }

    /// Glide to the next note, if this one is being held for it.
    pub fn slide_to(self, note: Note, sample_rate: f32) -> Option<Self> {
        match self {
            Self::Bass303(voice) => voice.slide_to(note, sample_rate).map(Self::Bass303),
            Self::Kick909(_) | Self::Hihat808(_) => None,
        }
    }
}

fn and_then<V>((sample, voice): (f32, Option<V>), wrap: fn(V) -> Voice) -> (f32, Option<Voice>) {
    (sample, voice.map(wrap))
}

/// A rise and a fall to silence, for sounds that end by themselves.
fn hit_envelope(attack: f32, decay: f32) -> AdsrParams {
    AdsrParams {
        attack,
        decay,
        sustain: 0.0,
        release: 0.0,
    }
}

fn has_ended(envelope: &AdsrState) -> bool {
    match envelope.stage {
        AdsrStage::Sustain => envelope.value <= 0.0,
        AdsrStage::Done => true,
        AdsrStage::Attack | AdsrStage::Decay | AdsrStage::Release => false,
    }
}

/// Resonance of a low-pass or high-pass filter. Songs give it in decibels, as Web Audio does.
fn resonance(decibels: f32) -> f32 {
    10.0_f32.powf(decibels / 20.0)
}
