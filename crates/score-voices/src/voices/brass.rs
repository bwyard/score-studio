//! Brass. Every overtone is as loud as its own pitch in Hz makes it, not its number: the mouthpiece and the bell let
//! some pitches through better than others, whichever note is played. Below about the cutoff of the bell the curve
//! rises, above it falls, and less steeply the louder the note is.
//!
//! The curve is the one Fletcher and Tarnopolsky describe ("Blowing pressure, power, and spectrum in trumpet playing",
//! 1999). Its numbers are fitted to the pp and ff notes of the University of Iowa's recordings.

use super::harmonics::{multiples, next_phase, room};
use super::line::{EVERY, Line};
use super::strike::CURVED;
use super::{Note, has_ended, moved};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step};

const OVERTONES: usize = 40;

/// How loud each pitch gets out of an instrument.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Bell {
    /// Where the curve turns, in octaves above 1 Hz.
    turns: f32,
    /// Slopes below and above it, as powers. One is 6 dB per octave.
    rises: f32,
    falls: f32,
}

impl Bell {
    const fn new(turns: f32, rises: f32, falls: f32) -> Self {
        Self {
            turns,
            rises,
            falls,
        }
    }

    /// This one at 0, the other at 1.
    fn blend(self, other: Self, share: f32) -> Self {
        let between = |from: f32, to: f32| from + (to - from) * share;
        Self {
            turns: between(self.turns, other.turns),
            rises: between(self.rises, other.rises),
            falls: between(self.falls, other.falls),
        }
    }

