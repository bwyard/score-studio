use super::strike::{CURVED, Strike};
use super::{mean, resonance, tuned, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_random::prng_range_f32;
use prime_signal::{SvfState, svf_step};

/// Centre and resonance of each band.
const BANDS: [(f32, f32); 3] = [(3_500.0, 1.5), (6_000.0, 2.0), (10_000.0, 1.5)];
/// Each hit moves its bands by up to this much, so a roll does not sound like a machine gun.
pub const DETUNE: f32 = 0.02;
const HIGH_CUTOFF: f32 = 4_000.0;
/// Makes a closed hi-hat, which is over in no time, stand up to a kick.
pub const LEVEL: f32 = 1.6;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HihatSettings {
    level: Strike,
    high_q: f32,
}

impl HihatSettings {
    pub fn read(params: Params) -> Self {
        Self {
            level: fade(params, false),
            high_q: resonance(1.0),
        }
    }
}

/// How a hi-hat dies: a closed one in a curve, an open one almost in a straight line. Measured from
/// recordings of a TR-808.
pub fn fade(params: Params, always_open: bool) -> Strike {
    // One that is always open takes the word from a song, but it is nothing to set.
    let open = if always_open {
        let _ = params.is_marked("open");
        true
    } else {
        params.flag("open")
    };
    let (length, bend) = if open { (0.3, 0.5) } else { (0.08, CURVED) };
    Strike {
        attack: 0.001,
        hold: 0.0,
        length: params.seconds_or("decay", length),
        bend,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Band {
    centre: f32,
    q: f32,
    state: SvfState,
}

impl Band {
    /// A band close to its usual place, and the seed after it.
    pub fn detuned((centre, q): (f32, f32), seed: u32) -> (Self, u32) {
        let (detune, seed) = prng_range_f32(seed, 1.0 - DETUNE, 1.0 + DETUNE);
        let band = Self {
            centre: centre * detune,
            q,
            state: SvfState::REST,
        };
        (band, seed)
    }

    #[inline]
    pub fn step(self, input: f32, sample_rate: f32, motion: Motion) -> (f32, Self) {
        let centre = tuned(self.centre, motion);
        let (out, state) = svf_step(self.state, input, centre, self.q, sample_rate);
        (out.band / self.q, Self { state, ..self })
    }
}

/// Noise through three resonant bands, with the low end taken off.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hihat {
    settings: HihatSettings,
    bands: [Band; BANDS.len()],
    high: SvfState,
    age: u32,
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
            age: 0,
            noise,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let (hiss, noise) = white_noise(self.noise);
        let filtered = self.bands.map(|band| band.step(hiss, sample_rate, motion));
        let metal = mean(filtered.map(|(sample, _)| sample));
        let (sharp, high) = svf_step(
            self.high,
            metal,
            tuned(HIGH_CUTOFF, motion),
            self.settings.high_q,
            sample_rate,
        );
        let level = self.settings.level;
        let age = approximate(self.age) / sample_rate;
        let next = Self {
            bands: filtered.map(|(_, band)| band),
            high,
            age: self.age.saturating_add(1),
            noise,
            ..self
        };
        (
            sharp.high * level.level(age) * LEVEL,
            (!level.is_over(age)).then_some(next),
        )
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
