use super::{Glide, Note, has_ended};
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_step, lfo_sine, osc_step};

/// Only there so the sound starts and stops without a click.
const EDGES: AdsrParams = AdsrParams {
    attack: 0.01,
    decay: 0.0,
    sustain: 1.0,
    release: 0.02,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ThereminSettings {
    rate: f32,
    depth: f32,
    glide_seconds: f32,
}

impl ThereminSettings {
    pub fn read(params: Params) -> Self {
        Self {
            rate: params.number("vibratoRate", 0.0..=100.0).unwrap_or(5.0),
            depth: params.number("vibratoDepth", 0.0..=2_000.0).unwrap_or(8.0),
            glide_seconds: params.seconds("glide").unwrap_or(0.05),
        }
    }
}

/// A sine that never stops, with vibrato.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Theremin {
    settings: ThereminSettings,
    pitch: Glide,
    phase: f32,
    vibrato: f32,
    level: AdsrState,
    gate: u32,
    slide: bool,
}

impl Theremin {
    pub fn start(settings: ThereminSettings, note: Note) -> Self {
        Self {
            settings,
            pitch: Glide::at(note.frequency.unwrap_or(440.0)),
            phase: 0.0,
            vibrato: 0.0,
            level: AdsrState::IDLE,
            gate: note.gate,
            slide: note.slide,
        }
    }

    /// Carry on with the next note. Takes the new settings too, because one note can last a whole song.
    pub fn slide_to(
        self,
        settings: ThereminSettings,
        note: Note,
        sample_rate: f32,
    ) -> Option<Self> {
        let hz = note.frequency.unwrap_or(self.pitch.target);
        (self.slide && self.gate > 0).then(|| Self {
            settings,
            pitch: self.pitch.towards(hz, settings.glide_seconds, sample_rate),
            gate: note.gate,
            slide: note.slide,
            ..self
        })
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let pitch = self.pitch.step();
        let (sway, vibrato) = osc_step(self.vibrato, settings.rate, sample_rate, lfo_sine);
        let hz = (pitch.now + sway * settings.depth).clamp(0.0, sample_rate / 2.0);
        let (tone, phase) = osc_step(self.phase, hz, sample_rate, lfo_sine);
        let (gain, level) = adsr_step(self.level, &EDGES, self.gate > 0, 1.0 / sample_rate);
        let next = Self {
            pitch,
            phase,
            vibrato,
            level,
            gate: self.gate.saturating_sub(1),
            ..self
        };
        (tone * gain, (!has_ended(&level)).then_some(next))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// How far the wave moves in one sample, `turn` of the way through a sway of `depth` Hz.
    fn moved(hz: f32, depth: f32, turn: f32) -> f32 {
        let params = json!({ "vibratoDepth": depth });
        let settings = ThereminSettings::read(Params::new(params.as_object().expect("settings")));
        let note = Note {
            frequency: Some(hz),
            gate: 100,
            accent: false,
            slide: false,
            seed: 0,
        };
        let voice = Theremin {
            vibrato: turn,
            ..Theremin::start(settings, note)
        };
        voice.step(8_000.0).1.expect("a held note").phase * 8_000.0
    }

    #[test]
    fn vibrato_sways_up_first_and_by_its_depth() {
        assert!((moved(1_000.0, 200.0, 0.25) - 1_200.0).abs() < 0.1);
        assert!((moved(1_000.0, 200.0, 0.75) - 800.0).abs() < 0.1);
    }

    #[test]
    fn vibrato_stops_at_the_highest_pitch_there_can_be() {
        assert!((moved(3_900.0, 200.0, 0.25) - 4_000.0).abs() < 0.1);
    }
}
