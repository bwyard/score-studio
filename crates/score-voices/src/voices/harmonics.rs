//! Sounds made of sines at whole multiples of one pitch: plucked strings and organs.
//!
//! All of them follow from one phase. The sine of each multiple is worked out from the two before it, so a string with
//! forty of them needs a single sine and cosine.

use super::{Note, moved};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::lfo_sine;

/// Nothing above this share of the sample rate, where sounds would come back as false lower ones.
pub const HIGHEST: f32 = 0.45;

/// `sin(2π n × phase)` for n = 1, 2, 3, …
pub fn multiples(phase: f32) -> impl Iterator<Item = f32> {
    let twice_cosine = 2.0 * lfo_sine((phase + 0.25).fract());
    std::iter::successors(Some((lfo_sine(phase), 0.0)), move |(sine, before)| {
        Some((twice_cosine * sine - before, *sine))
    })
    .map(|(sine, _)| sine)
}

/// How many multiples of a pitch there is room for.
pub fn room(hz: f32, sample_rate: f32) -> usize {
    crate::convert::whole(f64::from(HIGHEST * sample_rate / hz)) as usize
}

pub fn next_phase(phase: f32, hz: f32, sample_rate: f32) -> f32 {
    (phase + hz / sample_rate).fract()
}

// ── Strings ──────────────────────────────────────────────────────────────────

const OVERTONES: usize = 40;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StringSettings {
    /// Where it is plucked, as a share of its length. Close to the end is thin and bright.
    pluck: f32,
    /// Where its pickup is, if it has one of its own sound. It does not hear the overtones that rest there.
    pickup: Option<f32>,
    /// Seconds until the lowest tone is 60 dB quieter, for a note at `MIDDLE`. Lower notes ring longer.
    pub length: f32,
    /// How much faster the highs go.
    damping: f32,
    /// Seconds a note takes to stop when it is let go.
    release: f32,
    /// Strings plucked near the end are thinner, so they need more.
    pub volume: f32,
}

/// Middle C, about. Lower strings ring longer.
const MIDDLE: f32 = 261.6;
/// Fall to a thousandth, which is 60 dB.
const TO_SILENCE: f32 = 6.908;

impl StringSettings {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        let (pluck, length, damping, release, volume) = match name {
            "pluck" => (0.2, 1.2, 0.05, 0.08, 0.27),
            "karplus" => (0.45, 2.0, 0.02, 0.08, 0.25),
            "guitar" => (0.13, 3.5, 0.012, 0.08, 0.25),
            "acoustic-guitar" => (0.22, 4.0, 0.03, 0.08, 0.25),
            "bass-guitar" => (0.25, 2.5, 0.04, 0.08, 0.3),
            "clavinet" => (0.07, 5.0, 0.006, 0.03, 0.28),
            _ => return None,
        };
        let envelope = params.group("envelope");
        Some(Self {
            pluck,
            pickup: (name == "clavinet").then_some(0.2),
            length: envelope.seconds("decay").unwrap_or(length).max(0.01),
            damping,
            // Any faster is a click.
            release: envelope.seconds("release").unwrap_or(release).max(0.004),
            volume,
        })
    }
}

/// A string that was plucked and left alone. Its sound is a function of its age: each overtone fades at its own pace.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plucked {
    settings: StringSettings,
    hz: f32,
    phase: f32,
    pub age: u32,
    pub gate: u32,
    /// How fast the lowest tone fades, and how much faster those above do, per second.
    fading: [f32; 2],
}