    /// Level of an overtone, by its octaves above 1 Hz.
    fn level(self, octaves: f32) -> f32 {
        let from_turn = octaves - self.turns;
        (from_turn * self.rises).exp2() / (1.0 + (from_turn * (self.rises + self.falls)).exp2())
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BrassSettings {
    pub level: AdsrParams,
    soft: Bell,
    loud: Bell,
}

impl BrassSettings {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        let (attack, soft, loud) = match name {
            // 1439 and 1601 Hz.
            "trumpet" => (
                0.025,
                Bell::new(10.49, 1.41, 5.80),
                Bell::new(10.64, 1.51, 3.47),
            ),
            // 812 and 1720 Hz.
            "trombone" => (
                0.045,
                Bell::new(9.67, 0.28, 5.43),
                Bell::new(10.75, 0.38, 2.62),
            ),
            // 474 and 499 Hz.
            "french-horn" => (
                0.06,
                Bell::new(8.89, 0.0, 3.59),
                Bell::new(8.96, 1.56, 2.29),
            ),
            // No recordings: a guess between trumpet and horn, 700 and 1000 Hz.
            "flugelhorn" => (0.04, Bell::new(9.45, 0.8, 5.0), Bell::new(9.97, 1.4, 3.4)),
            _ => return None,
        };
        let usual = AdsrParams {
            attack,
            decay: 0.15,
            sustain: 0.8,
            release: 0.12,
        };
        Some(Self {
            level: params.group("envelope").envelope(usual),
            soft,
            loud,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Brass {
    settings: BrassSettings,
    hz: f32,
    phase: f32,
    level: AdsrState,
    pub age: u32,
    pub gate: u32,
    tones: [Line; OVERTONES],
}

impl Brass {
    pub fn start(settings: BrassSettings, note: Note) -> Self {
        Self {
            settings,
            hz: note.frequency.unwrap_or(440.0),
            phase: 0.0,
            level: AdsrState::IDLE,
            age: 0,
            gate: note.gate,
            tones: [Line::at(0.0); OVERTONES],
        }
    }

    /// Work out how loud each overtone will be after the next [`EVERY`] samples.
    fn look_ahead(self, sample_rate: f32, hz: f32) -> Self {
        let dt = approximate(EVERY) / sample_rate;
        let (gain, level) =
            adsr_curve_step(self.level, &self.settings.level, CURVED, self.gate > 0, dt);
        let bell = self
            .settings
            .soft
            .blend(self.settings.loud, gain.clamp(0.0, 1.0));
        let lowest = hz.log2();
        let mut wanted = [0.0; OVERTONES];
        for (tone, n) in wanted.iter_mut().zip(1_u8..).take(room(hz, sample_rate)) {
            *tone = bell.level(lowest + f32::from(n).log2());
        }
        // Low notes have more overtones, and are not louder for it.
        let power: f32 = wanted.iter().map(|tone| tone * tone).sum();
        let gain = gain / power.sqrt().max(1e-9);
        let mut tones = self.tones;
        for (tone, wanted) in tones.iter_mut().zip(wanted) {
            *tone = tone.towards(wanted * gain);
        }
        Self {
            level,
            tones,
            ..self
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let hz = moved(self.hz, motion.pitch);
        let mut now = if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return (0.0, None);
            }
            self.look_ahead(sample_rate, hz)
        } else {
            self
        };
        let sound = multiples(now.phase)
            .zip(&now.tones)
            .take(room(hz, sample_rate))
            .map(|(sine, tone)| sine * tone.now())
            .sum::<f32>()
            * LEVEL;
        for tone in &mut now.tones {
            *tone = tone.next();
        }
        now.phase = next_phase(now.phase, hz, sample_rate);
        now.age = now.age.saturating_add(1);
        now.gate = now.gate.saturating_sub(1);
        (sound, Some(now))
    }
}

/// So that brass is about as loud as the other instruments.
const LEVEL: f32 = 0.8;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn bells(name: &str) -> [Bell; 2] {
        let params = json!({});
        let settings = BrassSettings::read(name, Params::new(params.as_object().expect("none")))
            .expect("a brass instrument");
        [settings.soft, settings.loud]
    }

    /// Instrument, soft or loud, pitch, which overtones, and their levels in dB.
    type Recorded = (&'static str, usize, f32, [f32; 6], [f32; 6]);

    /// Overtones in dB against the loudest one.
    fn overtones(bell: Bell, hz: f32, places: &[f32]) -> Vec<f32> {
        let decibels = |n: f32| 20.0 * bell.level((hz * n).log2()).log10();
        let most = (1_u8..40)
            .map(|n| decibels(f32::from(n)))
            .fold(f32::MIN, f32::max);
        places.iter().map(|n| decibels(*n) - most).collect()
    }

    #[test]
    fn overtones_are_as_loud_as_in_the_recordings() {
        // Overtones 1, 2, 3 and 6, then the ones closest to 2 and 4 kHz.
        let recorded: [Recorded; 5] = [
            (
                "trumpet",
                0,
                261.0,
                [1., 2., 3., 6., 8., 15.],
                [-20., -11., -9., -6., -21., -56.],
            ),
            (
                "trumpet",
                1,
                263.0,
                [1., 2., 3., 6., 8., 15.],
                [-22., -10., -5., -2., -9., -25.],
            ),
            (
                "trombone",
                0,
                175.0,
                [1., 2., 3., 6., 11., 17.],
                [-2., 0., -2., -10., -39., -59.],
            ),
            (
                "trombone",
                1,
                175.0,
                [1., 2., 3., 6., 11., 23.],
                [-7., -4., -3., -3., -7., -19.],
            ),
            (
                "french-horn",
                1,
                176.0,
                [1., 2., 3., 6., 11., 17.],
                [-11., -2., 0., -10., -19., -30.],
            ),
        ];
        for (name, loud, hz, places, levels) in recorded {
            let bell = if loud == 1 {
                bells(name)[1]
            } else {
                bells(name)[0]
            };
            // Nobody hears what is 50 dB below the rest.
            let ours = overtones(bell, hz, &places);
            for (ours, real) in ours.iter().zip(levels).filter(|(_, real)| *real > -50.0) {
                assert!(
                    (ours - real).abs() < 8.0,
                    "{name} at {hz} Hz: {ours}, not {real}"
                );
            }
        }
    }

    #[test]
    fn a_louder_note_is_brighter() {
        for name in ["trumpet", "trombone", "french-horn", "flugelhorn"] {
            let [soft, loud] = bells(name).map(|bell| overtones(bell, 262.0, &[12.0]));
            assert!(loud[0] > soft[0] + 6.0, "{name}: {loud:?} against {soft:?}");
        }
    }
}
