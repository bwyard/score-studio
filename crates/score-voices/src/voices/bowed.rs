//! A string under a bow: violin, viola, cello and double bass.
//!
//! The bow holds the string and takes it along. A corner runs along the string, and each time it passes the bow, the
//! string slips back. That is the motion Helmholtz found, and the string is in it from the first moment, as after a
//! perfect start of the bow. Bridge and nut throw the wave back, and between them the bow sits `position` of the way.
//!
//! How hard the string can be pulled follows the friction of rosin, which falls as the string slips faster: μ = μd +
//! (μs - μd) v0 / (v0 + v). With this curve the speed of the string has a solution on paper, so each step takes the
//! same time. Where the string could both stick and slip, it sticks. That leaves out how a hard pressed note goes flat.
//!
//! - M. E. `McIntyre`, R. T. Schumacher and J. Woodhouse, "On the oscillations of musical instruments" (1983)
//! - J. O. Smith, "Physical Audio Signal Processing" (2010), for the bow between two loops
//! - S. Serafin, J. O. Smith and J. Woodhouse, "An investigation of the impact of torsion waves and friction
//!   characteristics on the playability of virtual bowed strings" (1999), for the numbers of the friction
//! - J. C. Schelleng, "The bowed string and the player" (1973), for how much pressure the string takes at each place

use super::Note;
use super::waveguide::{BRIGHTER, Loss, Ring, TOGETHER, Wave};
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::AdsrParams;
use std::f32::consts::PI;

/// Friction of rosin while it sticks and when it slips fast.
const STICKS: f32 = 0.8;
const SLIDES: f32 = 0.3;
/// Speed at which it is halfway between them, next to that of the bow.
const HALFWAY: f32 = 0.2;
/// Where the bow is with `position` at 0 and 1, as a share of the string from the bridge.
const NEAREST: f32 = 0.06;
const FURTHEST: f32 = 0.2;
/// The least and the most pull that keep the corner going. The least grows towards the bridge.
const LIGHTEST: f32 = 0.016;
const HEAVIEST: f32 = 0.55;
/// What is left of a wave after each end.
const BRIDGE: f32 = 0.99;
const NUT: f32 = 0.998;
/// Share of its level that a wave of 4 kHz loses at the bridge.
const ROUNDED: f32 = 0.05;
/// How uneven the pull of the bow is, and how many times more at the start.
const ROUGH: f32 = 0.06;
const SCRATCH: f32 = 6.0;
const SCRATCH_SECONDS: f32 = 0.03;
/// So that it is about as loud as the other instruments.
const LEVEL: f32 = 1.5;

/// A place where the body rings: its pitch in Hz, how narrow it is, and how much louder it makes it.
const BODY: [(f32, f32, f32); 3] = [(280.0, 4.0, 0.4), (510.0, 4.0, 0.5), (2_500.0, 1.0, 0.7)];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BowedSettings {
    pub level: AdsrParams,
    pressure: f32,
    position: f32,
    brightness: f32,
    touch: f32,
    /// Size of the body: its pitches next to those of a violin.
    body: f32,
}

impl BowedSettings {
    pub fn read(params: Params) -> Self {
        let share = |name: &str, usual: f32| params.number(name, 0.0..=1.0).unwrap_or(usual);
        let sounds = [
            ("violin", 1.0),
            ("viola", 0.75),
            ("cello", 0.38),
            ("bass", 0.22),
        ];
        Self {
            level: params.group("envelope").envelope(AdsrParams {
                attack: 0.06,
                decay: 0.15,
                sustain: 0.9,
                release: 0.2,
            }),
            pressure: share("pressure", 0.5),
            position: share("position", 0.4),
            brightness: share("brightness", 0.5),
            touch: share("touch", 0.5),
            body: params.one_of("sound", &sounds).unwrap_or(1.0),
        }
    }
}

/// One place where the body rings.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Resonance {
    first: f32,
    second: f32,
    third: f32,
    narrow: f32,
    level: f32,
    low: f32,
    band: f32,
}