impl Plucked {
    pub fn start(settings: StringSettings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(MIDDLE);
        let fading = TO_SILENCE / settings.length * (hz / MIDDLE).sqrt();
        Self {
            settings,
            hz,
            phase: 0.0,
            age: 0,
            gate: note.gate,
            fading: [fading, fading * settings.damping],
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let hz = moved(self.hz, motion.pitch);
        let age = approximate(self.age) / sample_rate;
        let [slow, extra] = self.fading;
        let since = approximate(self.age.saturating_sub(self.gate)) / sample_rate;
        let let_go = (-TO_SILENCE * since / self.settings.release).exp();
        let level = (-slow * age).exp() * let_go;
        // Overtone n fades by another q^(n²).
        let q = (-extra * age).exp();
        let faded = std::iter::successors(Some((q, q * q * q)), |(level, step)| {
            Some((level * step, step * q * q))
        });
        // A string pulled aside at one place has overtones of sin(πnp) / n.
        let shape = multiples(self.settings.pluck / 2.0);
        let at_pickup = self.settings.pickup.unwrap_or(0.0) / 2.0;
        let heard = multiples(at_pickup).map(|sine| if at_pickup > 0.0 { sine } else { 1.0 });
        let sound: f32 = multiples(self.phase)
            .zip(faded)
            .zip(shape.zip(heard).map(|(shape, heard)| shape * heard))
            .zip(1_u8..)
            .take(OVERTONES.min(room(hz, sample_rate)))
            // The rest is quieter still.
            .take_while(|(((_, (fade, _)), _), _)| *fade > 1e-4)
            .map(|(((sine, (fade, _)), shape), n)| sine * fade * shape / f32::from(n))
            .sum();
        let next = Self {
            phase: next_phase(self.phase, hz, sample_rate),
            age: self.age.saturating_add(1),
            ..self
        };
        (sound * level, (level > 1e-3).then_some(next))
    }
}

// ── Organs ───────────────────────────────────────────────────────────────────

/// Which multiple of an octave below the note each drawbar of a Hammond adds: 16', 5⅓', 8', 4', 2⅔', 2', 1⅗', 1⅓', 1'.
const DRAWBARS: [usize; 9] = [1, 3, 2, 4, 6, 8, 10, 12, 16];
/// The jazz setting, 88 8000 003. Each step of a drawbar is 3 dB, and 8 is all the way out.
const PULLED: [f32; 9] = [1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.18];
const KEY_SECONDS: f32 = 0.004;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Organ {
    hz: f32,
    phase: f32,
    level: f32,
    pub gate: u32,
}

impl Organ {
    pub fn start(note: Note) -> Self {
        Self {
            hz: note.frequency.unwrap_or(MIDDLE),
            phase: 0.0,
            level: 0.0,
            gate: note.gate,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let hz = moved(self.hz, motion.pitch) / 2.0;
        let room = room(hz, sample_rate);
        let pulled = |n: usize| {
            let drawbar = DRAWBARS
                .iter()
                .zip(PULLED)
                .find(|(multiple, _)| **multiple == n);
            drawbar.map_or(0.0, |(_, level)| level)
        };
        let tone: f32 = multiples(self.phase)
            .zip(1..)
            .take(room.min(16))
            .map(|(sine, n)| sine * pulled(n))
            .sum();
        let most = 1.0 / (KEY_SECONDS * sample_rate);
        let target = if self.gate > 0 { 1.0 } else { 0.0 };
        let level = self.level + (target - self.level).clamp(-most, most);
        let next = Self {
            hz: self.hz,
            phase: next_phase(self.phase, hz, sample_rate),
            level,
            gate: self.gate.saturating_sub(1),
        };
        (
            tone * level / 2.0,
            (self.gate > 0 || level > 0.0).then_some(next),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_multiple_is_the_sine_of_that_multiple_of_the_phase() {
        for phase in [0.0, 0.013, 0.3, 0.77] {
            for (n, sine) in (1_u8..=40).zip(multiples(phase)) {
                let turns = f32::from(n) * phase;
                let expected = (turns * std::f32::consts::TAU).sin();
                assert!(
                    (sine - expected).abs() < 2e-3,
                    "{n} times {phase}: {sine}, not {expected}"
                );
            }
        }
    }

    #[test]
    fn there_is_no_room_above_the_highest_sound() {
        assert_eq!(room(1_000.0, 48_000.0), 21);
        assert_eq!(room(30_000.0, 48_000.0), 0);
    }
}
