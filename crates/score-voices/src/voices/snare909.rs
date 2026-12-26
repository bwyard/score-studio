use super::strike::{CURVED, Strike};
use super::{tuned, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};
use prime_signal::{SvfState, svf_step};

/// The pitch it is tuned to.
pub const PITCH: f32 = 190.0;
/// The two tones of the skin, their levels, and how much higher they start. Fitted to a recording of the machine.
const TONES: [(f32, f32); 2] = [(PITCH, 0.8), (285.0, 0.45)];
const HIGHER: f32 = 90.0;
const FALL_SECONDS: f32 = 0.015;
const HISS: (f32, f32) = (6_500.0, 0.6);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snare909Settings {
    skin: Strike,
    rattle: Strike,
    /// Share of the skin, from 0 to 1. The rest is the rattle.
    balance: f32,
    tone: f32,
}

impl Snare909Settings {
    pub fn read(params: Params) -> Self {
        let fade = |seconds| Strike {
            attack: 0.0005,
            hold: 0.05,
            length: seconds,
            bend: CURVED,
        };
        Self {
            skin: fade(params.seconds("toneDecay").unwrap_or(0.18)),
            rattle: Strike {
                bend: 3.0,
                ..fade(
                    params
                        .seconds("noiseDecay")
                        .or_else(|| params.seconds("decay"))
                        .unwrap_or(0.28),
                )
            },
            balance: params.number("toneNoiseRatio", 0.0..=1.0).unwrap_or(0.5),
            tone: params.number("tone", 20.0..=20_000.0).unwrap_or(HISS.0),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snare909 {
    settings: Snare909Settings,
    age: u32,
    phases: [f32; TONES.len()],
    filter: SvfState,
    noise: u32,
}

impl Snare909 {
    pub fn start(settings: Snare909Settings, seed: u32) -> Self {
        Self {
            settings,
            age: 0,
            phases: [0.0; TONES.len()],
            filter: SvfState::REST,
            noise: seed,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let age = approximate(self.age) / sample_rate;
        let higher = HIGHER * (-age / FALL_SECONDS).exp();
        let mut phases = self.phases;
        let skin: f32 = phases
            .iter_mut()
            .zip(TONES)
            .map(|(place, (hz, level))| {
                let (sine, phase) =
                    osc_step(*place, tuned(hz + higher, motion), sample_rate, lfo_sine);
                *place = phase;
                sine * level
            })
            .sum();
        let (hiss, noise) = white_noise(self.noise);
        let (out, filter) = svf_step(self.filter, hiss, settings.tone, HISS.1, sample_rate);
        let sound = 2.0
            * (settings.balance * skin * settings.skin.level(age)
                + (1.0 - settings.balance) * out.band * settings.rattle.level(age));
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            phases,
            filter,
            noise,
        };
        let ended = settings.skin.is_over(age) && settings.rattle.is_over(age);
        (sound, (!ended).then_some(next))
    }
}
