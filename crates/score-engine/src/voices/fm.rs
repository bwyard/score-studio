//! One sine that bends the phase of another. Bells, electric pianos and hard digital leads.

use super::line::{EVERY, Line};
use super::strike::CURVED;
use super::{Note, has_ended, moved};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step, lfo_sine};
use std::f32::consts::TAU;

/// Nothing above this share of the sample rate, where sounds would come back as false lower ones.
const HIGHEST: f32 = 0.45;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Pair {
    /// Pitch of the sine that bends, as a multiple of the one that is heard.
    ratio: f32,
    /// How far it bends, in radians. More is brighter.
    index: f32,
    /// How the bending changes during the note.
    bends: AdsrParams,
    level: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FmSettings {
    pub level: AdsrParams,
    hz: f32,
    /// How much the bending sine bends itself.
    feedback: f32,
    pairs: [Pair; 2],
}

const fn envelope(attack: f32, decay: f32, sustain: f32, release: f32) -> AdsrParams {
    AdsrParams {
        attack,
        decay,
        sustain,
        release,
    }
}

const SILENT: Pair = Pair {
    ratio: 1.0,
    index: 0.0,
    bends: envelope(0.0, 0.1, 0.0, 0.1),
    level: 0.0,
};
const PLAIN: FmSettings = FmSettings {
    level: envelope(0.01, 0.1, 0.8, 0.3),
    hz: 220.0,
    feedback: 0.0,
    pairs: [
        Pair {
            ratio: 1.273,
            index: 3.0,
            bends: envelope(0.01, 0.3, 0.4, 0.3),
            level: 1.0,
        },
        SILENT,
    ],
};

fn recipe(name: &str) -> Option<FmSettings> {
    let pair = |ratio, index, decay, sustain, level| Pair {
        ratio,
        index,
        bends: envelope(0.001, decay, sustain, 0.2),
        level,
    };
    Some(match name {
        "fmsynth" => PLAIN,
        // A soft body, and the ping of the metal bar at the front.
        "rhodes" => FmSettings {
            level: envelope(0.002, 1.8, 0.0, 0.3),
            pairs: [
                pair(1.0, 0.9, 0.8, 0.15, 0.8),
                pair(14.0, 0.5, 0.15, 0.0, 0.2),
            ],
            ..PLAIN
        },
        // Bending at twice the pitch leaves the odd overtones, as a reed does.
        "wurlitzer" => FmSettings {
            level: envelope(0.002, 1.2, 0.0, 0.15),
            pairs: [
                pair(2.0, 1.4, 0.5, 0.35, 0.9),
                pair(7.0, 0.6, 0.06, 0.0, 0.1),
            ],
            ..PLAIN
        },
        "dx7-lead" => FmSettings {
            level: envelope(0.004, 0.2, 0.8, 0.15),
            feedback: 0.4,
            pairs: [pair(1.0, 2.2, 0.4, 0.6, 0.7), pair(3.0, 1.2, 0.3, 0.4, 0.3)],
            ..PLAIN
        },
        _ => return None,
    })
}

impl FmSettings {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        let usual = recipe(name)?;
        let [first, second] = usual.pairs;
        Some(Self {
            level: params.group("envelope").envelope(usual.level),
            hz: params
                .number("frequency", 1.0..=20_000.0)
                .unwrap_or(usual.hz),
            feedback: params
                .number("feedback", 0.0..=1.0)
                .unwrap_or(usual.feedback),
            pairs: [
                Pair {
                    ratio: params.number("modRatio", 0.0..=32.0).unwrap_or(first.ratio),
                    index: params.number("modIndex", 0.0..=40.0).unwrap_or(first.index),
                    bends: params.group("modAdsr").envelope(first.bends),
                    ..first
                },
                second,
            ],
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Bending {
    phase: f32,
    last: f32,
    depth: AdsrState,
    /// In turns.
    bend: Line,
    /// How much it bends itself, in turns.
    itself: Line,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fm {
    settings: FmSettings,
    hz: f32,
    phase: f32,
    bending: [Bending; 2],
    level: AdsrState,
    gain: Line,
    age: u32,
    gate: u32,
}

impl Fm {
    pub fn start(settings: FmSettings, note: Note) -> Self {
        let rest = Bending {
            phase: 0.0,
            last: 0.0,
            depth: AdsrState::IDLE,
            bend: Line::at(0.0),
            itself: Line::at(0.0),
        };
        Self {
            settings,
            hz: note.frequency.unwrap_or(settings.hz),
            phase: 0.0,
            bending: [rest; 2],
            level: AdsrState::IDLE,
            gain: Line::at(0.0),
            age: 0,
            gate: note.gate,
        }
    }

    /// Work out where the envelopes will be after the next [`EVERY`] samples.
    fn look_ahead(self, sample_rate: f32, hz: f32) -> Self {
        let dt = approximate(EVERY) / sample_rate;
        let held = self.gate > 0;
        let mut bending = self.bending;
        for (state, pair) in bending.iter_mut().zip(&self.settings.pairs) {
            let (depth, next) = adsr_curve_step(state.depth, &pair.bends, CURVED, held, dt);
            let most = most_index(hz, pair.ratio, sample_rate);
            let bend = most.min(pair.index * depth);
            let itself = most_feedback(bend, most).min(self.settings.feedback);
            state.itself = state.itself.towards(itself / TAU);
            state.depth = next;
            state.bend = state.bend.towards(bend / TAU);
        }
        let (gain, level) = adsr_curve_step(self.level, &self.settings.level, CURVED, held, dt);
        Self {
            bending,
            level,
            gain: self.gain.towards(gain),
            ..self
        }
    }

    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let hz = moved(self.hz, motion.pitch);
        let now = if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return (0.0, None);
            }
            self.look_ahead(sample_rate, hz)
        } else {
            self
        };
        let settings = &now.settings;
        let turn = hz / sample_rate;
        let phase = (now.phase + turn).fract();
        let mut bending = now.bending;
        let sound: f32 = bending
            .iter_mut()
            .zip(&settings.pairs)
            .filter(|(_, pair)| pair.level > 0.0)
            .map(|(state, pair)| {
                let sine = lfo_sine(turned(state.phase + state.itself.now() * state.last));
                let bend = state.bend.now();
                *state = Bending {
                    phase: (state.phase + turn * pair.ratio).fract(),
                    last: sine,
                    bend: state.bend.next(),
                    itself: state.itself.next(),
                    ..*state
                };
                pair.level * lfo_sine(turned(phase + sine * bend))
            })
            .sum();
        let next = Self {
            phase,
            bending,
            gain: now.gain.next(),
            age: now.age.saturating_add(1),
            gate: now.gate.saturating_sub(1),
            ..now
        };
        (sound * now.gain.now(), Some(next))
    }
}

/// A phase brought back between 0 and 1.
fn turned(phase: f32) -> f32 {
    phase - phase.floor()
}

/// Bending spreads a sound over about `index + 1` multiples of the bending pitch. More than fits would fold back.
fn most_index(hz: f32, ratio: f32, sample_rate: f32) -> f32 {
    ((HIGHEST * sample_rate / hz - 1.0) / ratio.max(1e-3) - 1.0).max(0.0)
}

/// A sine that bends itself is steeper by up to `1 / (1 - feedback)`, and spreads what it bends as much further.
/// Squared, because its overtones fade slowly past that.
fn most_feedback(index: f32, most: f32) -> f32 {
    if most > 0.0 {
        (1.0 - index / most).powi(2)
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn high_notes_bend_less_so_nothing_folds_back() {
        assert!(most_index(220.0, 1.0, 48_000.0) > 90.0);
        let index = most_index(4_000.0, 1.4, 48_000.0);
        assert!((4_000.0 * (1.0 + 1.4 * (index + 1.0)) - 21_600.0).abs() < 1.0);
        assert_eq!(most_index(20_000.0, 14.0, 48_000.0), 0.0);
        assert_eq!(most_feedback(0.0, 10.0), 1.0);
        assert_eq!(most_feedback(5.0, 10.0), 0.25);
        assert_eq!(most_feedback(0.0, 0.0), 0.0);
    }
}
