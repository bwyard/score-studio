//! The instruments. A voice is one sounding note, and holds a copy of the settings it started with,
//! so an edit never changes a note that is already playing.

mod bass303;
mod bass808;
mod blown;
mod bowed;
mod brass;
mod clap909;
mod cowbell808;
mod cymbal;
mod fm;
mod fm6;
mod harmonics;
mod hihat;
mod hihat808;
mod kick;
mod kick808;
mod kick909;
mod line;
mod noise;
mod piano;
mod pickup;
mod rain;
mod sample;
mod skin;
mod snare;
mod snare909;
mod stack;
mod strike;
mod string_machine;
mod synth;
mod theremin;
mod waveguide;

use crate::convert::{approximate, whole};
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::{Frame, Sound};
use bass303::{Bass303, Bass303Settings};
use bass808::{Bass808, Bass808Settings};
use blown::{Blown, BlownSettings};
use bowed::{Bowed, BowedSettings};
use brass::{Brass, BrassSettings};
use clap909::{Clap909, Clap909Settings};
use cowbell808::{Cowbell808, Cowbell808Settings};
use cymbal::{Cymbal, CymbalSettings};
use fm::{Fm, FmSettings};
use fm6::{Fm6, Fm6Settings};
use harmonics::{Organ, Plucked, StringSettings};
use hihat::{Hihat, HihatSettings};
use hihat808::{Hihat808, Hihat808Settings};
use kick::{Kick, KickSettings};
use kick808::{Kick808, Kick808Settings};
use kick909::{Kick909, Kick909Settings};
use noise::{Noise, NoiseSettings};
use piano::{Piano, PianoSettings};
use pickup::{Pickup, PickupSettings};
use prime_osc::{AdsrStage, AdsrState, pulse_step};
use prime_random::prng_next;
use rain::{Rain, RainSettings};
use sample::{Sample, SampleSettings};
use skin::{Skin, SkinSettings};
use snare::{Snare, SnareSettings};
use snare909::{Snare909, Snare909Settings};
use stack::{Stack, StackSettings};
use string_machine::{StringMachine, StringMachineSettings};
use synth::{Synth, SynthSettings};
use theremin::{Theremin, ThereminSettings};

/// The most notes any instrument plays at once.
pub const MOST_NOTES: u32 = 16;

/// Every instrument that plays notes by itself.
pub const NAMES: [&str; 59] = [
    "acoustic-guitar",
    "arp",
    "bass-303",
    "bass-guitar",
    "bass808",
    "blown",
    "bowed",
    "clap909",
    "clavinet",
    "conga",
    "cowbell808",
    "crash",
    "donk",
    "dx7-lead",
    "flugelhorn",
    "fm6",
    "fmsynth",
    "french-horn",
    "guitar",
    "hammond",
    "hihat",
    "hihat808",
    "hihat909",
    "hihatopen808",
    "hihatopen909",
    "hoover",
    "karplus",
    "kick",
    "kick808",
    "kick909",
    "kickHardcore",
    "kickHardstyle",
    "noise",
    "pad",
    "piano",
    "pluck",
    "rain",
    "reese",
    "rhodes",
    "ride",
    "rimshot",
    "sax",
    "shaker",
    "snare",
    "snare909",
    "stab",
    "stringmachine",
    "subsynth",
    "supersaw",
    "synclead",
    "synth",
    "tambourine",
    "theremin",
    "tom",
    "trombone",
    "trumpet",
    "wavetable",
    "wobble",
    "wurlitzer",
];

/// What a sound without a clear pitch counts as, so that a C4 plays it as it is.
const MIDDLE_C: f32 = 261.625_58;

/// What a note asks of an instrument.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    /// In Hz. A drum has none, and other instruments play their usual pitch without one.
    pub frequency: Option<f32>,
    /// How many times higher than that it plays, or than the pitch of its own that a drum has.
    pub bend: f32,
    /// Samples until release.
    pub gate: u32,
    /// How hard it is played, where 1 is as usual. How loud that is has been worked out already.
    pub velocity: f32,
    /// Louder and brighter on a bass-303.
    pub accent: bool,
    /// Glides into the next note, if it is still held then.
    pub slide: bool,
    /// For everything that is a little different in every hit.
    pub seed: u32,
    /// Seconds since the song began, at the tempo of its bar.
    pub time: f64,
}

/// Why an instrument cannot be played.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Missing {
    /// There is none with this name.
    Instrument,
    /// The file it plays cannot be read.
    Sound {
        /// As the song has it.
        path: String,
        /// What went wrong.
        reason: String,
    },
}

/// An instrument with its settings.
#[derive(Clone, Copy, Debug, PartialEq)]
#[expect(missing_docs, reason = "each is named after what it plays")]
pub enum Instrument {
    Kick(KickSettings),
    /// Also the hard ones, which are the same sine pressed into a distortion.
    Kick808(Kick808Settings),
    Kick909(Kick909Settings),
    Snare(SnareSettings),
    Snare909(Snare909Settings),
    Clap909(Clap909Settings),
    Cowbell808(Cowbell808Settings),
    Hihat(HihatSettings),
    Hihat808(Hihat808Settings),
    /// Hats of the TR-909, crash, ride, shaker and tambourine.
    Cymbal(CymbalSettings),
    /// Tom, conga and rimshot.
    Skin(SkinSettings),
    Synth(SynthSettings),
    Bass303(Bass303Settings),
    Bass808(Bass808Settings),
    Noise(NoiseSettings),
    Piano(PianoSettings),
    Sax(SynthSettings),
    Theremin(ThereminSettings),
    Brass(BrassSettings),
    /// Violin, viola, cello and double bass.
    Bowed(BowedSettings),
    /// Flute and clarinet.
    Blown(BlownSettings),
    /// Drops that fall by chance.
    Rain(RainSettings),
    /// Electric pianos.
    Pickup(PickupSettings),
    /// Pads, supersaws, stabs: oscillators a little out of tune through one filter.
    Stack(StackSettings),
    /// Saws an octave apart through an ensemble.
    StringMachine(StringMachineSettings),
    Fm(FmSettings),
    /// Six operators in one of 32 layouts.
    Fm6(Fm6Settings),
    Plucked(StringSettings),
    Organ,
    Sample(SampleSettings),
    /// Plays no notes. What other tracks send here goes through its effects.
    Bus,
}

