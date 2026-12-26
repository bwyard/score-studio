//! The long bass of an 808 kick, played as notes: a sine that starts too high, falls to its pitch and fades.

use super::kick808::pressed;
use super::line::{EVERY, Line};
use super::strike::{CURVED, fall};
use super::{Note, has_ended, moved};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step, lfo_sine, osc_step};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bass808Settings {
    pub level: AdsrParams,
    /// Semitones above the note that it starts at, and the seconds it takes to get there.
    pitch_from: f32,
    pitch_fall: f32,
    /// How hard the sine is pressed against its limits, for overtones that small speakers can play.
    drive: f32,
}

impl Bass808Settings {
    pub fn read(params: Params) -> Self {
        Self {
            level: params.group("envelope").envelope(AdsrParams {
                attack: 0.002,
                decay: 5.0,
                sustain: 0.0,
                release: 0.06,
            }),
            pitch_from: params.number("pitchFrom", -48.0..=48.0).unwrap_or(24.0),
            pitch_fall: params.seconds("pitchFall").unwrap_or(0.05),
            drive: params.number("drive", 0.0..=50.0).unwrap_or(2.0),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bass808 {
    settings: Bass808Settings,
    hz: f32,
    phase: f32,
    level: AdsrState,
    gain: Line,
    pub age: u32,
    pub gate: u32,
}

impl Bass808 {
    pub fn start(settings: Bass808Settings, note: Note) -> Self {
        Self {
            settings,
            hz: note.frequency.unwrap_or(55.0),
            phase: 0.0,
            level: AdsrState::IDLE,
            gain: Line::at(0.0),
            age: 0,
            gate: note.gate,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let (gain, level) = if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return (0.0, None);
            }
            let dt = approximate(EVERY) / sample_rate;
            let held = self.gate > 0;
            let (gain, level) = adsr_curve_step(self.level, &settings.level, CURVED, held, dt);
            (self.gain.towards(gain), level)
        } else {
            (self.gain, self.level)
        };
        let age = approximate(self.age) / sample_rate;
        let above = fall(settings.pitch_from, 0.0, settings.pitch_fall, CURVED, age);
        let above = if above.abs() > 0.0 {
            (above / 12.0).exp2()
        } else {
            1.0
        };
        let hz = moved(self.hz, motion.pitch * above);
        let (sine, phase) = osc_step(self.phase, hz, sample_rate, lfo_sine);
        let sound = pressed(sine, gain.now(), settings.drive * motion.drive);
        let next = Self {
            phase,
            level,
            gain: gain.next(),
            age: self.age.saturating_add(1),
            gate: self.gate.saturating_sub(1),
            ..self
        };
        (sound, Some(next))
    }
}
