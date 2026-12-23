use super::{has_ended, hit_envelope, mean, resonance, white_noise};
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_step};
use prime_random::prng_range_f32;
use prime_signal::{SvfState, svf_step};

/// Centre and resonance of each band.
const BANDS: [(f32, f32); 3] = [(3_500.0, 1.5), (6_000.0, 2.0), (10_000.0, 1.5)];
/// Each hit moves its bands by up to this much, so a roll does not sound like a machine gun.
const DETUNE: f32 = 0.02;
const HIGH_CUTOFF: f32 = 4_000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HihatSettings {
    level: AdsrParams,
    high_q: f32,
}

impl HihatSettings {
    pub fn read(params: Params) -> Self {
        let open = params.flag("open");
        let decay = params
            .seconds("decay")
            .unwrap_or(if open { 0.3 } else { 0.06 });
        Self {
            level: hit_envelope(0.001, decay),
            high_q: resonance(1.0),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Band {
    centre: f32,
    q: f32,
    state: SvfState,
}

impl Band {
    /// A band close to its usual place, and the seed after it.
    fn detuned((centre, q): (f32, f32), seed: u32) -> (Self, u32) {
        let (detune, seed) = prng_range_f32(seed, 1.0 - DETUNE, 1.0 + DETUNE);
        let band = Self {
            centre: centre * detune,
            q,
            state: SvfState::REST,
        };
        (band, seed)
    }

    fn step(self, input: f32, sample_rate: f32) -> (f32, Self) {
        let (out, state) = svf_step(self.state, input, self.centre, self.q, sample_rate);
        (out.band / self.q, Self { state, ..self })
    }
}

/// Noise through three resonant bands, with the low end taken off.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat {
    settings: HihatSettings,
    bands: [Band; BANDS.len()],
    high: SvfState,
    level: AdsrState,
    noise: u32,
}

impl Hihat {
    pub fn start(settings: HihatSettings, seed: u32) -> Self {
        let [low, middle, top] = BANDS;
        let (low, seed) = Band::detuned(low, seed);
        let (middle, seed) = Band::detuned(middle, seed);
        let (top, noise) = Band::detuned(top, seed);
        Self {
            settings,
            bands: [low, middle, top],
            high: SvfState::REST,
            level: AdsrState::IDLE,
            noise,
        }
    }

    pub fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let (hiss, noise) = white_noise(self.noise);
        let filtered = self.bands.map(|band| band.step(hiss, sample_rate));
        let metal = mean(filtered.map(|(sample, _)| sample));
        let (sharp, high) = svf_step(
            self.high,
            metal,
            HIGH_CUTOFF,
            self.settings.high_q,
            sample_rate,
        );
        let (gain, level) = adsr_step(self.level, &self.settings.level, true, 1.0 / sample_rate);
        let next = Self {
            bands: filtered.map(|(_, band)| band),
            high,
            level,
            noise,
            ..self
        };
        (sharp.high * gain, (!has_ended(&level)).then_some(next))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Map;

    #[test]
    fn each_hit_moves_its_bands_a_little() {
        let settings = HihatSettings::read(Params::new(&Map::new()));
        let hits: Vec<_> = (0..500)
            .map(|seed| Hihat::start(settings, seed).bands.map(|band| band.centre))
            .collect();
        for (band, (usual, _)) in BANDS.iter().enumerate() {
            let moved = hits.iter().map(|centres| centres[band] / usual);
            let (lowest, highest) = moved.fold((f32::MAX, f32::MIN), |(low, high), by| {
                (low.min(by), high.max(by))
            });
            assert!((0.98..0.985).contains(&lowest), "{usual} Hz: {lowest}");
            assert!((1.015..=1.02).contains(&highest), "{usual} Hz: {highest}");
        }
    }
}