impl Instrument {
    /// `sound` is only asked for by an instrument that plays one.
    pub fn read(
        name: &str,
        params: Params,
        sound: impl FnOnce(Params) -> Result<Sound, Missing>,
    ) -> Result<Self, Missing> {
        match name {
            "kick" => Ok(Self::Kick(KickSettings::read(params))),
            "kick808" => Ok(Self::Kick808(Kick808Settings::machine(params))),
            "kickHardstyle" => Ok(Self::Kick808(Kick808Settings::hardstyle(params))),
            "kickHardcore" => Ok(Self::Kick808(Kick808Settings::hardcore(params))),
            "snare909" => Ok(Self::Snare909(Snare909Settings::read(params))),
            "clap909" => Ok(Self::Clap909(Clap909Settings::read(params))),
            "cowbell808" => Ok(Self::Cowbell808(Cowbell808Settings::read(params))),
            "arp" => Ok(Self::Synth(SynthSettings::arp(params))),
            "subsynth" => Ok(Self::Stack(StackSettings::subsynth(params))),
            "stringmachine" => Ok(Self::StringMachine(StringMachineSettings::read(params))),
            "hammond" => Ok(Self::Organ),
            "donk" => Ok(Self::Fm6(Fm6Settings::donk(params))),
            "bass808" => Ok(Self::Bass808(Bass808Settings::read(params))),
            "noise" => Ok(Self::Noise(NoiseSettings::read(params))),
            "piano" => Ok(Self::Piano(PianoSettings::read(params))),
            "fm6" => Ok(Self::Fm6(Fm6Settings::read(params))),
            "kick909" => Ok(Self::Kick909(Kick909Settings::read(params))),
            "snare" => Ok(Self::Snare(SnareSettings::read(params))),
            "hihat" => Ok(Self::Hihat(HihatSettings::read(params))),
            "hihat808" => Ok(Self::Hihat808(Hihat808Settings::read(params, false))),
            "hihatopen808" => Ok(Self::Hihat808(Hihat808Settings::read(params, true))),
            "synth" => Ok(Self::Synth(SynthSettings::synth(params))),
            "bass-303" => Ok(Self::Bass303(Bass303Settings::read(params))),
            "bowed" => Ok(Self::Bowed(BowedSettings::read(params))),
            "blown" => Ok(Self::Blown(BlownSettings::read(params))),
            "rain" => Ok(Self::Rain(RainSettings::read(params))),
            "sax" => Ok(Self::Sax(SynthSettings::sax(params))),
            "theremin" => Ok(Self::Theremin(ThereminSettings::read(params))),
            "bus" => Ok(Self::Bus),
            "sample" => {
                sound(params).map(|sound| Self::Sample(SampleSettings::read(params, sound)))
            }
            _ => StackSettings::read(name, params)
                .map(Self::Stack)
                .or_else(|| FmSettings::read(name, params).map(Self::Fm))
                .or_else(|| StringSettings::read(name, params).map(Self::Plucked))
                .or_else(|| BrassSettings::read(name, params).map(Self::Brass))
                .or_else(|| PickupSettings::read(name, params).map(Self::Pickup))
                .or_else(|| CymbalSettings::read(name, params).map(Self::Cymbal))
                .or_else(|| SkinSettings::read(name, params).map(Self::Skin))
                .ok_or(Missing::Instrument),
        }
    }

    /// How loud it is unless a song says otherwise, so that all are about as loud as each other.
    #[must_use]
    pub fn default_gain(&self) -> f32 {
        match self {
            Self::Kick(_) => 0.85,
            Self::Kick808(_) | Self::Kick909(_) => 0.9,
            Self::Snare(_) | Self::Snare909(_) | Self::Clap909(_) => 0.5,
            Self::Hihat(_)
            | Self::Synth(_)
            | Self::Stack(_)
            | Self::StringMachine(_)
            | Self::Fm(_)
            | Self::Fm6(_)
            | Self::Noise(_)
            | Self::Piano(_)
            | Self::Brass(_)
            | Self::Bowed(_)
            | Self::Blown(_)
            | Self::Rain(_)
            | Self::Pickup(_) => 0.25,
            Self::Organ => 0.22,
            Self::Hihat808(_)
            | Self::Cymbal(_)
            | Self::Skin(_)
            | Self::Bass303(_)
            | Self::Bass808(_)
            | Self::Cowbell808(_) => 0.7,
            Self::Plucked(settings) => settings.volume,
            Self::Sax(_) => 0.8,
            Self::Theremin(_) => 0.17,
            Self::Sample(_) | Self::Bus => 1.0,
        }
    }

