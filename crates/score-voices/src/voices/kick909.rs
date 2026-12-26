use super::strike::{CURVED, Strike, fall};
use super::{tuned, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};
use prime_signal::{SvfState, svf_step};

const CLICK_CUTOFF: f32 = 4_000.0;
const CLICK_Q: f32 = 0.7;

/// The defaults are fitted to a recording of the machine.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick909Settings {
    start_hz: f32,
    pub end_hz: f32,
    pitch_fall: f32,
    body: Strike,
    click: Strike,
    click_level: f32,
}

impl Kick909Settings {
    pub fn read(params: Params) -> Self {
        Self {
            start_hz: params.number("startFreq", 0.0..=20_000.0).unwrap_or(290.0),
            end_hz: params.number("endFreq", 0.0..=20_000.0).unwrap_or(56.0),
            pitch_fall: params.seconds("pitchFall").unwrap_or(0.15),
            body: Strike {
                attack: 0.0005,
                hold: 0.1,
                length: params.seconds("decay").unwrap_or(0.65),
                bend: 6.5,
            },
            click: Strike {
                attack: 0.0,
                hold: 0.0,
                length: params.seconds("clickDecay").unwrap_or(0.01),
                bend: CURVED,
            },
            click_level: params.number("clickLevel", 0.0..=4.0).unwrap_or(0.25),
        }
    }
}

/// A falling tone with a short click at the front.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kick909 {
    settings: Kick909Settings,
    age: u32,
    phase: f32,
    click_filter: SvfState,
    noise: u32,
}

impl Kick909 {
    pub fn start(settings: Kick909Settings, seed: u32) -> Self {
        Self {
            settings,
            age: 0,
            phase: 0.0,
            click_filter: SvfState::REST,
            noise: seed,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let age = approximate(self.age) / sample_rate;
        let pitch = fall(
            settings.start_hz,
            settings.end_hz,
            settings.pitch_fall,
            CURVED,
            age,
        );
        let (tone, phase) = osc_step(
            self.phase,
            tuned(pitch, motion),
            sample_rate,
            rounded_triangle,
        );
        let (click, clicked) = self.click(age, sample_rate);
        let next = Self {
            age: self.age.saturating_add(1),
            phase,
            ..clicked
        };
        let ended = settings.body.is_over(age) && settings.click.is_over(age);
        (
            tone * settings.body.level(age) + click,
            (!ended).then_some(next),
        )
    }

    /// A pulse and noise in equal parts.
    fn click(self, age: f32, sample_rate: f32) -> (f32, Self) {
        let settings = &self.settings;
        if settings.click.is_over(age) {
            return (0.0, self);
        }
        let (hiss, noise) = white_noise(self.noise);
        let pulse = settings.click.level(age) * (1.0 + hiss) / 2.0;
        let (out, click_filter) =
            svf_step(self.click_filter, pulse, CLICK_CUTOFF, CLICK_Q, sample_rate);
        let next = Self {
            click_filter,
            noise,
            ..self
        };
        (out.low * settings.click_level, next)
    }
}

/// Almost a sine, with the overtones the machine leaves in: -25 and -28 dB.
fn rounded_triangle(phase: f32) -> f32 {
    let sine = lfo_sine(phase);
    let cosine = lfo_sine((phase + 0.25).fract());
    let second = 2.0 * sine * cosine;
    let third = sine * (3.0 - 4.0 * sine * sine);
    sine + 0.056 * second + 0.04 * third
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_overtones_add_to_the_front_of_the_wave() {
        let eighth = std::f32::consts::FRAC_1_SQRT_2;
        assert!((rounded_triangle(0.125) - (1.04 * eighth + 0.056)).abs() < 1e-5);
        assert!((rounded_triangle(0.25) - 0.96).abs() < 1e-5);
    }
}
