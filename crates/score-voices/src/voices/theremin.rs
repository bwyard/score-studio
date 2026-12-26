use super::{Glide, Note, has_ended};
use crate::motion::Motion;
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
    pub level: AdsrState,
    pub gate: u32,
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

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let pitch = self.pitch.step();
        let (sway, vibrato) = osc_step(self.vibrato, settings.rate, sample_rate, lfo_sine);
        let hz = ((pitch.now + sway * settings.depth) * motion.pitch).clamp(0.0, sample_rate / 2.0);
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
            bend: 1.0,
            gate: 100,
            velocity: 1.0,
            accent: false,
            slide: false,
            seed: 0,
            time: 0.0,
        };
        let voice = Theremin {
            vibrato: turn,
            ..Theremin::start(settings, note)
        };
        voice
            .step(8_000.0, Motion::STILL)
            .1
            .expect("a held note")
            .phase
            * 8_000.0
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
    fn note(gate: u32, slide: bool) -> Note {
        Note {
            frequency: Some(200.0),
            bend: 1.0,
            gate,
            velocity: 1.0,
            accent: false,
            slide,
            seed: 0,
            time: 0.0,
        }
    }

    #[test]
    fn only_a_held_sliding_note_glides_and_it_takes_over_the_next_one() {
        let settings = ThereminSettings {
            rate: 0.0,
            depth: 0.0,
            glide_seconds: 0.1,
        };
        let glide = |held: Note| {
            Theremin::start(settings, held).slide_to(settings, note(500, true), 1_000.0)
        };
        assert_eq!(glide(note(10, false)), None);
        assert_eq!(glide(note(0, true)), None);
        assert_eq!(glide(note(0, false)), None);
        let next = glide(note(10, true)).expect("a glide");
        assert_eq!(
            (next.gate, next.slide, next.pitch.target),
            (500, true, 200.0)
        );
        let last = Theremin::start(settings, note(10, true))
            .slide_to(settings, note(500, false), 1_000.0)
            .expect("a glide");
        assert!(!last.slide);
    }

    #[test]
    fn it_starts_in_10_ms_and_stops_in_20() {
        let settings = ThereminSettings {
            rate: 0.0,
            depth: 0.0,
            glide_seconds: 0.0,
        };
        // A wave of 1,000 Hz, so a peak is never more than 5 samples away.
        let high = Note {
            frequency: Some(1_000.0),
            bend: 1.0,
            ..note(500, false)
        };
        let mut voice = Some(Theremin::start(settings, high));
        let sound: Vec<f32> = std::iter::from_fn(|| {
            let (sample, next) = voice?.step(10_000.0, Motion::STILL);
            voice = next;
            Some(sample.abs())
        })
        .collect();
        for (sample, level) in [(50, 0.5), (150, 1.0), (450, 1.0), (600, 0.5), (650, 0.25)] {
            let around = sound
                .get(sample - 5..sample + 5)
                .expect("a note that still sounds");
            let peak = around.iter().copied().fold(0.0, f32::max);
            assert!((peak - level).abs() < 0.08, "{peak} after {sample}");
        }
        assert!((695..=705).contains(&sound.len()), "{}", sound.len());
    }
}
