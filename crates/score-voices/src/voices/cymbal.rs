//! Hats, cymbals and what is shaken: noise through three bands, and tones that do not share a key.

use super::hihat::{Band, DETUNE};
use super::line::{EVERY, Line};
use super::strike::{Strike, fall};
use super::{most, tuned, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{lfo_sine, osc_step};
use prime_random::prng_range_f32;

/// Pitch in Hz and level of a steady tone.
type Tone = (f32, f32);

const RINGING: usize = 4;
const STRUCK: usize = 3;

/// What makes one kind of metal sound different from another. Fitted to recordings, so that the power of each has the
/// balance that was measured.
#[derive(Debug, PartialEq)]
struct Metal {
    /// Centre, resonance and level.
    bands: [(f32, f32, f32); 3],
    /// Tones that last as long as the noise.
    ringing: [Tone; RINGING],
    /// Bend of their fade, which can be slower than that of the noise.
    ringing_bend: f32,
    /// Tones of the hit itself, and the seconds in which they lose two thirds.
    struck: [Tone; STRUCK],
    struck_seconds: f32,
    fade: Strike,
    level: f32,
}

const fn fade(attack: f32, length: f32, bend: f32) -> Strike {
    Strike {
        attack,
        hold: 0.0,
        length,
        bend,
    }
}

const NONE: [Tone; STRUCK] = [(0.0, 0.0); STRUCK];

static CLOSED: Metal = Metal {
    bands: [
        (734.0, 0.4, 1.71),
        (3_911.0, 1.55, 2.4),
        (7_033.0, 2.07, 3.06),
    ],
    ringing: [
        (4_813.0, 0.317),
        (6_541.0, 0.282),
        (5_666.0, 0.224),
        (7_685.0, 0.178),
    ],
    ringing_bend: 4.0,
    struck: NONE,
    struck_seconds: 0.0,
    fade: fade(0.0003, 0.12, 4.0),
    level: 0.2,
};
static OPEN: Metal = Metal {
    bands: [
        (1_243.0, 0.35, 1.48),
        (4_169.0, 1.73, 1.84),
        (6_926.0, 2.36, 3.29),
    ],
    ringing: [
        (1_502.0, 0.317),
        (3_843.0, 0.376),
        (5_667.0, 0.335),
        (6_931.0, 0.224),
    ],
    ringing_bend: 5.0,
    struck: NONE,
    struck_seconds: 0.0,
    fade: fade(0.002, 0.6, 5.0),
    level: 0.17,
};
static CRASH: Metal = Metal {
    bands: [
        (551.0, 2.12, 3.51),
        (3_689.0, 1.7, 4.01),
        (6_969.0, 8.48, 3.05),
    ],
    ringing: [
        (5_023.0, 0.317),
        (3_437.0, 0.282),
        (5_790.0, 0.251),
        (7_580.0, 0.224),
    ],
    ringing_bend: 1.5,
    struck: [(455.0, 1.4), (554.0, 1.1), (783.0, 1.1)],
    struck_seconds: 0.025,
    fade: fade(0.001, 1.2, 1.5),
    level: 0.17,
};
static RIDE: Metal = Metal {
    bands: [
        (561.0, 1.05, 2.07),
        (5_051.0, 0.83, 2.21),
        (7_074.0, 7.31, 3.92),
    ],
    ringing: [
        (2_782.0, 0.422),
        (5_243.0, 0.355),
        (5_607.0, 0.355),
        (7_165.0, 0.251),
    ],
    ringing_bend: 2.0,
    struck: NONE,
    struck_seconds: 0.0,
    fade: fade(0.0003, 1.3, 4.0),
    level: 0.15,
};
static SHAKER: Metal = Metal {
    bands: [
        (7_345.0, 1.46, 1.79),
        (10_431.0, 3.99, 3.8),
        (11_414.0, 0.78, 1.37),
    ],
    ringing: [(0.0, 0.0); RINGING],
    ringing_bend: 0.0,
    struck: NONE,
    struck_seconds: 0.0,
    fade: fade(0.022, 0.08, 3.0),
    level: 0.3,
};
static TAMBOURINE: Metal = Metal {
    bands: [
        (6_352.0, 9.91, 1.57),
        (6_607.0, 3.16, 4.97),
        (10_549.0, 2.82, 1.32),
    ],
    ringing: [(0.0, 0.0); RINGING],
    ringing_bend: 0.0,
    struck: NONE,
    struck_seconds: 0.0,
    fade: fade(0.004, 0.17, 3.0),
    level: 0.2,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CymbalSettings {
    metal: &'static Metal,
    fade: Strike,
    /// Level of the tones, and of the noise.
    tones: f32,
    hiss: f32,
}

impl CymbalSettings {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        let metal = match name {
            "hihat909" if params.flag("open") => &OPEN,
            "hihat909" => &CLOSED,
            "hihatopen909" => &OPEN,
            "crash" => &CRASH,
            "ride" => &RIDE,
            "shaker" => &SHAKER,
            "tambourine" => &TAMBOURINE,
            _ => return None,
        };
        let bell = (name == "ride")
            .then_some(params)
            .and_then(|params| params.number("bell", 0.0..=1.0))
            .unwrap_or(0.5);
        Some(Self {
            metal,
            fade: Strike {
                length: params.seconds("decay").unwrap_or(metal.fade.length),
                ..metal.fade
            },
            tones: 2.0 * bell * metal.level,
            hiss: 2.0 * (1.0 - bell) * metal.level,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cymbal {
    settings: CymbalSettings,
    age: u32,
    noise: u32,
    bands: [Band; 3],
    ringing: [f32; RINGING],
    struck: [f32; STRUCK],
    /// Fade of the noise, and of the tones.
    hiss_fade: Line,
    tone_fade: Line,
}

impl Cymbal {
    pub fn start(settings: CymbalSettings, seed: u32) -> Self {
        let [low, middle, top] = settings.metal.bands;
        let (low, seed) = Band::detuned((low.0, low.1), seed);
        let (middle, seed) = Band::detuned((middle.0, middle.1), seed);
        let (top, seed) = Band::detuned((top.0, top.1), seed);
        // Where the first tone is in its wave differs too, or every hit starts with the same click.
        let (place, noise) = prng_range_f32(seed, 0.0, DETUNE);
        Self {
            settings,
            age: 0,
            noise,
            bands: [low, middle, top],
            ringing: [place; RINGING],
            struck: [0.0; STRUCK],
            hiss_fade: Line::at(1.0),
            tone_fade: Line::at(1.0),
        }
    }

    #[inline]
    pub fn step(mut self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let CymbalSettings { metal, fade, .. } = self.settings;
        let age = approximate(self.age) / sample_rate;
        if self.age.is_multiple_of(EVERY) {
            let then = age + approximate(EVERY) / sample_rate;
            let left = |bend| fall(1.0, 0.0, fade.length, bend, then);
            self.hiss_fade = self.hiss_fade.towards(left(fade.bend));
            self.tone_fade = self.tone_fade.towards(left(metal.ringing_bend));
        }
        let hiss_level = (age / fade.attack).min(1.0) * self.hiss_fade.now();
        // Each band has noise of its own, so that their power adds up whatever their phases.
        let mut hiss = 0.0;
        for (band, (_, _, level)) in self.bands.iter_mut().zip(metal.bands) {
            let (noise, seed) = white_noise(self.noise);
            let (passed, next) = band.step(noise, sample_rate, motion);
            self.noise = seed;
            *band = next;
            hiss += passed * level;
        }
        let ringing = sines(&mut self.ringing, &metal.ringing, sample_rate, motion);
        let mut tones = ringing * self.tone_fade.now();
        // Inaudible after this, and most have none.
        if age < 12.0 * metal.struck_seconds {
            tones += sines(&mut self.struck, &metal.struck, sample_rate, motion)
                * (-age / metal.struck_seconds).exp()
                * hiss_level;
        }
        let sound = self.settings.hiss * hiss * hiss_level + self.settings.tones * tones;
        self.hiss_fade = self.hiss_fade.next();
        self.tone_fade = self.tone_fade.next();
        self.age = self.age.saturating_add(1);
        (sound, (!fade.is_over(age)).then_some(self))
    }
}

/// The sum of some sines, after moving each of them on.
fn sines<const N: usize>(
    phases: &mut [f32; N],
    tones: &[Tone; N],
    sample_rate: f32,
    motion: Motion,
) -> f32 {
    phases
        .iter_mut()
        .zip(tones)
        .filter(|(_, (_, level))| *level > 0.0)
        .map(|(place, (hz, level))| {
            let (sine, phase) = osc_step(*place, tuned(*hz, motion), sample_rate, lfo_sine);
            *place = phase;
            sine * level * most(hz * motion.pitch)
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn settings(name: &str, params: &serde_json::Value) -> CymbalSettings {
        CymbalSettings::read(name, Params::new(params.as_object().expect("settings")))
            .expect("a cymbal")
    }

    #[test]
    fn only_a_ride_has_a_bell() {
        for (name, same) in [("ride", false), ("crash", true), ("shaker", true)] {
            let [plain, bell] =
                [json!({}), json!({ "bell": 1 })].map(|given| settings(name, &given));
            assert_eq!(plain == bell, same, "{name}");
        }
    }

    #[test]
    fn a_tone_that_is_too_high_to_be_heard_is_silent() {
        for (pitch, silent) in [(1.0, false), (2.0, true)] {
            let motion = Motion {
                pitch,
                ..Motion::STILL
            };
            let tone = sines(&mut [0.1], &[(12_000.0, 1.0)], 48_000.0, motion);
            assert_eq!(tone.abs() <= 0.0, silent, "{pitch} times 12 kHz: {tone}");
        }
    }

    #[test]
    fn no_two_hits_start_at_the_same_place_in_their_first_tone() {
        let ride = settings("ride", &json!({}));
        let [[first, ..], [second, ..]] = [1, 2].map(|seed| Cymbal::start(ride, seed).ringing);
        assert!((first - second).abs() > 1e-6, "{first} and {second}");
    }
}