    /// Seconds until release when the plan does not say.
    #[must_use]
    pub fn default_seconds(&self) -> f32 {
        match self {
            Self::Bass303(settings) => settings.amp.attack + settings.amp.decay,
            Self::Synth(settings) | Self::Sax(settings) => {
                settings.level.attack + settings.level.decay
            }
            Self::Stack(settings) => settings.level.attack + settings.level.decay,
            Self::StringMachine(settings) => settings.level.attack + settings.level.decay,
            Self::Fm(settings) => settings.level.attack + settings.level.decay,
            Self::Fm6(settings) => settings.level.attack + settings.level.decay,
            Self::Bass808(settings) => settings.level.attack + settings.level.decay,
            Self::Noise(settings) => settings.level.attack + settings.level.decay,
            Self::Brass(settings) => settings.level.attack + settings.level.decay,
            Self::Bowed(settings) => settings.level.attack + settings.level.decay,
            Self::Blown(settings) => settings.level.attack + settings.level.decay,
            Self::Rain(settings) => settings.level.attack + settings.level.decay,
            Self::Pickup(settings) => settings.attack + settings.held,
            // A plucked string rings out, the lowest ones a few times longer.
            Self::Plucked(settings) => 4.0 * settings.length,
            Self::Piano(settings) => 4.0 * settings.length,
            Self::Organ => 0.25,
            _ => 0.0,
        }
    }

    /// True when its pitch can move while it plays.
    #[must_use]
    pub fn can_bend(&self) -> bool {
        !matches!(self, Self::Bus)
    }

    /// The pitch in Hz that a drum or a sound file has by itself. The others play the pitch of their note.
    #[must_use]
    pub fn own_pitch(&self) -> Option<f32> {
        match self {
            Self::Kick(settings) => Some(settings.hz),
            Self::Kick808(settings) => Some(settings.end_hz),
            Self::Kick909(settings) => Some(settings.end_hz),
            Self::Snare(_) => Some(snare::PITCH),
            Self::Snare909(_) => Some(snare909::PITCH),
            Self::Cowbell808(_) => Some(cowbell808::PITCH),
            Self::Skin(settings) => Some(settings.pitch()),
            Self::Clap909(_)
            | Self::Hihat(_)
            | Self::Hihat808(_)
            | Self::Cymbal(_)
            | Self::Sample(_) => Some(MIDDLE_C),
            _ => None,
        }
        .map(|hz| hz.max(1.0))
    }

    /// True when it slides between notes in a way of its own, instead of the one all others share.
    #[must_use]
    pub fn slides_by_itself(&self) -> bool {
        matches!(self, Self::Bass303(_) | Self::Theremin(_))
    }

    /// The highest that its waves get before the filter is said to ring, where the loudest usual ones are from 1 for a synth
    /// to 2.8 for a wobble far out of tune. The others have no filter that can.
    #[must_use]
    pub fn ringing(&self) -> f32 {
        match self {
            Self::Synth(_) | Self::Sax(_) => 1.6,
            Self::Noise(_) => 2.5,
            Self::Bass303(_) => 3.0,
            Self::Stack(_) => 3.2,
            _ => f32::INFINITY,
        }
    }

    /// The resonance of its filter, if more of that makes it louder.
    #[must_use]
    pub fn decibels(&self) -> Option<f32> {
        match self {
            Self::Synth(settings) | Self::Sax(settings) => settings.decibels(),
            Self::Bass303(settings) => Some(settings.decibels()),
            Self::Stack(settings) => settings.filter.decibels(),
            Self::Noise(settings) => settings.filter.decibels(),
            _ => None,
        }
    }

    /// True when it has a filter that a song can move. The others may follow a filter too, but only one that is turned by
    /// hand.
    #[must_use]
    pub fn has_filter(&self) -> bool {
        match self {
            Self::Synth(settings) | Self::Sax(settings) => settings.has_filter(),
            Self::Bass303(_) | Self::Stack(_) | Self::Noise(_) => true,
            _ => false,
        }
    }

    /// How many of its notes sound together. One more ends the oldest.
    #[must_use]
    pub fn most_notes(&self) -> u32 {
        match self {
            Self::Bass303(_)
            | Self::Bass808(_)
            | Self::Sax(_)
            | Self::Theremin(_)
            | Self::Sample(_) => 1,
            // Room for a chord while the one before it rings out.
            Self::Synth(_)
            | Self::StringMachine(_)
            | Self::Stack(_)
            | Self::Fm(_)
            | Self::Fm6(_)
            | Self::Plucked(_)
            | Self::Piano(_)
            | Self::Brass(_)
            | Self::Bowed(_)
            | Self::Blown(_)
            | Self::Rain(_)
            | Self::Pickup(_)
            | Self::Organ => MOST_NOTES,
            _ => 4,
        }
    }

    /// True when a note goes on until the next one starts, whatever its length.
    #[must_use]
    pub fn never_stops(&self) -> bool {
        matches!(self, Self::Sample(settings) if settings.is_looped())
    }

