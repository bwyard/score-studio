use super::tuned;
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::pulse_step;
use prime_signal::{SvfState, svf_step};

/// The two squares of the TR-808 it shares with the hi-hat, from Werner, Abel and Smith (2014).
const SQUARES: [f32; 2] = [PITCH, 800.0];
/// The pitch it is tuned to.
pub const PITCH: f32 = 540.0;
/// Centre and resonance of the filter, fitted to recordings of the machine.
const BAND: (f32, f32) = (850.0, 4.5);
/// It drops fast to a share of its level, and rings from there.
const DROP_SECONDS: f32 = 0.010;
const RINGS: f32 = 0.2;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cowbell808Settings {
    tone: f32,
    q: f32,
    /// Seconds until the ringing has lost two thirds.
    fade: f32,
}

impl Cowbell808Settings {
    pub fn read(params: Params) -> Self {
        Self {
            tone: params.number("tone", 100.0..=20_000.0).unwrap_or(BAND.0),
            q: params.number("q", 0.1..=30.0).unwrap_or(BAND.1),
            fade: params.seconds("decay").unwrap_or(0.55) / 5.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cowbell808 {
    settings: Cowbell808Settings,
    age: u32,
    phases: [f32; SQUARES.len()],
    filter: SvfState,
}

impl Cowbell808 {
    pub fn start(settings: Cowbell808Settings) -> Self {
        Self {
            settings,
            age: 0,
            phases: [0.0; SQUARES.len()],
            filter: SvfState::REST,
        }
    }

    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let age = approximate(self.age) / sample_rate;
        let mut phases = self.phases;
        let squares: f32 = phases
            .iter_mut()
            .zip(SQUARES)
            .map(|(place, hz)| {
                let (square, phase) = pulse_step(*place, tuned(hz, motion), sample_rate, 0.5);
                *place = phase;
                square
            })
            .sum();
        let ringing = RINGS * (-age / settings.fade.max(1e-3)).exp();
        let level = (1.0 - RINGS) * (-age / DROP_SECONDS).exp() + ringing;
        let (out, filter) = svf_step(
            self.filter,
            squares,
            tuned(settings.tone, motion),
            settings.q,
            sample_rate,
        );
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            phases,
            filter,
        };
        (
            out.band / settings.q * level,
            (level > 1e-3).then_some(next),
        )
    }
}
