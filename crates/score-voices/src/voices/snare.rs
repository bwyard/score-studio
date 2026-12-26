use super::strike::{CURVED, Strike};
use super::{tuned, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};
use prime_signal::{SvfState, svf_step};

/// Pitch and level of the two tones of the drum's skin.
/// The pitch it is tuned to.
pub const PITCH: f32 = 182.0;
const TONES: [(f32, f32); 2] = [(PITCH, 0.6), (330.0, 0.2)];
const BODY: Strike = Strike {
    attack: 0.0005,
    hold: 0.0,
    length: 0.12,
    bend: CURVED,
};
const RATTLE_LEVEL: f32 = 0.5;
const RATTLE_Q: f32 = 0.8;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SnareSettings {
    rattle: Strike,
    tone: f32,
}

impl SnareSettings {
    pub fn read(params: Params) -> Self {
        Self {
            rattle: Strike {
                attack: 0.001,
                hold: 0.0,
                length: params.seconds("decay").unwrap_or(0.12),
                bend: 1.0,
            },
            tone: params.number("tone", 20.0..=20_000.0).unwrap_or(5_000.0),
        }
    }
}

/// Two short tones under a burst of filtered noise.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snare {
    settings: SnareSettings,
    age: u32,
    phases: [f32; TONES.len()],
    filter: SvfState,
    noise: u32,
}

impl Snare {
    pub fn start(settings: SnareSettings, seed: u32) -> Self {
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
        let [(low_hz, low_level), (high_hz, high_level)] = TONES;
        let [low, high] = self.phases;
        let (low, low_phase) = osc_step(low, tuned(low_hz, motion), sample_rate, lfo_sine);
        let (high, high_phase) = osc_step(high, tuned(high_hz, motion), sample_rate, lfo_sine);
        let body = low * low_level + high * high_level;
        let (hiss, noise) = white_noise(self.noise);
        let (filtered, filter) = svf_step(self.filter, hiss, settings.tone, RATTLE_Q, sample_rate);
        let rattle = filtered.band / RATTLE_Q * RATTLE_LEVEL;
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            phases: [low_phase, high_phase],
            filter,
            noise,
        };
        let ended = BODY.is_over(age) && settings.rattle.is_over(age);
        (
            body * BODY.level(age) + rattle * settings.rattle.level(age),
            (!ended).then_some(next),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const RATE: f32 = 48_000.0;

    fn hit(decay: f32) -> Vec<f32> {
        let params = json!({ "decay": decay });
        let settings = SnareSettings::read(Params::new(params.as_object().expect("settings")));
        std::iter::successors(
            Some(Snare::start(settings, 7).step(RATE, Motion::STILL)),
            |(_, voice)| voice.map(|voice| voice.step(RATE, Motion::STILL)),
        )
        .map(|(sample, _)| sample)
        .take(4_000)
        .collect()
    }

    #[test]
    fn the_skin_is_two_tones_at_their_own_levels() {
        for (n, sample) in (0_u16..).zip(hit(0.0)) {
            let age = f32::from(n) / RATE;
            // The oscillators start one sample in.
            let tone = |hz: f32| ((age + 1.0 / RATE) * hz * std::f32::consts::TAU).sin();
            let body = (0.6 * tone(182.0) + 0.2 * tone(330.0)) * BODY.level(age);
            assert!((sample - body).abs() < 1e-3, "{sample} at {n}, not {body}");
        }
    }

    #[test]
    fn the_rattle_is_noise_added_to_the_skin_at_its_own_level() {
        let noise =
            std::iter::successors(Some(white_noise(7)), |(_, seed)| Some(white_noise(*seed)));
        let (along, power) = hit(60.0).iter().zip(hit(0.0)).zip(noise).fold(
            (0.0, 0.0),
            |(along, power), ((both, body), (hiss, _))| {
                let rattle = both - body;
                (along + rattle * hiss, power + rattle * rattle)
            },
        );
        assert!(along > 0.0);
        let level = (power / 4_000.0).sqrt();
        assert!((0.12..0.17).contains(&level), "{level}");
    }
}