impl Resonance {
    /// A band-pass filter as A. Simper wrote it down in "Linear trapezoidal integrated state variable filter" (2013).
    fn new((hz, narrow, level): (f32, f32, f32), sample_rate: f32) -> Self {
        // One that is too high for this sample rate rings at the highest pitch there is, where nothing is left of it.
        let turn = (PI * hz / sample_rate).min(1.5).tan();
        let width = 1.0 / narrow;
        let first = 1.0 / (1.0 + turn * (turn + width));
        Self {
            first,
            second: turn * first,
            third: turn * turn * first,
            narrow: width,
            level,
            low: 0.0,
            band: 0.0,
        }
    }

    /// What it adds to a sample.
    #[inline]
    fn step(&mut self, sample: f32) -> f32 {
        let change = sample - self.low;
        let band = self.first * self.band + self.second * change;
        let low = self.low + self.second * self.band + self.third * change;
        self.band = 2.0 * band - self.band;
        self.low = 2.0 * low - self.low;
        self.level * self.narrow * band
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bowed {
    settings: BowedSettings,
    /// Share of the string between the bridge and the bow.
    place: f32,
    pull: f32,
    body: [Resonance; 3],
    /// The long loop runs from the bow to the nut and back, the short one to the bridge.
    pub wave: Wave,
}

/// The share of the string that the bow leaves to the bridge.
fn place(position: f32) -> f32 {
    NEAREST * (FURTHEST / NEAREST).powf(position)
}

/// How hard the bow pulls, for a string that swings as wide as 1 whatever the place.
fn pull(pressure: f32, place: f32) -> f32 {
    let least = LIGHTEST / place;
    least * (HEAVIEST / least).powf(pressure)
}

/// What the bow adds to the speed of the string. `apart` is how much faster the bow would be than the string without it.
#[inline]
fn pushed(apart: f32, pull: f32, halfway: f32) -> f32 {
    let speed = apart.abs();
    if speed <= pull * STICKS {
        return apart;
    }
    let half = f32::midpoint(halfway - speed, pull * SLIDES);
    let slips = (half * half + halfway * (speed - pull * STICKS)).sqrt() - half;
    (speed - slips).copysign(apart)
}

impl Bowed {
    pub fn start(settings: BowedSettings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(220.0);
        let mut wave = Wave::start(note, hz, settings.touch, settings.level);
        let (steps, place) = (wave.steps, place(settings.position));
        // The corner starts near the nut, a third of a wave before it gets to the bow.
        let corner = |ago: f32| 0.5 - ((0.3 * steps - ago) / steps).rem_euclid(1.0);
        wave.long = Ring::filled(corner);
        wave.short = Ring::filled(|ago| -corner(ago - steps * place));
        Self {
            settings,
            place,
            pull: pull(settings.pressure, place),
            body: [Resonance::default(); 3],
            wave,
        }
    }

    /// The next samples of the string and the body, before the note fades in or out.
    fn swing(&mut self, sample_rate: f32, motion: Motion) -> [f32; TOGETHER] {
        let settings = self.settings;
        let rate = self.wave.rate(sample_rate, motion);
        let pressure = (settings.pressure * motion.drive).clamp(0.0, 1.0);
        let position = (settings.position + motion.position).clamp(0.0, 1.0);
        let to_place = place(position);
        let to_pull = pull(pressure, to_place);
        if self.wave.is_new() {
            (self.place, self.pull) = (to_place, to_pull);
            self.body = BODY.map(|(hz, narrow, level)| {
                Resonance::new((hz * settings.body, narrow, level), sample_rate)
            });
        }
        // A heavy bow makes the corner sharper, and so does one near the bridge.
        let open = BRIGHTER * settings.brightness + 1.5 * (pressure - position - 0.1);
        self.wave.open(open, rate, motion);
        let scratch = (-self.wave.seconds(sample_rate) / SCRATCH_SECONDS).exp();
        let rough = ROUGH * (1.0 + SCRATCH * scratch);
        let rounding = Loss::rounding(ROUNDED, 4_000.0, rate);
        let steps = self.wave.steps;
        let Self { place, pull, .. } = self;
        let Wave {
            long: to_nut,
            short: to_bridge,
            loss,
            tone,
            hiss,
            reader,
            ..
        } = &mut self.wave;
        let mut sound = reader.read(rate / sample_rate, || {
            *place += 0.01 * (to_place - *place);
            *pull += 0.01 * (to_pull - *pull);
            let near = steps * *place;
            let arrives = to_bridge.around(near);
            let from_bridge = -BRIDGE * loss.step(arrives, rounding);
            // One step passes in the bridge.
            let from_nut = -NUT * to_nut.around(steps - 1.0 - near);
            let apart = *place - from_bridge - from_nut;
            let pull = *pull * (1.0 + rough * hiss.step());
            let push = pushed(apart, pull, HALFWAY * *place);
            to_nut.push(from_bridge + push);
            to_bridge.push(from_nut + push);
            tone.step(arrives)
        });
        for sample in &mut sound {
            let rings: f32 = self.body.iter_mut().map(|ring| ring.step(*sample)).sum();
            *sample = LEVEL * (*sample + rings);
        }
        sound
    }

    /// The next sample, or nothing when the note is over.
    #[inline]
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<f32> {
        if self.wave.is_empty() {
            if self.wave.is_over() {
                return None;
            }
            let sound = self.swing(sample_rate, motion);
            self.wave.fill(sound, sample_rate);
        }
        Some(self.wave.next())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    fn assert_near(one: f32, other: f32, within: f32) {
        assert!((one - other).abs() <= within, "{one}, not {other}");
    }

    #[test]
    fn the_bow_goes_from_one_end_of_its_place_and_its_pull_to_the_other() {
        assert_near(place(0.0), NEAREST, 1e-6);
        assert_near(place(0.5), (NEAREST * FURTHEST).sqrt(), 1e-6);
        assert_near(place(1.0), FURTHEST, 1e-6);
        for place in [NEAREST, FURTHEST] {
            assert_near(pull(0.0, place), LIGHTEST / place, 1e-6);
            assert_near(pull(1.0, place), HEAVIEST, 1e-6);
        }
    }

    #[test]
    fn the_string_sticks_until_the_bow_pulls_too_little_and_then_slips_by_the_curve() {
        let (pull, halfway) = (0.3, 0.05);
        for apart in [-0.2, 0.0, 0.1, 0.239] {
            assert_near(pushed(apart, pull, halfway), apart, 0.0);
        }
        for apart in [0.2401, 0.5, 1.0, 3.0] {
            let push = pushed(apart, pull, halfway);
            let slips = apart - push;
            let friction = SLIDES + (STICKS - SLIDES) * halfway / (halfway + slips);
            assert!(slips > 0.0, "{slips}");
            assert_near(push, pull * friction, 1e-5);
            assert_near(pushed(-apart, pull, halfway), -push, 0.0);
        }
    }

    #[test]
    fn the_body_rings_at_its_pitch_and_not_far_from_it() {
        let rate = 48_000.0;
        let through = |hz: f32| {
            let mut ring = Resonance::new((500.0, 4.0, 0.7), rate);
            (0..24_000_u16)
                .map(|n| ring.step((TAU * hz * f32::from(n) / rate).sin()))
                .skip(12_000)
                .fold(0.0_f32, |most, x| most.max(x.abs()))
        };
        assert_near(through(500.0), 0.7, 0.01);
        // Half of the power at both sides of a band that is a quarter of its pitch wide.
        for side in [441.4, 566.4] {
            assert_near(through(side), 0.7 * std::f32::consts::FRAC_1_SQRT_2, 0.01);
        }
        assert!(through(50.0) < 0.03 && through(5_000.0) < 0.03);
    }

    #[test]
    fn a_body_that_is_too_high_for_the_sample_rate_does_no_harm() {
        let mut ring = Resonance::new((2_500.0, 1.0, 0.7), 1_000.0);
        assert!((0..500).all(|_| ring.step(1.0).abs() < 1.0));
    }
}
