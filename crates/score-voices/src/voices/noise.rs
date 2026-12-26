//! Noise through a filter that can move, another one left and right. Risers, sweeps and hiss.

use super::line::{EVERY, Line};
use super::strike::CURVED;
use super::synth::{Filter, Keep};
use super::{Note, has_ended, moved, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step};
use prime_signal::SvfState;

/// The pitch at which the filter is where the song has it. Other notes move it along.
const PITCH: f32 = 220.0;
/// Makes the noise on the right another one.
const RIGHT: u32 = 0x9E37_79B9;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NoiseSettings {
    pub level: AdsrParams,
    pub filter: Filter,
}

impl NoiseSettings {
    pub fn read(params: Params) -> Self {
        let usual = Filter {
            keep: Keep::Low,
            hz: 8_000.0,
            q: 1.0,
        };
        Self {
            level: params.group("envelope").envelope(AdsrParams {
                attack: 0.01,
                decay: 0.1,
                sustain: 0.8,
                release: 0.3,
            }),
            filter: Filter::read_or(params.group("filter"), usual),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Noise {
    settings: NoiseSettings,
    /// How much higher than usual the filter is for this note.
    above: f32,
    seeds: [u32; 2],
    filters: [SvfState; 2],
    level: AdsrState,
    gain: Line,
    opening: Line,
    pub age: u32,
    pub gate: u32,
}

impl Noise {
    pub fn start(settings: NoiseSettings, note: Note) -> Self {
        Self {
            settings,
            above: note.frequency.map_or(1.0, |hz| hz / PITCH),
            seeds: [note.seed, note.seed ^ RIGHT],
            filters: [SvfState::REST; 2],
            level: AdsrState::IDLE,
            gain: Line::at(0.0),
            opening: Line::at(0.0),
            age: 0,
            gate: note.gate,
        }
    }

    fn look_ahead(self, sample_rate: f32, motion: Motion) -> Self {
        let dt = approximate(EVERY) / sample_rate;
        let held = self.gate > 0;
        let (gain, level) = adsr_curve_step(self.level, &self.settings.level, CURVED, held, dt);
        let times = self.above * motion.filter * motion.pitch;
        let opening = Filter::opening(moved(self.settings.filter.hz, times), sample_rate);
        let before = if self.age == 0 {
            Line::at(opening)
        } else {
            self.opening
        };
        Self {
            level,
            gain: self.gain.towards(gain),
            opening: before.towards(opening),
            ..self
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (Frame, Option<Self>) {
        let now = if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return ([0.0; 2], None);
            }
            self.look_ahead(sample_rate, motion)
        } else {
            self
        };
        let filter = now.settings.filter.resonating(motion.resonance);
        let opening = now.opening.now();
        let [left, right] = now.seeds.map(white_noise);
        let [a, b] = now.filters;
        let (left_sound, a) = filter.step_open(a, left.0, opening);
        let (right_sound, b) = filter.step_open(b, right.0, opening);
        let gain = now.gain.now();
        let next = Self {
            seeds: [left.1, right.1],
            filters: [a, b],
            gain: now.gain.next(),
            opening: now.opening.next(),
            age: now.age.saturating_add(1),
            gate: now.gate.saturating_sub(1),
            ..now
        };
        ([left_sound * gain, right_sound * gain], Some(next))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOTE: Note = Note {
        frequency: Some(2.0 * PITCH),
        bend: 1.0,
        gate: 48_000,
        velocity: 1.0,
        accent: false,
        slide: false,
        seed: 1,
        time: 0.0,
    };

    #[test]
    fn the_filter_starts_where_the_note_and_the_moving_settings_have_it() {
        let settings = json!({ "filter": { "frequency": 1_000.0 } });
        let settings = NoiseSettings::read(Params::new(settings.as_object().expect("settings")));
        assert!((settings.filter.hz - 1_000.0).abs() < 1e-3);
        let motion = Motion {
            filter: 3.0,
            pitch: 0.25,
            ..Motion::STILL
        };
        let opening = Noise::start(settings, NOTE)
            .look_ahead(48_000.0, motion)
            .opening
            .now();
        let wanted = Filter::opening(1_500.0, 48_000.0);
        assert!((opening - wanted).abs() < 1e-6, "{opening}, not {wanted}");
    }

    #[test]
    fn the_filter_follows_a_sweep_in_16_samples() {
        let settings = NoiseSettings::read(Params::new(&serde_json::Map::new()));
        let play = |noise: Noise, motion| {
            (0..EVERY).fold(noise, |noise, _| {
                noise.step(48_000.0, motion).1.expect("it is held")
            })
        };
        let still = play(Noise::start(settings, NOTE), Motion::STILL);
        let half = Motion {
            filter: 0.5,
            ..Motion::STILL
        };
        let swept = play(still, half);
        let wanted = Filter::opening(settings.filter.hz, 48_000.0);
        assert!((swept.opening.now() - wanted).abs() < 1e-3);
        assert!((still.opening.now() - wanted).abs() > 0.1);
    }
}