    /// The voice of a note, unless this plays none.
    #[must_use]
    pub fn start(&self, note: Note) -> Option<Voice> {
        Some(match self {
            Self::Kick(settings) => Voice::Kick(Kick::start(*settings)),
            Self::Kick808(settings) => Voice::Kick808(Kick808::start(*settings)),
            Self::Snare909(settings) => Voice::Snare909(Snare909::start(*settings, note.seed)),
            Self::Clap909(settings) => Voice::Clap909(Clap909::start(*settings, note.seed)),
            Self::Cowbell808(settings) => Voice::Cowbell808(Cowbell808::start(*settings)),
            Self::Stack(settings) => Voice::Stack(Stack::start(*settings, note)),
            Self::StringMachine(settings) => {
                Voice::StringMachine(StringMachine::start(*settings, note))
            }
            Self::Fm(settings) => Voice::Fm(Fm::start(*settings, note)),
            Self::Fm6(settings) => Voice::Fm6(Fm6::start(*settings, note)),
            Self::Bass808(settings) => Voice::Bass808(Bass808::start(*settings, note)),
            Self::Noise(settings) => Voice::Noise(Noise::start(*settings, note)),
            Self::Piano(settings) => Voice::Piano(Piano::start(*settings, note)),
            Self::Plucked(settings) => Voice::Plucked(Plucked::start(*settings, note)),
            Self::Brass(settings) => Voice::Brass(Brass::start(*settings, note)),
            Self::Bowed(settings) => Voice::Bowed(Bowed::start(*settings, note)),
            Self::Blown(settings) => Voice::Blown(Blown::start(*settings, note)),
            Self::Rain(settings) => Voice::Rain(Rain::start(*settings, note)),
            Self::Pickup(settings) => Voice::Pickup(Pickup::start(*settings, note)),
            Self::Organ => Voice::Organ(Organ::start(note)),
            Self::Kick909(settings) => Voice::Kick909(Kick909::start(*settings, note.seed)),
            Self::Snare(settings) => Voice::Snare(Snare::start(*settings, note.seed)),
            Self::Hihat(settings) => Voice::Hihat(Hihat::start(*settings, note.seed)),
            Self::Hihat808(settings) => Voice::Hihat808(Hihat808::start(*settings)),
            Self::Cymbal(settings) => Voice::Cymbal(Cymbal::start(*settings, note.seed)),
            Self::Skin(settings) => Voice::Skin(Skin::start(*settings, note.seed)),
            Self::Synth(settings) | Self::Sax(settings) => {
                Voice::Synth(Synth::start(*settings, note))
            }
            Self::Bass303(settings) => Voice::Bass303(Bass303::start(*settings, note)),
            Self::Theremin(settings) => Voice::Theremin(Theremin::start(*settings, note)),
            Self::Sample(settings) => Voice::Sample(Sample::start(*settings, note)),
            Self::Bus => return None,
        })
    }
}

/// One sounding note.
#[derive(Clone, Copy, Debug, PartialEq)]
#[expect(missing_docs, reason = "each is named after what it plays")]
pub enum Voice {
    Kick(Kick),
    Kick808(Kick808),
    Kick909(Kick909),
    Snare909(Snare909),
    Clap909(Clap909),
    Cowbell808(Cowbell808),
    Stack(Stack),
    StringMachine(StringMachine),
    Fm(Fm),
    Fm6(Fm6),
    Bass808(Bass808),
    Noise(Noise),
    Piano(Piano),
    Plucked(Plucked),
    Organ(Organ),
    Brass(Brass),
    Bowed(Bowed),
    Blown(Blown),
    Rain(Rain),
    Pickup(Pickup),
    Snare(Snare),
    Hihat(Hihat),
    Hihat808(Hihat808),
    Cymbal(Cymbal),
    Skin(Skin),
    Synth(Synth),
    Bass303(Bass303),
    Theremin(Theremin),
    Sample(Sample),
}

