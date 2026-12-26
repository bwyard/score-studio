//! Electric pianos. A hammer hits a bar or a reed, which swings past a pickup. The pickup gives the change of the field
//! it stands in, and that field gets weaker with distance. So a wide swing has many overtones and a small one almost
//! none, and the sound gets softer by itself as the note fades.
//!
//! The field of a small magnet at a distance `x` to its side is `1 / (1 + x²)^1.5`. Its change was fitted to recordings of
//! a Rhodes and a Wurlitzer. Formulas with more settings did no better on keys they were not fitted to. From the lowest to the highest note the bar turned out to swing equally fast, so equally far
//! in Hz times distance.

use super::harmonics::{HIGHEST, next_phase};
use super::{Note, moved};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::lfo_sine;

/// The pitch the settings are for: the B below middle C.
const MIDDLE: f32 = 247.0;
/// Fall to a thousandth, which is 60 dB.
const TO_SILENCE: f32 = 6.908;
/// The bar cannot swing further than this.
const WIDEST: f32 = 1.8;
/// Seconds in which the metal ping of a bar fades by 60 dB.
const PING_SECONDS: f32 = 0.55;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PickupSettings {
    pub attack: f32,
    /// Seconds a note is held when nothing else is said.
    pub held: f32,
    /// Seconds until a note at [`MIDDLE`] is 60 dB quieter, when nobody lets go of it.
    length: f32,
    /// How much faster high notes fade.
    shorter: f32,
    release: f32,
    /// How fast the bar swings: its reach at 1 Hz.
    speed: f32,
    /// How far beside the middle of the pickup it rests.
    beside: f32,
    /// Pitch of the ping as a multiple of the note, and its reach as a share of the swing.
    ping: [f32; 2],
}

impl PickupSettings {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        let usual = match name {
            "rhodes" => Self {
                attack: 0.002,
                held: 1.8,
                length: 15.0,
                shorter: 0.6,
                release: 0.3,
                speed: 225.0,
                beside: 0.33,
                ping: [7.16, 0.007],
            },
            "wurlitzer" => Self {
                attack: 0.002,
                held: 1.2,
                length: 9.0,
                shorter: 1.2,
                release: 0.15,
                speed: 190.0,
                beside: 0.42,
                ping: [0.0, 0.0],
            },
            _ => return None,
        };
        let envelope = params.group("envelope");
        let decay = envelope.seconds("decay");
        Some(Self {
            // Any faster is a click.
            attack: envelope
                .seconds("attack")
                .unwrap_or(usual.attack)
                .max(0.001),
            held: decay.unwrap_or(usual.held),
            length: decay.unwrap_or(usual.length).max(0.01),
            release: envelope
                .seconds("release")
                .unwrap_or(usual.release)
                .max(0.004),
            ..usual
        })
    }
}

/// A bar that was hit and swings past its pickup.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pickup {
    settings: PickupSettings,
    hz: f32,
    phase: f32,
    ping: f32,
    pub age: u32,
    pub gate: u32,
    /// Per second.
    fading: f32,
}

impl Pickup {
    pub fn start(settings: PickupSettings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(MIDDLE);
        Self {
            settings,
            hz,
            phase: 0.0,
            ping: 0.0,
            age: 0,
            gate: note.gate,
            // The lowest bars do not ring for minutes.
            fading: TO_SILENCE / settings.length * (hz / MIDDLE).max(0.4).powf(settings.shorter),
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let hz = moved(self.hz, motion.pitch);
        let age = approximate(self.age) / sample_rate;
        let let_go = approximate(self.age.saturating_sub(self.gate)) / sample_rate;
        let left = (-self.fading * age - TO_SILENCE * let_go / settings.release).exp();
        let reach = (settings.speed / hz).min(WIDEST) * left;
        let [ratio, share] = settings.ping;
        let metal = if ratio * hz < HIGHEST * sample_rate {
            share * (-TO_SILENCE * age / PING_SECONDS).exp()
        } else {
            0.0
        };
        let sine = |phase: f32| lfo_sine(phase.fract());
        let place = settings.beside + reach * (sine(self.phase) + metal * sine(self.ping));
        let speed = left * (sine(self.phase + 0.25) + ratio * metal * sine(self.ping + 0.25));
        let start = (age / settings.attack).min(1.0);
        let next = Self {
            phase: next_phase(self.phase, hz, sample_rate),
            ping: next_phase(self.ping, ratio * hz, sample_rate),
            age: self.age.saturating_add(1),
            ..self
        };
        (
            LEVEL * start * speed * change(place),
            (left > 1e-3).then_some(next),
        )
    }
}

/// How fast the field changes at some distance from its middle.
fn change(place: f32) -> f32 {
    let root = place.mul_add(place, 1.0).sqrt();
    place / root.powi(5)
}

/// So that electric pianos are about as loud as the other instruments.
const LEVEL: f32 = 3.0;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::f32::consts::TAU;

    /// The first overtones of one swing in dB, against the loudest of them.
    fn overtones(name: &str, reach: f32) -> Vec<f32> {
        let params = json!({});
        let settings = PickupSettings::read(name, Params::new(params.as_object().expect("none")))
            .expect("an electric piano");
        let swing: Vec<f32> = (0_u16..512)
            .map(|i| {
                let phase = f32::from(i) / 512.0 * TAU;
                phase.cos() * change(settings.beside + reach * phase.sin())
            })
            .collect();
        let levels: Vec<f32> = (1_u8..=6)
            .map(|n| {
                let part = |turn: fn(f32) -> f32| {
                    swing
                        .iter()
                        .zip(0_u16..)
                        .map(|(x, i)| x * turn(TAU * f32::from(n) * f32::from(i) / 512.0))
                        .sum::<f32>()
                };
                20.0 * part(f32::sin).hypot(part(f32::cos)).log10()
            })
            .collect();
        let most = levels.iter().copied().fold(f32::MIN, f32::max);
        levels.iter().map(|level| level - most).collect()
    }

    #[test]
    fn a_swing_has_the_overtones_of_the_recordings() {
        let recorded = [
            ("rhodes", 1.65, [-10., 0., -3., -3., -1., -15.]),
            ("rhodes", 1.65, [-11., 0., -6., -5., -7., -14.]),
            ("rhodes", 0.45, [0., -6., -12., -41., -36., -46.]),
            ("wurlitzer", 1.15, [0., -1., 0., -16., -5., -23.]),
        ];
        for (name, reach, levels) in recorded {
            let ours = overtones(name, reach);
            for (ours, real) in ours.iter().zip(levels).filter(|(_, real)| *real > -20.0) {
                assert!(
                    (ours - real).abs() < 6.0,
                    "{name}, {reach}: {ours}, not {real}"
                );
            }
        }
    }

    #[test]
    fn a_small_swing_is_almost_a_sine() {
        for name in ["rhodes", "wurlitzer"] {
            let ours = overtones(name, 0.05);
            assert!(
                ours[0] == 0.0 && ours[1..].iter().all(|level| *level < -25.0),
                "{name}: {ours:?}"
            );
        }
    }
}