impl Voice {
    /// Move on by one frame. Returns its sound, and whether the note goes on.
    ///
    /// Most voices still take themselves and return the next one. Only the result is written back in
    /// place, because moving it in and out of this type costs up to a third of the sound itself.
    #[inline]
    pub fn advance(&mut self, sample_rate: f32, motion: Motion) -> (Frame, bool) {
        match self {
            Self::Kick(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Kick808(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Snare909(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Clap909(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Cowbell808(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Stack(voice) => replace(voice, |voice| voice.step(sample_rate, motion)),
            Self::StringMachine(voice) => {
                let sound = voice.step(sample_rate, motion);
                (sound.unwrap_or_default(), sound.is_some())
            }
            Self::Fm(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Fm6(voice) => {
                let sound = voice.step(sample_rate, motion);
                ([sound.unwrap_or(0.0); 2], sound.is_some())
            }
            Self::Piano(voice) => {
                let sound = voice.step(sample_rate, motion);
                (sound.unwrap_or_default(), sound.is_some())
            }
            Self::Plucked(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Bass808(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Noise(voice) => replace(voice, |voice| voice.step(sample_rate, motion)),
            Self::Organ(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Brass(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Bowed(voice) => {
                let sound = voice.step(sample_rate, motion);
                ([sound.unwrap_or(0.0); 2], sound.is_some())
            }
            Self::Blown(voice) => {
                let sound = voice.step(sample_rate, motion);
                ([sound.unwrap_or(0.0); 2], sound.is_some())
            }
            Self::Rain(voice) => {
                let sound = voice.step(sample_rate, motion);
                (sound.unwrap_or_default(), sound.is_some())
            }
            Self::Pickup(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Kick909(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Snare(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Hihat(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Hihat808(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Cymbal(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Skin(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Synth(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Bass303(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Theremin(voice) => mono(voice, |voice| voice.step(sample_rate, motion)),
            Self::Sample(voice) => replace(voice, |voice| voice.step(sample_rate, motion)),
        }
    }

    /// Let the key go now. A drum has nothing to let go of.
    pub fn release(&mut self) {
        match self {
            Self::Bass303(voice) => voice.gate = 0,
            Self::Bass808(voice) => voice.gate = 0,
            Self::Brass(voice) => voice.gate = 0,
            Self::Bowed(voice) => voice.wave.release(),
            Self::Blown(voice) => voice.wave.release(),
            Self::Fm(voice) => voice.gate = 0,
            Self::Fm6(voice) => voice.gate = 0,
            Self::Noise(voice) => voice.gate = 0,
            Self::Organ(voice) => voice.gate = 0,
            Self::Rain(voice) => voice.gate = 0,
            Self::Stack(voice) => voice.gate = 0,
            Self::StringMachine(voice) => voice.gate = 0,
            Self::Synth(voice) => voice.gate = 0,
            Self::Theremin(voice) => voice.gate = 0,
            // These fade by how long ago it was.
            Self::Piano(voice) => voice.gate = voice.gate.min(voice.age),
            Self::Pickup(voice) => voice.gate = voice.gate.min(voice.age),
            Self::Plucked(voice) => voice.gate = voice.gate.min(voice.age),
            Self::Sample(voice) => voice.release(),
            Self::Kick(_)
            | Self::Kick808(_)
            | Self::Kick909(_)
            | Self::Snare(_)
            | Self::Snare909(_)
            | Self::Clap909(_)
            | Self::Cowbell808(_)
            | Self::Hihat(_)
            | Self::Hihat808(_)
            | Self::Cymbal(_)
            | Self::Skin(_) => {}
        }
    }

    /// For a note that a player holds and turns. Those of a song cost what they cost, so this bounds the work first.
    pub fn play_by_hand(&mut self, sample_rate: f32, seed: u32) {
        match self {
            Self::Sample(voice) => {
                voice.look_less(whole(f64::from(LOOKING * sample_rate)), part_of(seed));
            }
            Self::Piano(voice) => voice.comes_back = true,
            _ => {}
        }
    }

    /// Hold the key for another while, longer than a count of samples goes.
    pub fn hold(&mut self, sample_rate: f32) {
        let (age, gate) = match self {
            Self::Bass303(voice) => (None, &mut voice.gate),
            Self::Synth(voice) => (None, &mut voice.gate),
            Self::Theremin(voice) => (None, &mut voice.gate),
            Self::Organ(voice) => (None, &mut voice.gate),
            Self::Bass808(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Brass(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Fm(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Fm6(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Noise(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Rain(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Stack(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::StringMachine(voice) => (Some(&mut voice.age), &mut voice.gate),
            Self::Sample(voice) if !voice.is_let_go() => {
                voice.age = wound_back(voice.age, sample_rate);
                return;
            }
            Self::Bowed(voice) => return voice.wave.hold(),
            Self::Blown(voice) => return voice.wave.hold(),
            // The others fade by themselves, long before that.
            _ => return,
        };
        *gate = u32::MAX;
        if let Some(age) = age {
            *age = wound_back(*age, sample_rate);
        }
    }

    /// Make up for the time that long envelopes lose when so many samples are added to it one by one.
    pub fn keep_time(&mut self, sample_rate: f32, samples: u32) {
        let dt = 1.0 / sample_rate;
        match self {
            Self::Synth(voice) => caught_up(&mut voice.level, dt, samples),
            Self::Bass303(voice) => {
                caught_up(&mut voice.filter_level, dt, samples);
                caught_up(&mut voice.amp_level, dt, samples);
            }
            _ => {}
        }
    }

    /// Glide to the next note, if this one is being held for it.
    pub fn slide_to(self, note: Note, instrument: &Instrument, sample_rate: f32) -> Option<Self> {
        match (self, instrument) {
            (Self::Bass303(voice), Instrument::Bass303(_)) => {
                voice.slide_to(note, sample_rate).map(Self::Bass303)
            }
            (Self::Theremin(voice), Instrument::Theremin(settings)) => voice
                .slide_to(*settings, note, sample_rate)
                .map(Self::Theremin),
            _ => None,
        }
    }
}

/// Seconds between two searches through a sound that is played by hand. Hits are further apart unless it goes by very fast.
const LOOKING: f32 = 0.005;
/// A morphing wave, and what is worked out every few samples, are at the same place again after so many seconds.
const AGAIN: f32 = 96.0;
/// Below this many seconds, the time that is lost cannot be heard.
const SHORT: f32 = 4.0;

/// A part from 0 to 1 for a seed, far from those of the seeds around it, and 0 for 0.
fn part_of(seed: u32) -> f64 {
    f64::from(seed.wrapping_mul(0x9E37_79B9)) / f64::from(u32::MAX)
}

/// The age of a note, or a lower one at which it sounds the same.
fn wound_back(age: u32, sample_rate: f32) -> u32 {
    const HALF: u32 = u32::MAX / 2 + 1;
    if age < HALF {
        return age;
    }
    let round = (whole(f64::from(AGAIN * sample_rate)) & !15).max(16);
    age - HALF / 2 / round * round
}

fn caught_up(level: &mut AdsrState, dt: f32, samples: u32) {
    if level.elapsed >= SHORT {
        let added = (level.elapsed + dt) - level.elapsed;
        level.elapsed += approximate(samples) * (dt - added);
    }
}

/// A pitch or level on its way from one note to the next.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Glide {
    now: f32,
    target: f32,
    samples_left: u32,
}

impl Glide {
    fn at(now: f32) -> Self {
        Self {
            now,
            target: now,
            samples_left: 0,
        }
    }

    fn towards(self, target: f32, seconds: f32, sample_rate: f32) -> Self {
        Self {
            target,
            samples_left: whole(f64::from(seconds * sample_rate)).max(1),
            ..self
        }
    }

    fn step(self) -> Self {
        match self.samples_left {
            0 => self,
            left => Self {
                now: self.now + (self.target - self.now) / approximate(left),
                samples_left: left - 1,
                ..self
            },
        }
    }
}

/// The next sample of noise between -1 and 1, and the seed after it.
fn white_noise(seed: u32) -> (f32, u32) {
    let (draw, seed) = prng_next(seed);
    (2.0 * draw - 1.0, seed)
}

fn mean<const N: usize>(samples: [f32; N]) -> f32 {
    let (sum, count) = samples.iter().fold((0.0, 0.0), |(sum, count), sample| {
        (sum + sample, count + 1.0)
    });
    sum / count
}

fn replace<V: Copy>(voice: &mut V, step: impl Fn(V) -> (Frame, Option<V>)) -> (Frame, bool) {
    let (frame, next) = step(*voice);
    if let Some(next) = next {
        *voice = next;
    }
    (frame, next.is_some())
}

/// The same sound left and right.
fn mono<V: Copy>(voice: &mut V, step: impl Fn(V) -> (f32, Option<V>)) -> (Frame, bool) {
    replace(voice, |voice| {
        let (sample, next) = step(voice);
        ([sample; 2], next)
    })
}

/// The highest pitch of a drum.
const HIGHEST: f32 = 20_000.0;

/// A frequency of a drum at the pitch of its note.
fn tuned(hz: f32, motion: Motion) -> f32 {
    (hz * motion.pitch).min(HIGHEST)
}

/// A square wave of a drum with several. Towards the highest pitch it falls silent, or all of them would end up there
/// as one loud tone.
fn metal(phase: f32, hz: f32, sample_rate: f32, width: f32, motion: Motion) -> (f32, f32) {
    let (square, phase) = pulse_step(phase, tuned(hz, motion), sample_rate, width);
    (square * most(hz * motion.pitch), phase)
}

/// The level of a tone of a drum: full until it nears the highest pitch, and none from there on.
fn most(hz: f32) -> f32 {
    (5.0 * (1.0 - hz / HIGHEST)).clamp(0.0, 1.0)
}

/// A frequency that moves, kept where the oscillators and filters work.
fn moved(hz: f32, ratio: f32) -> f32 {
    (hz * ratio).clamp(1.0, 20_000.0)
}

/// A resonance with `times` the decibels.
#[must_use]
#[inline]
pub fn louder(q: f32, times: f32) -> f32 {
    // Most filters stay as they are, and a power costs a lot.
    if (times - 1.0).abs() < f32::EPSILON {
        q
    } else {
        q.powf(times)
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

/// The decibels of a resonance.
fn decibels(resonance: f32) -> f32 {
    20.0 * resonance.log10()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn instrument(name: &str, params: &Value) -> Instrument {
        Instrument::read(
            name,
            Params::new(params.as_object().expect("settings")),
            |_| Ok(Sound::new(Vec::new())),
        )
        .expect("a known instrument")
    }

    #[test]
    fn a_mean_keeps_its_sign() {
        assert!((mean([1.0, 2.0, 6.0]) - 3.0).abs() < 1e-6);
    }

    #[test]
    fn a_glide_arrives_on_time_and_one_that_takes_no_time_arrives_at_once() {
        for (seconds, steps) in [(0.0, 1), (0.1, 10)] {
            let glide = Glide::at(100.0).towards(200.0, seconds, 100.0);
            let arrived = (0..steps).fold(glide, |glide, _| glide.step());
            assert!((arrived.now - 200.0).abs() < 1e-3, "in {seconds} s");
            assert_eq!(arrived.step(), arrived);
        }
    }

    /// A silent note that goes on is not heard, but it costs as much as one that sounds.
    #[test]
    fn a_note_that_has_gone_silent_stops() {
        const RATE: u32 = 8_000;
        let short = json!({ "decay": 0.05, "envelope": { "attack": 0.01, "decay": 0.05, "sustain": 0.5, "release": 0.05 } });
        for name in [
            "kick",
            "kick808",
            "kickHardstyle",
            "kickHardcore",
            "kick909",
            "snare",
            "snare909",
            "clap909",
            "cowbell808",
            "hihat",
            "hihat808",
            "hihatopen808",
            "hihat909",
            "hihatopen909",
            "crash",
            "ride",
            "shaker",
            "tambourine",
            "tom",
            "conga",
            "rimshot",
            "synth",
            "arp",
            "subsynth",
            "supersaw",
            "pad",
            "wobble",
            "stab",
            "stringmachine",
            "wavetable",
            "bass-303",
            "sax",
            "theremin",
            "trumpet",
            "trombone",
            "french-horn",
            "flugelhorn",
            "bowed",
            "blown",
            "rain",
            "fmsynth",
            "rhodes",
            "wurlitzer",
            "dx7-lead",
            "fm6",
            "donk",
            "reese",
            "bass808",
            "noise",
            "hoover",
            "synclead",
            "piano",
            "pluck",
            "karplus",
            "guitar",
            "acoustic-guitar",
            "bass-guitar",
            "clavinet",
            "hammond",
        ] {
            let note = Note {
                frequency: Some(220.0),
                bend: 1.0,
                gate: RATE / 10,
                velocity: 1.0,
                accent: false,
                slide: false,
                seed: 1,
                time: 0.0,
            };
            let mut voice = instrument(name, &short).start(note).expect("a voice");
            let (mut last_heard, mut length) = (0, None);
            for sample in 0..4 * RATE {
                let ([left, right], goes_on) = voice.advance(approximate(RATE), Motion::STILL);
                if left.abs().max(right.abs()) > 1e-4 {
                    last_heard = sample;
                }
                if !goes_on {
                    length = Some(sample);
                    break;
                }
            }
            let length = length.expect(name);
            assert!(
                length - last_heard < RATE / 2,
                "{name} goes on for {} samples in silence",
                length - last_heard
            );
        }
    }

    /// An octave down at half the sample rate, every wave and filter is where it was, sample by sample.
    #[test]
    fn all_of_a_hi_hat_is_tuned() {
        // Fades and rises are in seconds, so it starts once those that rise slowly are up.
        const RATE: f32 = 48_000.0;
        for name in [
            "hihat",
            "hihat808",
            "hihatopen808",
            "hihat909",
            "hihatopen909",
            "ride",
            "tambourine",
            "shaker",
        ] {
            let settings = json!({ "decay": 60, "open": true });
            let heard = |rate: f32, pitch: f32| -> Vec<f32> {
                let note = Note {
                    frequency: None,
                    bend: 1.0,
                    gate: 0,
                    velocity: 1.0,
                    accent: false,
                    slide: false,
                    seed: 1,
                    time: 0.0,
                };
                let motion = Motion {
                    pitch,
                    ..Motion::STILL
                };
                let mut voice = instrument(name, &settings).start(note).expect("a voice");
                (0..2_000)
                    .map(|_| voice.advance(rate, motion).0[0])
                    .collect()
            };
            let (usual, low) = (heard(RATE, 1.0), heard(RATE / 2.0, 0.5));
            for (usual, low) in usual.iter().zip(&low).skip(1_100) {
                assert!((usual - low).abs() < 0.005, "{name}: {usual} and {low}");
            }
        }
    }

    #[test]
    fn a_square_of_a_drum_is_as_loud_as_ever_until_it_nears_the_highest_pitch() {
        let level = |hz: f32| metal(0.25, hz, 1e9, 0.5, Motion::STILL).0;
        for (hz, wanted) in [
            (800.0, 1.0),
            (15_900.0, 1.0),
            (18_000.0, 0.5),
            (20_000.0, 0.0),
            (40_000.0, 0.0),
        ] {
            assert!((level(hz).abs() - wanted).abs() < 1e-3, "{hz} Hz");
        }
    }

    #[test]
    fn every_instrument_has_its_own_volume() {
        // The resolver has the same numbers, and a test there reads the same file.
        let volumes: std::collections::BTreeMap<String, f32> =
            serde_json::from_str(include_str!("../../../../fixtures/gains.json"))
                .expect("a volume for each name");
        assert!(volumes.len() > 30);
        for (name, volume) in volumes {
            assert_eq!(
                instrument(&name, &json!({})).default_gain(),
                volume,
                "{name}"
            );
        }
    }

    #[test]
    fn a_note_without_a_length_is_held_for_its_attack_and_decay() {
        let times = json!({ "attack": 0.5, "decay": 0.25 });
        let settings = json!({ "envelope": times, "ampAdsr": times });
        for name in [
            "synth", "sax", "bass-303", "pad", "subsynth", "rhodes", "arp",
        ] {
            assert_eq!(
                instrument(name, &settings).default_seconds(),
                0.75,
                "{name}"
            );
        }
        for name in ["kick", "kick909", "snare", "hihat", "hihat808"] {
            assert_eq!(instrument(name, &settings).default_seconds(), 0.0, "{name}");
        }
    }

    #[test]
    fn a_string_without_a_length_rings_out_and_an_organ_does_not() {
        for name in ["guitar", "piano"] {
            let string = instrument(name, &json!({ "envelope": { "decay": 0.5 } }));
            assert_eq!(string.default_seconds(), 2.0, "{name}");
        }
        let organ = instrument("hammond", &json!({}));
        assert_eq!(organ.default_seconds(), 0.25, "an organ has no fade");
    }

    #[test]
    fn a_chord_can_ring_into_the_next_one() {
        for name in ["synth", "arp", "pad", "fmsynth", "guitar", "hammond"] {
            assert!(instrument(name, &json!({})).most_notes() >= 6, "{name}");
        }
        for name in ["bass-303", "sax", "theremin", "sample"] {
            assert_eq!(instrument(name, &json!({})).most_notes(), 1, "{name}");
        }
    }

    #[test]
    fn noise_is_centred_and_fills_its_range() {
        let noise: Vec<f32> =
            std::iter::successors(Some(white_noise(1)), |(_, seed)| Some(white_noise(*seed)))
                .take(20_000)
                .map(|(sample, _)| sample)
                .collect();
        let average = noise.iter().sum::<f32>() / 20_000.0;
        let lowest = noise.iter().copied().fold(0.0, f32::min);
        let highest = noise.iter().copied().fold(0.0, f32::max);
        assert!(average.abs() < 0.02, "{average}");
        assert!((-1.0..-0.99).contains(&lowest), "{lowest}");
        assert!((0.99..=1.0).contains(&highest), "{highest}");
    }

    /// Counts of samples end after 6 hours at 192,000 a second.
    #[test]
    fn a_key_can_be_held_for_longer_than_samples_can_be_counted() {
        const RATE: f32 = 48_000.0;
        const OLD: u32 = (1 << 31) + 7 * 16;
        for name in [
            "synth",
            "bass-303",
            "theremin",
            "hammond",
            "bass808",
            "trumpet",
            "fmsynth",
            "fm6",
            "noise",
            "supersaw",
            "stringmachine",
            "wavetable",
            "rain",
        ] {
            let sustained = json!({ "sound": "organ", "envelope": { "sustain": 1.0, "release": 0.3 }, "wave": "sine" });
            let note = Note {
                frequency: Some(220.0),
                bend: 1.0,
                gate: u32::MAX,
                velocity: 1.0,
                accent: false,
                slide: false,
                seed: 1,
                time: 0.0,
            };
            let mut voice = instrument(name, &sustained).start(note).expect("a voice");
            let play = |voice: &mut Voice, samples: u32| {
                (0..samples).fold(0.0_f32, |most, _| {
                    most.max(voice.advance(RATE, Motion::STILL).0[0].abs())
                })
            };
            play(&mut voice, 48_000);
            match &mut voice {
                Voice::Synth(voice) => voice.gate = 1,
                Voice::Bass303(voice) => voice.gate = 1,
                Voice::Theremin(voice) => voice.gate = 1,
                Voice::Organ(voice) => voice.gate = 1,
                Voice::Bass808(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::Brass(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::Fm(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::Fm6(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::Noise(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::Rain(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::Stack(voice) => (voice.age, voice.gate) = (OLD, 1),
                Voice::StringMachine(voice) => (voice.age, voice.gate) = (OLD, 1),
                _ => {}
            }
            voice.hold(RATE);
            play(&mut voice, 48_000);
            assert!(play(&mut voice, 24_000) > 0.05, "{name} while held");
            voice.release();
            play(&mut voice, 24_000);
            assert!(play(&mut voice, 4_800) < 0.01, "{name} after");
        }
    }

    #[test]
    fn a_bow_and_a_breath_go_on_while_they_are_held_and_no_longer() {
        for (name, seconds) in [("bowed", 0.21), ("blown", 0.19)] {
            let instrument = instrument(name, &json!({}));
            assert!((instrument.default_seconds() - seconds).abs() < 1e-6);
            let note = Note {
                frequency: Some(220.0),
                bend: 1.0,
                gate: 4_800,
                velocity: 1.0,
                accent: false,
                slide: false,
                seed: 1,
                time: 0.0,
            };
            let mut voice = instrument.start(note).expect("a voice");
            let goes_on = |voice: &mut Voice, samples: u32| {
                (0..samples).all(|_| voice.advance(48_000.0, Motion::STILL).1)
            };
            assert!(goes_on(&mut voice, 2_400));
            let mut left = voice;
            assert!(!goes_on(&mut left, 48_000), "{name}");
            voice.hold(48_000.0);
            assert!(goes_on(&mut voice, 48_000), "{name} while held");
            voice.release();
            assert!(!goes_on(&mut voice, 24_000), "{name} after");
        }
    }

    #[test]
    fn a_loop_that_was_held_for_hours_can_be_let_go() {
        let tone = Sound::new(vec![[0.5; 2]; 4_800]);
        let params = json!({ "loop": true });
        let instrument = Instrument::read(
            "sample",
            Params::new(params.as_object().expect("settings")),
            |_| Ok(tone),
        );
        let note = Note {
            frequency: None,
            bend: 1.0,
            gate: u32::MAX,
            velocity: 1.0,
            accent: false,
            slide: false,
            seed: 1,
            time: 0.0,
        };
        let mut voice = instrument.expect("a sample").start(note).expect("a voice");
        if let Voice::Sample(sample) = &mut voice {
            sample.age = u32::MAX - 100;
        }
        voice.hold(48_000.0);
        assert!((0..1_000).all(|_| voice.advance(48_000.0, Motion::STILL).1));
        voice.release();
        voice.hold(48_000.0);
        assert!(!(0..1_000).all(|_| voice.advance(48_000.0, Motion::STILL).1));
    }

    /// Only a sound that goes by far too fast is searched less than in a song.
    #[test]
    fn a_sound_played_by_hand_is_the_same_as_in_a_song_at_a_usual_tempo() {
        let knocks = Sound::new(
            (0..48_000_u32)
                .map(|n| {
                    let since = approximate(n % 6_000);
                    [(since * 0.13).cos() * (-since / 400.0).exp(); 2]
                })
                .collect(),
        );
        for (rate, is_same) in [(0.7, true), (1.3, true), (300.0, false)] {
            let params = json!({ "loop": true, "keyLock": true, "rate": rate });
            let params = Params::new(params.as_object().expect("settings"));
            let instrument = Instrument::read("sample", params, |_| Ok(knocks)).expect("a sample");
            let note = Note {
                frequency: None,
                bend: 1.0,
                gate: u32::MAX,
                velocity: 1.0,
                accent: false,
                slide: false,
                seed: 1,
                time: 0.0,
            };
            let mut song = instrument.start(note).expect("a voice");
            let mut hand = song;
            hand.play_by_hand(48_000.0, 0);
            let same = (0..96_000).all(|_| {
                let frame =
                    |voice: &mut Voice| voice.advance(48_000.0, Motion::STILL).0.map(f32::to_bits);
                frame(&mut song) == frame(&mut hand)
            });
            assert_eq!(same, is_same, "at {rate}");
        }
    }

    #[test]
    fn seeds_that_follow_each_other_are_spread_from_0_to_1() {
        assert_eq!(part_of(0).to_bits(), 0.0_f64.to_bits());
        let mut parts: Vec<f64> = (0..24).map(part_of).chain([1.0]).collect();
        parts.sort_by(f64::total_cmp);
        assert!(
            parts.windows(2).all(|two| two[1] - two[0] < 0.08),
            "{parts:?}"
        );
        assert!((0.0..=1.0).contains(&part_of(u32::MAX)));
    }

    #[test]
    fn an_age_is_wound_back_by_whole_rounds() {
        for rate in [44_100.0_f32, 48_000.0, 192_000.0] {
            let round = whole(f64::from(96.0 * rate));
            assert_eq!(wound_back((1 << 31) - 1, rate), (1 << 31) - 1);
            for age in [1 << 31, (1 << 31) + 5, u32::MAX] {
                let now = wound_back(age, rate);
                assert!(now < age - (1 << 29) && now >= 1 << 29, "{now}");
                assert_eq!((age - now) % round, 0);
                assert_eq!((age - now) % 16, 0);
            }
        }
    }
}
