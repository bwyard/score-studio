//! A body that rings: a string, a bar, and what lies between them.
//!
//! A body moves in many modes at once, and each is a sine that fades. Their pitches are those of a stiff string held at
//! both ends: `f(n) = f(1) * n * sqrt((1 + B * n * n) / (1 + B))` (Fletcher, "Normal vibration frequencies of a stiff
//! piano string", Journal of the Acoustical Society of America 36, 1964). With `b = B / (1 + B)` that is
//! `f(1) * n * sqrt(1 - b + b * n * n)`: a string with whole multiples at `b = 0`, and a bar at `b = 1`.
//! Where it is struck says how much each mode takes in: `sin(pi * n * position)`.
//!
//! A real body rings far louder with a held tone that it is tuned to than with noise or a hit. This one takes in less of
//! a sound the louder it already rings next to it, and nothing at twice its level. What rings is left alone.
//!
//! The controls are named after those of Rings by Mutable Instruments (Emilie Gillet). The formulas are other ones.

use crate::glide::{Pace, has_arrived};
use crate::{Frame, clean, heard, mix, playable, within};
use std::array;
use std::f64::consts::PI;

/// Modes that are worked out together.
const TOGETHER: usize = 8;
const MOST_MODES: usize = 64;
/// While something is turned, the modes are worked out anew after this many samples, and go there in straight lines. A
/// straight line cuts the corner of a turn, so a pitch that moves by octaves in a few samples takes some of the ring.
const STRIDE: u8 = 32;
/// Parts of the sample rate between which a mode fades out. Higher ones would come back as false tones.
const HIGHEST: [f64; 2] = [0.42, 0.47];
/// How far odd modes lean to the left and even ones to the right.
const LEAN: f64 = 0.4;
/// How much louder than the sound that is sent through it a body gets by that sound.
const LOUDER: f32 = 2.0;
/// Seconds in which the level of that sound is forgotten.
const MEMORY: f32 = 0.05;
/// Hertz below which nothing enters. A constant offset would push the body to one side.
const LOWEST: f32 = 5.0;

type Lane = [f32; TOGETHER];

/// How the body sounds. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ResonatorSettings {
    /// How much is heard of the body, from 0 to 1. At 1 the sound sent through it is gone.
    pub amount: f32,
    /// Hertz of the lowest mode, from 20 to 12,000. Every mode gets softer above 0.42 of the sample rate, and is silent
    /// from 0.47 of it on.
    pub pitch: f32,
    /// From 0 for a string, whose overtones make one note, to 1 for a bar, whose overtones are far apart.
    pub structure: f32,
    /// How much the overtones take in and how long they stay, from 0, where they are soft and go first, to 1, where they
    /// are as loud as the lowest mode and go with it.
    pub brightness: f32,
    /// Seconds until the lowest mode has fallen by 60 dB, from 0.05 to 30.
    pub length: f32,
    /// Where it is struck, from 0 at its end for a thin sound to 1 in the middle, where every other mode is missing. What
    /// rings already does not change with it.
    pub position: f32,
}

impl Default for ResonatorSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            pitch: 220.0,
            structure: 0.2,
            brightness: 0.5,
            length: 2.0,
            position: 0.3,
        }
    }
}

impl ResonatorSettings {
    fn within_reach(self) -> Self {
        Self {
            amount: within(self.amount, 0.0, 1.0),
            pitch: within(self.pitch, 20.0, 12_000.0),
            structure: within(self.structure, 0.0, 1.0),
            brightness: within(self.brightness, 0.0, 1.0),
            length: within(self.length, 0.05, 30.0),
            position: within(self.position, 0.0, 1.0),
        }
    }
}

/// The settings on their way. Pitch and length are in octaves, so that they glide as evenly as they are heard.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Turned {
    pitch: f32,
    structure: f32,
    brightness: f32,
    length: f32,
    position: f32,
}

impl Turned {
    fn of(settings: ResonatorSettings) -> Self {
        Self {
            pitch: settings.pitch.log2(),
            structure: settings.structure,
            brightness: settings.brightness,
            length: settings.length.log2(),
            position: settings.position,
        }
    }

    fn toward(self, wanted: Self, pace: Pace) -> Self {
        Self {
            pitch: pace.toward(self.pitch, wanted.pitch),
            structure: pace.toward(self.structure, wanted.structure),
            brightness: pace.toward(self.brightness, wanted.brightness),
            length: pace.toward(self.length, wanted.length),
            position: pace.toward(self.position, wanted.position),
        }
    }
}

/// What all modes have in common.
#[derive(Clone, Copy)]
struct Body {
    /// Of the lowest mode, as a part of the sample rate.
    pitch: f64,
    stiff: f64,
    /// Goes down by this power of e in every sample, for the lowest mode.
    fall: f64,
    dull: f64,
    /// Where it is struck, as a part of its length times pi.
    place: f64,
}

impl Body {
    fn of(turned: Turned, sample_rate: f64) -> Self {
        let seconds = f64::from(turned.length).exp2();
        Self {
            pitch: f64::from(turned.pitch).exp2() / sample_rate,
            // Slow at first, because an ear hears small stretches well.
            stiff: f64::from(turned.structure).powi(4),
            fall: 1_000.0_f64.ln() / (seconds * sample_rate),
            dull: 1.0 - f64::from(turned.brightness),
            place: PI * (0.01 + 0.49 * f64::from(turned.position)),
        }
    }

    fn mode(&self, number: u8) -> Mode {
        let n = f64::from(number);
        let ratio = n * (1.0 - self.stiff + self.stiff * n * n).sqrt();
        let pitch = self.pitch * ratio;
        let [fading, gone] = HIGHEST;
        // Overtones lose their energy faster, with the square of their pitch when nothing is bright.
        let duller = ratio.powf(self.dull);
        Mode {
            turn: 2.0 * PI * pitch.min(gone),
            left_over: (-self.fall * duller * duller).exp(),
            taking: (n * self.place).sin() / duller,
            audible: ((gone - pitch) / (gone - fading)).clamp(0.0, 1.0),
            lean: if number % 2 == 1 { LEAN } else { -LEAN },
        }
    }
}

/// One mode as the settings make it.
#[derive(Clone, Copy)]
struct Mode {
    turn: f64,
    left_over: f64,
    /// How much of a hit it takes.
    taking: f64,
    /// How much of it fits below half the sample rate.
    audible: f64,
    lean: f64,
}

impl Mode {
    /// Its part in how loud the body is.
    fn energy(self, audible: f64) -> f64 {
        (self.taking * audible).powi(2) * (1.0 + LEAN * LEAN)
    }
}

/// What some modes do in each sample.
#[derive(Clone, Copy, Debug, Default)]
struct Shape {
    /// Each mode is a point that turns around 0 and comes closer to it. This is one such step: how much is lost of where
    /// it was, which is too close to 0 to be kept as what is left, and how far it goes around.
    lost: Lane,
    around: Lane,
    /// How much of a sound enters. All that rings has never more energy than what came in.
    entering: Lane,
    left: Lane,
    right: Lane,
}

impl Shape {
    /// `sum` of every value here and in `other`.
    fn with(&self, other: &Self, sum: impl Fn(f32, f32) -> f32) -> Self {
        Self {
            lost: each(self.lost, other.lost, &sum),
            around: each(self.around, other.around, &sum),
            entering: each(self.entering, other.entering, &sum),
            left: each(self.left, other.left, &sum),
            right: each(self.right, other.right, &sum),
        }
    }
}

/// Some modes: what they do, and where they are.
#[derive(Clone, Copy, Debug, Default)]
struct Bank {
    shape: Shape,
    /// What each sample adds to the shape while something is turned.
    change: Shape,
    wanted: Shape,
    /// How much of a hit enters.
    taking: Lane,
    across: Lane,
    up: Lane,
}

impl Bank {
    /// Moves by one sample, and adds what is heard to `sides`.
    fn step(&mut self, input: f32, sides: &mut [Lane; 2]) {
        let shape = &self.shape;
        let (x, y) = (self.across, self.up);
        let lost = each(times(x, shape.lost), times(y, shape.around), |a, b| a + b);
        let gained = each(times(x, shape.around), times(y, shape.lost), |a, b| a - b);
        let entering = shape.entering.map(|share| input * share);
        self.across = each(x, lost, |a, b| heard(a - b));
        // What is heard is `up`. A sound enters right there, so that next to the body it never cancels.
        self.up = each(each(y, gained, |a, b| a + b), entering, |a, b| heard(a + b));
        let [left, right] = sides;
        *left = each(*left, times(self.up, shape.left), |a, b| a + b);
        *right = each(*right, times(self.up, shape.right), |a, b| a + b);
    }

    fn energy(&self) -> Lane {
        each(
            times(self.across, self.across),
            times(self.up, self.up),
            |a, b| a + b,
        )
    }
}

/// The same sum for every mode. Short steps like this are what a processor does for all of them at once.
fn each(mut a: Lane, b: Lane, sum: impl Fn(f32, f32) -> f32) -> Lane {
    for (a, b) in a.iter_mut().zip(b) {
        *a = sum(*a, b);
    }
    a
}

fn times(a: Lane, b: Lane) -> Lane {
    each(a, b, |a, b| a * b)
}

/// What a sound goes through before it reaches the body.
#[derive(Clone, Copy, Debug)]
struct Door {
    /// How much is left of an offset, and of the level, after each sample.
    keeps: [f32; 2],
    before: f32,
    centred: f32,
    level: f32,
}

impl Door {
    fn at(sample_rate: f32) -> Self {
        let keeps = |seconds: f32| (-1.0 / (seconds * sample_rate)).exp();
        Self {
            keeps: [
                keeps((std::f32::consts::TAU * LOWEST).recip()),
                keeps(MEMORY),
            ],
            before: 0.0,
            centred: 0.0,
            level: 0.0,
        }
    }

    /// How much of `input` enters a body with this much energy.
    fn step(&mut self, input: f32, rings: f32) -> f32 {
        let [offset, level] = self.keeps;
        self.centred = heard(input - self.before + self.centred * offset);
        self.before = input;
        self.level = heard(self.level * level).max(self.centred.abs());
        if self.level > 0.0 {
            // All enters while the body is no louder than the sound, and nothing at the most.
            let most = LOUDER * LOUDER;
            let share = (most - rings / (self.level * self.level)) / (most - 1.0);
            self.centred * share.clamp(0.0, 1.0)
        } else {
            0.0
        }
    }

    fn empty(&mut self) {
        (self.before, self.centred, self.level) = (0.0, 0.0, 0.0);
    }
}

/// A body, and what still rings in it. Send a sound through it, [`strike`](Self::strike) it, or both.
///
/// ```
/// use score_effects::{Resonator, ResonatorSettings};
///
/// let bell = ResonatorSettings { amount: 1.0, structure: 0.8, ..ResonatorSettings::default() };
/// let mut body = Resonator::new(bell, 32, 48_000.0);
/// body.strike(0.5);
/// let [left, right] = body.step([0.0; 2], bell);
/// # assert!(left != 0.0 && right != 0.0);
/// ```
#[derive(Clone, Debug)]
pub struct Resonator {
    sample_rate: f32,
    pace: Pace,
    /// All within their ranges.
    settings: ResonatorSettings,
    amount: f32,
    wanted: Turned,
    turned: Turned,
    door: Door,
    /// Of all modes, on the side where they are louder.
    energy: f32,
    banks: Box<[Bank]>,
    /// Samples until the modes are worked out anew. 0 when nothing is turned.
    until_next: u8,
}

impl Resonator {
    /// A silent body with this many modes, rounded up to a multiple of 8, and 64 at most. More modes sound richer when
    /// the pitch is low, and take more time to work out.
    ///
    /// The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: ResonatorSettings, modes: usize, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let settings = settings.within_reach();
        let turned = Turned::of(settings);
        let banks = modes.clamp(1, MOST_MODES).div_ceil(TOGETHER);
        let mut body = Self {
            sample_rate,
            pace: Pace::at(sample_rate),
            settings,
            amount: settings.amount,
            wanted: turned,
            turned,
            door: Door::at(sample_rate),
            energy: 0.0,
            banks: vec![Bank::default(); banks].into(),
            until_next: 0,
        };
        body.shape();
        body.arrive();
        body
    }

    /// Hit it, with a `level` from 0 to 1, which is loud. A second hit adds to what still rings.
    pub fn strike(&mut self, level: f32) {
        let level = within(level, 0.0, 1.0);
        for bank in &mut self.banks {
            // Not where it is heard, so that a hit begins at 0.
            bank.across = each(bank.across, bank.taking, |a, taking| a + level * taking);
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead, or
    /// the next sound begins with the old settings. What rings stays, see [`silence`](Self::silence).
    pub fn jump_to(&mut self, settings: ResonatorSettings) {
        self.want(settings);
        self.amount = self.settings.amount;
        self.turned = self.wanted;
        self.until_next = 0;
        self.shape();
        self.arrive();
    }

    /// Stop all that rings at once. The settings stay.
    pub fn silence(&mut self) {
        self.door.empty();
        self.energy = 0.0;
        for bank in &mut self.banks {
            bank.across = Lane::default();
            bank.up = Lane::default();
        }
    }

    /// The next frame. The body is one, so both sides of a sound enter it together, and what is opposite on them cancels.
    ///
    /// Beyond half of full level the body is pressed together softly, so it never gets louder than full level.
    pub fn step(&mut self, input: Frame, settings: ResonatorSettings) -> Frame {
        self.want(settings);
        self.turn();
        let input = clean(input);
        let entering = self
            .door
            .step(f32::midpoint(input[0], input[1]), self.energy);
        let mut sides = [Lane::default(); 2];
        let mut energy = Lane::default();
        for bank in &mut self.banks {
            bank.step(entering, &mut sides);
            energy = each(energy, bank.energy(), |a, b| a + b);
        }
        self.energy = energy.iter().sum::<f32>() * narrow((1.0 + LEAN) * (1.0 + LEAN));
        let body = sides.map(|side| soft(side.iter().sum()));
        mix(input, body, self.amount)
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: ResonatorSettings) {
        if self.settings == settings {
            return;
        }
        let settings = settings.within_reach();
        let octaves = |now: f32, before: f32, known: f32| {
            if has_arrived(before, now) {
                known
            } else {
                now.log2()
            }
        };
        self.wanted = Turned {
            pitch: octaves(settings.pitch, self.settings.pitch, self.wanted.pitch),
            structure: settings.structure,
            brightness: settings.brightness,
            length: octaves(settings.length, self.settings.length, self.wanted.length),
            position: settings.position,
        };
        self.settings = settings;
    }

    /// Bring everything one sample closer to the settings.
    fn turn(&mut self) {
        self.amount = self.pace.toward(self.amount, self.settings.amount);
        if self.until_next == 0 {
            if self.turned == self.wanted {
                return;
            }
            self.set_out();
        }
        self.until_next -= 1;
        if self.until_next == 0 {
            self.arrive();
        } else {
            // Counted back from the end, so that rounding does not add up.
            let left = f32::from(self.until_next);
            for bank in &mut self.banks {
                bank.shape = bank
                    .wanted
                    .with(&bank.change, |wanted, change| wanted - change * left);
            }
        }
    }

    /// Work out where the modes are after a stride, and how they get there.
    fn set_out(&mut self) {
        self.turned = (0..STRIDE).fold(self.turned, |now, _| now.toward(self.wanted, self.pace));
        self.shape();
        self.until_next = STRIDE;
        for bank in &mut self.banks {
            bank.change = bank.wanted.with(&bank.shape, |wanted, now| {
                (wanted - now) / f32::from(STRIDE)
            });
        }
    }

    fn arrive(&mut self) {
        for bank in &mut self.banks {
            bank.shape = bank.wanted;
        }
    }

    /// Work out every mode as the settings are now.
    fn shape(&mut self) {
        let body = Body::of(self.turned, f64::from(self.sample_rate));
        let mut numbers = 1..=u8::MAX;
        let mut energy = 0.0;
        for bank in &mut self.banks {
            let modes: [Mode; TOGETHER] =
                array::from_fn(|_| body.mode(numbers.next().unwrap_or(u8::MAX)));
            energy += modes
                .iter()
                .map(|mode| mode.energy(mode.audible))
                .sum::<f64>();
            // A mode that is not heard takes nothing in, or it would be heard when the pitch comes down.
            bank.taking =
                modes.map(|mode| narrow(if mode.audible > 0.0 { mode.taking } else { 0.0 }));
            bank.wanted = Shape {
                lost: modes.map(|mode| narrow(1.0 - mode.turn.cos() * mode.left_over)),
                around: modes.map(|mode| narrow(mode.turn.sin() * mode.left_over)),
                entering: modes.map(|mode| narrow((1.0 - mode.left_over * mode.left_over).sqrt())),
                left: modes.map(|mode| narrow(mode.audible * (1.0 + mode.lean))),
                right: modes.map(|mode| narrow(mode.audible * (1.0 - mode.lean))),
            };
        }
        // All modes together are as loud whatever the settings, but one that is fading out is not made up for.
        let usual = narrow(energy.max(body.mode(1).energy(1.0)).sqrt().recip());
        for bank in &mut self.banks {
            bank.taking = bank.taking.map(|taking| taking * usual);
            bank.wanted.entering = times(bank.wanted.entering, bank.taking);
        }
    }
}

/// The nearest `f32`, or 0 for what is too small to matter and would only slow a processor down.
#[expect(clippy::cast_possible_truncation, reason = "rounds to the nearest f32")]
fn narrow(value: f64) -> f32 {
    heard(value as f32)
}

/// As it is up to 0.5, then more and more pressed together, and never beyond 1.
fn soft(value: f32) -> f32 {
    let loud = value.abs();
    if loud <= 0.5 {
        value
    } else {
        (1.0 - 0.25 / loud).copysign(value)
    }
}

#[cfg(test)]
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    reason = "small known numbers"
)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_bend};
    use std::f64::consts::TAU;

    const WET: ResonatorSettings = ResonatorSettings {
        amount: 1.0,
        pitch: 220.0,
        structure: 0.0,
        brightness: 1.0,
        length: 2.0,
        position: 0.3,
    };

    const fn seconds(count: f64) -> usize {
        (count * 48_000.0) as usize
    }

    /// Both sides together, after a soft hit.
    fn struck(settings: ResonatorSettings, modes: usize, frames: usize) -> Vec<f64> {
        let mut body = Resonator::new(settings, modes, RATE);
        body.strike(0.1);
        ring(&mut body, settings, frames)
    }

    fn ring(body: &mut Resonator, settings: ResonatorSettings, frames: usize) -> Vec<f64> {
        (0..frames)
            .map(|_| {
                body.step([0.0; 2], settings)
                    .iter()
                    .map(|x| f64::from(*x))
                    .sum::<f64>()
                    / 2.0
            })
            .collect()
    }

    /// How loud a tone is in a part of the sound, and where in its turn it is at the start of the part.
    fn tone(part: &[f64], hz: f64, start: usize) -> (f64, f64) {
        let size = part.len() as f64;
        let (across, up) = part.iter().enumerate().fold((0.0, 0.0), |(a, b), (n, x)| {
            let window = 1.0 - (TAU * n as f64 / size).cos();
            let turn = TAU * hz * (n + start) as f64 / 48_000.0;
            (a + x * window * turn.cos(), b + x * window * turn.sin())
        });
        (2.0 * across.hypot(up) / size, across.atan2(up))
    }

    fn level(heard: &[f64], hz: f64, at: f64) -> f64 {
        tone(&heard[seconds(at)..seconds(at + 0.1)], hz, 0).0
    }

    /// How many cents a tone in the sound is above `hz`, from how far it gets ahead in a tenth of a second.
    fn cents_off(heard: &[f64], hz: f64) -> f64 {
        let turn = |start: usize| tone(&heard[start..start + 19_200], hz, start).1;
        let ahead = (turn(4_800) - turn(0) + TAU / 2.0).rem_euclid(TAU) - TAU / 2.0;
        1_200.0 * (1.0 + ahead / (TAU * 0.1) / hz).log2()
    }

    #[test]
    fn a_string_and_a_bar_are_in_tune_with_their_formulas() {
        for (structure, stiff) in [(0.0, 0.0), (0.5, 0.062_5), (1.0, 1.0_f64)] {
            for pitch in [55.0_f32, 220.0, 1_000.0] {
                let settings = ResonatorSettings {
                    pitch,
                    structure,
                    ..WET
                };
                let heard = struck(settings, 8, 24_000);
                for n in 1..=8 {
                    let n = f64::from(n);
                    let hz = f64::from(pitch) * n * (1.0 - stiff + stiff * n * n).sqrt();
                    if hz < 20_000.0 {
                        let off = cents_off(&heard, hz);
                        assert!(off.abs() < 0.1, "mode {n} of {settings:?}: {off} cents");
                    }
                }
            }
        }
    }

    #[test]
    fn the_lowest_mode_falls_by_60_decibels_in_the_time_given() {
        for length in [0.5_f32, 2.0, 10.0, 30.0] {
            for brightness in [0.0, 1.0] {
                let settings = ResonatorSettings {
                    brightness,
                    length,
                    ..WET
                };
                let heard = struck(settings, 1, seconds(1.0));
                let fallen = 20.0 * (level(&heard, 220.0, 0.0) / level(&heard, 220.0, 0.4)).log10();
                let measured = 60.0 * 0.4 / fallen;
                assert!(
                    (measured / f64::from(length) - 1.0).abs() < 0.02,
                    "{measured} of {length}"
                );
            }
        }
    }

    #[test]
    fn overtones_go_first_unless_the_body_is_bright() {
        // The fourth overtone loses 1, 5 or 25 times as many decibels as the lowest mode.
        for (brightness, times) in [(1.0, 1.0), (0.5, 5.0), (0.0, 25.0)] {
            let heard = struck(
                ResonatorSettings {
                    brightness,
                    length: 5.0,
                    ..WET
                },
                8,
                seconds(0.3),
            );
            let fallen = |hz: f64| (level(&heard, hz, 0.0) / level(&heard, hz, 0.1)).log10();
            let measured = fallen(1_100.0) / fallen(220.0);
            assert!(
                (measured / times - 1.0).abs() < 0.05,
                "{measured}, not {times}"
            );
        }
    }

    #[test]
    fn overtones_are_softer_unless_the_body_is_bright() {
        for (brightness, share) in [(1.0, 1.0), (0.5, 0.5_f64.sqrt()), (0.0, 0.5)] {
            let settings = ResonatorSettings {
                brightness,
                length: 30.0,
                position: 0.0,
                ..WET
            };
            let heard = struck(settings, 8, seconds(0.1));
            // This close to the end, an octave is moved by a hit twice as much.
            let measured = level(&heard, 440.0, 0.0) / level(&heard, 220.0, 0.0) / 2.0;
            assert!(
                (measured / share - 1.0).abs() < 0.05,
                "{measured}, not {share}"
            );
        }
    }

    #[test]
    fn a_hit_in_the_middle_leaves_out_every_other_mode() {
        let heard = struck(
            ResonatorSettings {
                position: 1.0,
                ..WET
            },
            8,
            seconds(0.1),
        );
        let loud = |n: u8| level(&heard, 220.0 * f64::from(n), 0.0);
        assert!((loud(3) / loud(1) - 1.0).abs() < 0.01);
        assert!(loud(2) < 1e-3 * loud(1) && loud(4) < 1e-3 * loud(1));
    }

    #[test]
    fn a_hit_is_as_loud_as_its_level_whatever_the_settings() {
        for structure in [0.0, 0.6, 1.0] {
            for (pitch, position) in [(60.0, 0.0), (220.0, 0.4), (3_000.0, 1.0)] {
                let settings = ResonatorSettings {
                    pitch,
                    structure,
                    length: 30.0,
                    position,
                    ..WET
                };
                let mut body = Resonator::new(settings, 32, RATE);
                body.strike(0.1);
                let heard: f32 = (0..9_600)
                    .flat_map(|_| body.step([0.0; 2], settings))
                    .map(|x| x * x / 9_600.0)
                    .sum();
                // Each mode is a sine, which has half the energy of its level, and there are two sides.
                let measured = heard.sqrt() / 0.1;
                assert!(
                    (0.95..1.03).contains(&measured),
                    "{measured} with {settings:?}"
                );
            }
        }
    }

    /// All modes set out upwards together, whether they are hit or a click is sent through them.
    #[test]
    fn a_body_moves_the_way_it_is_pushed() {
        let settings = ResonatorSettings {
            length: 30.0,
            position: 0.0,
            ..WET
        };
        let modes = || (1..=16).map(f64::from);
        let taking = |n: f64| (PI * n * 0.01).sin();
        let usual = (modes().map(|n| taking(n).powi(2)).sum::<f64>() * 1.16).sqrt();
        let expected = |lean: f64, moves: fn(f64) -> f64| -> f64 {
            modes()
                .map(|n| {
                    let side = if n % 2.0 == 1.0 {
                        1.0 + lean
                    } else {
                        1.0 - lean
                    };
                    side * taking(n) / usual * moves(TAU * 220.0 * n / 48_000.0)
                })
                .sum()
        };
        let mut hit = Resonator::new(settings, 16, RATE);
        hit.strike(0.1);
        let from_hit = hit.step([0.0; 2], settings);
        let from_click = Resonator::new(settings, 16, RATE).step([1.0; 2], settings);
        // A click has little energy, so it moves the body less than a hit.
        let share = (1.0 - 10.0_f64.powf(-6.0 / (30.0 * 48_000.0))).sqrt();
        for ((hit, click), lean) in from_hit.into_iter().zip(from_click).zip([0.4, -0.4]) {
            assert!(
                (f64::from(hit) / (0.1 * expected(lean, f64::sin)) - 1.0).abs() < 1e-3,
                "{hit}"
            );
            assert!(
                (f64::from(click) / (share * expected(lean, |_| 1.0)) - 1.0).abs() < 1e-3,
                "{click}"
            );
        }
    }

    #[test]
    fn a_second_hit_adds_to_the_first() {
        let mut body = Resonator::new(WET, 1, RATE);
        body.strike(0.1);
        body.strike(0.1);
        let twice = ring(&mut body, WET, 4_800);
        assert!(
            (level(&twice, 220.0, 0.0) / level(&struck(WET, 1, 4_800), 220.0, 0.0) - 2.0).abs()
                < 1e-3
        );
    }

    #[test]
    fn modes_too_high_for_the_sample_rate_are_silent() {
        let settings = ResonatorSettings {
            pitch: 11_000.0,
            position: 0.0,
            ..WET
        };
        let heard = struck(settings, 8, 4_800);
        let loud = |hz: f64| level(&heard, hz, 0.0) / level(&heard, 11_000.0, 0.0);
        // The third to fifth mode would come back at these pitches.
        for hz in [15_000.0, 4_000.0, 7_000.0] {
            assert!(loud(hz) < 1e-5, "{hz}: {}", loud(hz));
        }
        // The second is on its way out: a quarter of its level, which is twice that of the lowest here.
        assert!((loud(22_000.0) - 0.467).abs() < 0.01, "{}", loud(22_000.0));
    }

    /// Noise that is the same every time.
    fn noise() -> impl FnMut() -> f32 {
        let mut state = 1_u32;
        move || {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            f32::from((state >> 16) as u16) / 32_768.0 - 1.0
        }
    }

    #[test]
    fn no_more_energy_rings_than_came_in_however_it_is_turned() {
        for sample_rate in [8_000.0, RATE, 192_000.0] {
            energy_only_falls(sample_rate);
        }
    }

    fn energy_only_falls(sample_rate: f32) {
        let mut noise = noise();
        let mut body = Resonator::new(WET, 16, sample_rate);
        let mut came_in = 0.0_f64;
        for n in 0..96_000 {
            let mut knob = || noise().abs();
            let settings = ResonatorSettings {
                pitch: 20.0 + 12_000.0 * knob(),
                structure: knob(),
                brightness: knob(),
                length: 30.0 * knob(),
                position: knob(),
                ..WET
            };
            let input = if n < 24_000 { noise() } else { 0.0 };
            came_in += f64::from(input).powi(2);
            let frame = body.step([input; 2], settings);
            assert!(frame.iter().all(|x| x.abs() <= 1.0), "{frame:?} after {n}");
            let rings: f64 = body
                .banks
                .iter()
                .flat_map(Bank::energy)
                .map(f64::from)
                .sum();
            assert!(rings <= came_in * 1.001, "{rings} of {came_in} after {n}");
        }
    }

    #[test]
    fn noise_comes_out_about_as_loud_as_it_went_in() {
        for length in [0.2, 2.0] {
            let settings = ResonatorSettings { length, ..WET };
            let mut noise = noise();
            let mut body = Resonator::new(settings, 32, RATE);
            let (mut came_in, mut went_out) = (0.0, 0.0);
            for _ in 0..480_000 {
                let input = 0.2 * noise();
                came_in += 2.0 * input * input;
                went_out += body
                    .step([input; 2], settings)
                    .map(|x| x * x)
                    .iter()
                    .sum::<f32>();
            }
            let louder = (went_out / came_in).sqrt();
            assert!((0.5..1.0).contains(&louder), "{louder} at {length} s");
        }
    }

    /// The level on the louder side while a tone is held, and after it is turned, in decibels above the tone.
    fn held(hz: f64, volume: f64, from: ResonatorSettings, to: ResonatorSettings) -> [f64; 2] {
        let mut body = Resonator::new(from, 32, RATE);
        let mut n = 0.0;
        let mut last = (from, None);
        [from, to].map(|settings| {
            if let (known, Some(loud)) = last
                && known == settings
            {
                return loud;
            }
            let mut part = |frames: usize| -> f64 {
                let energy = (0..frames).fold([0.0; 2], |sum: [f64; 2], _| {
                    n += 1.0;
                    let x = volume * (TAU * hz * n / 48_000.0).sin();
                    let [left, right] = body.step([x as f32; 2], settings).map(f64::from);
                    [sum[0] + left * left, sum[1] + right * right]
                });
                let loud = (energy[0].max(energy[1]) / frames as f64).sqrt();
                20.0 * (loud / (volume * 0.5_f64.sqrt())).log10()
            };
            part(seconds(0.6));
            let loud = part(seconds(0.1));
            last = (settings, Some(loud));
            loud
        })
    }

    #[test]
    fn a_held_tone_comes_out_at_most_twice_as_loud() {
        for (amount, position) in [(0.5, 0.3), (1.0, 0.0), (1.0, 0.3), (1.0, 1.0)] {
            for (brightness, length) in [(0.0, 30.0), (0.5, 2.0), (1.0, 30.0), (1.0, 0.1)] {
                for (hz, volume) in [
                    (220.0, 0.01),
                    (220.0, 0.2),
                    (440.0, 0.05),
                    (660.0, 0.05),
                    (212.0, 0.05),
                ] {
                    let settings = ResonatorSettings {
                        amount,
                        brightness,
                        length,
                        position,
                        ..WET
                    };
                    let [louder, _] = held(hz, volume, settings, settings);
                    assert!(louder < 6.3, "{louder} dB for {hz} Hz with {settings:?}");
                }
            }
        }
        let [in_tune, _] = held(220.0, 0.05, WET, WET);
        assert!(in_tune > 5.0, "{in_tune} dB is no resonance");
    }

    /// Next to a tone, a body that is half a turn behind it would take it away.
    #[test]
    fn a_tone_and_the_body_do_not_cancel() {
        for pitch in [190.0, 207.65, 215.0, 225.0, 233.0, 250.0] {
            let settings = ResonatorSettings {
                pitch,
                ..ResonatorSettings::default()
            };
            let mut body = Resonator::new(settings, 32, RATE);
            let mut energy = [0.0_f64; 2];
            for n in 0..48_000 {
                let x = 0.05 * (TAU * 220.0 * f64::from(n) / 48_000.0).sin();
                let frame = body.step([x as f32; 2], settings).map(f64::from);
                if n >= 43_200 {
                    energy = [
                        energy[0] + frame[0] * frame[0],
                        energy[1] + frame[1] * frame[1],
                    ];
                }
            }
            // The tone alone is 6 dB softer here.
            for side in energy {
                let level = 10.0 * (side / 4_800.0 / 0.001_25).log10();
                assert!(level > -7.0, "{level} dB at {pitch}");
            }
        }
    }

    #[test]
    fn the_level_of_a_sound_is_forgotten_in_a_twentieth_of_a_second() {
        let mut door = Door::at(RATE);
        door.step(1.0, 0.0);
        for _ in 0..2_400 {
            door.step(0.0, 0.0);
        }
        assert!((door.level - 0.368).abs() < 0.001, "{}", door.level);
    }

    #[test]
    fn turning_a_setting_does_not_make_a_held_tone_much_louder() {
        let usual = ResonatorSettings {
            amount: 1.0,
            ..ResonatorSettings::default()
        };
        let at_its_end = ResonatorSettings {
            brightness: 1.0,
            position: 0.0,
            ..usual
        };
        for (from, to) in [
            (
                ResonatorSettings {
                    pitch: 207.65,
                    ..usual
                },
                usual,
            ),
            (
                ResonatorSettings {
                    amount: 0.5,
                    pitch: 207.65,
                    ..usual
                },
                ResonatorSettings {
                    amount: 0.5,
                    ..usual
                },
            ),
            (
                ResonatorSettings {
                    amount: 0.0,
                    ..usual
                },
                usual,
            ),
            (
                ResonatorSettings {
                    length: 0.05,
                    ..usual
                },
                ResonatorSettings {
                    length: 30.0,
                    ..usual
                },
            ),
            (
                at_its_end,
                ResonatorSettings {
                    brightness: 0.0,
                    ..at_its_end
                },
            ),
            (
                at_its_end,
                ResonatorSettings {
                    position: 1.0,
                    ..at_its_end
                },
            ),
            (
                ResonatorSettings {
                    structure: 1.0,
                    ..usual
                },
                ResonatorSettings {
                    structure: 0.0,
                    ..usual
                },
            ),
        ] {
            let [before, after] = held(220.0, 0.05, from, to);
            assert!(
                after - before < 9.0,
                "{before} to {after} dB from {from:?} to {to:?}"
            );
        }
    }

    #[test]
    fn turning_a_setting_leaves_what_rings_as_loud() {
        let from = ResonatorSettings {
            length: 30.0,
            position: 0.0,
            ..WET
        };
        for to in [
            ResonatorSettings {
                brightness: 0.0,
                ..from
            },
            ResonatorSettings {
                position: 1.0,
                ..from
            },
            ResonatorSettings {
                brightness: 0.0,
                position: 1.0,
                ..from
            },
            ResonatorSettings {
                pitch: 2_000.0,
                ..from
            },
        ] {
            let mut body = Resonator::new(from, 32, RATE);
            for n in 0..96_000 {
                body.step(
                    [0.02 * (TAU * 220.0 * f64::from(n) / 48_000.0).sin() as f32; 2],
                    from,
                );
            }
            let mut loud = |settings: ResonatorSettings| {
                ring(&mut body, settings, 4_800)
                    .iter()
                    .map(|x| x * x)
                    .sum::<f64>()
                    .sqrt()
            };
            let before = loud(from);
            loud(to);
            loud(to);
            let louder = loud(to) / before;
            assert!((0.85..1.0).contains(&louder), "{louder} times with {to:?}");
        }
    }

    #[test]
    fn a_louder_sound_enters_a_body_that_rings_and_a_softer_one_does_not() {
        let entered = |volume: f32| {
            let mut door = Door::at(RATE);
            // The first moment of a tone, next to a body that rings at 0.1.
            (0..100_u8)
                .map(|n| door.step(volume * (f32::from(n) * 0.1).sin(), 0.01))
                .fold(0.0, |most: f32, x| most.max(x.abs()))
                / volume
        };
        assert!(
            entered(0.049) == 0.0 && entered(0.2) > 0.99,
            "{} {}",
            entered(0.049),
            entered(0.2)
        );
        let halfway = entered(0.1 / 2.5_f32.sqrt());
        assert!((halfway - 0.5).abs() < 0.02, "{halfway}");
    }

    #[test]
    fn a_constant_offset_does_not_move_the_body() {
        for length in [0.05, 2.0] {
            let settings = ResonatorSettings {
                pitch: 20.0,
                length,
                position: 1.0,
                ..WET
            };
            let mut body = Resonator::new(settings, 32, RATE);
            let after = (0..480_000)
                .map(|_| body.step([0.3; 2], settings))
                .last()
                .expect("a frame");
            assert!(after.iter().all(|x| x.abs() < 1e-6), "{after:?}");
        }
        // Low notes still enter.
        let mut door = Door::at(RATE);
        let low = (0..4_800_u16).map(|n| door.step((f32::from(n) * 0.005_235_988).sin(), 0.0));
        assert!(low.fold(0.0, f32::max) > 0.9);
    }

    #[test]
    fn a_body_is_in_time_and_in_tune_at_a_very_high_sample_rate() {
        let settings = ResonatorSettings {
            pitch: 20.0,
            length: 30.0,
            brightness: 0.0,
            ..WET
        };
        let mut body = Resonator::new(settings, 1, 768_000.0);
        body.strike(0.1);
        // Overtones go first, so what is left is the lowest mode.
        let mut energy = |frames: usize| {
            ring(&mut body, settings, frames)
                .iter()
                .map(|x| x * x)
                .sum::<f64>()
        };
        energy(768_000 * 6);
        let before = energy(768_000);
        energy(768_000 * 5);
        let fallen = 10.0 * (before / energy(768_000)).log10();
        assert!(
            (fallen / 12.0 - 1.0).abs() < 0.01,
            "{fallen} dB in 6 s, not 12"
        );
    }

    #[test]
    fn a_hit_that_is_too_high_to_be_heard_leaves_nothing_behind() {
        let high = ResonatorSettings {
            pitch: 12_000.0,
            length: 30.0,
            ..WET
        };
        let low = ResonatorSettings {
            pitch: 220.0,
            ..high
        };
        let mut body = Resonator::new(high, 16, 16_000.0);
        body.strike(1.0);
        ring(&mut body, high, 100);
        assert!(ring(&mut body, low, 16_000).iter().all(|x| *x == 0.0));
    }

    #[test]
    fn silence_stops_all_that_rings_and_nothing_else() {
        let mut body = Resonator::new(WET, 16, RATE);
        body.strike(1.0);
        for n in 0..4_801_u16 {
            body.step([f32::from(n % 100) / 100.0; 2], WET);
        }
        body.silence();
        assert_eq!(body.step([0.0; 2], WET), [0.0; 2]);
        let heard = |body: &mut Resonator| -> Vec<Frame> {
            body.strike(0.1);
            (0..4_800_u16)
                .map(|n| body.step([f32::from(n % 90) / 900.0; 2], WET))
                .collect()
        };
        assert!(heard(&mut body) == heard(&mut Resonator::new(WET, 16, RATE)));
    }

    #[test]
    fn no_number_is_so_small_that_it_slows_a_processor_down() {
        for length in [0.05, 0.06, 0.1, 0.2] {
            for structure in [0.0, 0.5, 1.0] {
                let settings = ResonatorSettings {
                    structure,
                    brightness: 0.0,
                    length,
                    ..WET
                };
                let body = Resonator::new(settings, 64, RATE);
                for bank in &body.banks {
                    let Shape {
                        lost,
                        around,
                        entering,
                        left,
                        right,
                    } = bank.shape;
                    for x in [lost, around, entering, left, right, bank.taking]
                        .iter()
                        .flatten()
                    {
                        assert!(*x == 0.0 || x.is_normal(), "{x:e} with {settings:?}");
                    }
                }
            }
        }
    }

    #[test]
    fn only_loud_sounds_are_pressed_together() {
        for (value, expected) in [(0.3, 0.3), (-0.5, -0.5), (1.0, 0.75), (-2.5, -0.9)] {
            assert!((soft(value) - expected).abs() < 1e-6);
        }
    }

    #[test]
    fn odd_modes_lean_to_the_left_and_even_ones_to_the_right() {
        let mut body = Resonator::new(WET, 8, RATE);
        body.strike(0.1);
        let heard: Vec<Frame> = (0..4_800).map(|_| body.step([0.0; 2], WET)).collect();
        let side = |side: usize, hz: f64| {
            let one: Vec<f64> = heard.iter().map(|frame| f64::from(frame[side])).collect();
            level(&one, hz, 0.0)
        };
        for (hz, times) in [(220.0, 1.4 / 0.6), (440.0, 0.6 / 1.4)] {
            assert!(
                (side(0, hz) / side(1, hz) / times - 1.0).abs() < 0.01,
                "{hz}"
            );
        }
    }

    #[test]
    fn amount_goes_from_the_sound_to_the_body() {
        for (amount, share) in [(0.0, 1.0), (0.25, 0.75), (1.0, 0.0)] {
            let settings = ResonatorSettings { amount, ..WET };
            let mut body = Resonator::new(settings, 8, RATE);
            // Opposite sides cancel, so nothing enters the body.
            assert_eq!(
                body.step([0.4, -0.4], settings),
                [0.4 * share, -0.4 * share]
            );
        }
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned() {
        let still = ResonatorSettings {
            amount: 0.3,
            pitch: 150.0,
            structure: 0.3,
            brightness: 0.4,
            length: 1.0,
            position: 0.3,
        };
        for turned in [
            ResonatorSettings {
                amount: 0.9,
                ..still
            },
            ResonatorSettings {
                pitch: 190.0,
                ..still
            },
            ResonatorSettings {
                structure: 0.8,
                ..still
            },
            ResonatorSettings {
                brightness: 0.9,
                ..still
            },
            ResonatorSettings {
                length: 4.0,
                ..still
            },
            ResonatorSettings {
                position: 0.9,
                ..still
            },
        ] {
            let mut body = Resonator::new(still, 32, RATE);
            let bend = sharpest_bend(|input, is_turned| {
                body.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 3.0, "{turned:?}: {bend}");
        }
    }

    /// The modes are worked out anew 1,500 times a second. Edges in between would be heard as a tone of their own.
    #[test]
    fn a_ringing_body_slides_without_rough_edges() {
        let still = ResonatorSettings {
            brightness: 0.0,
            length: 4.0,
            ..WET
        };
        let turned = ResonatorSettings {
            pitch: 440.0,
            ..still
        };
        let mut body = Resonator::new(still, 8, RATE);
        body.strike(0.5);
        // By now only the lowest mode is left.
        ring(&mut body, still, seconds(1.5));
        let mut bend = |settings: ResonatorSettings, frames: usize| {
            ring(&mut body, settings, frames)
                .windows(3)
                .map(|x| (x[2] - 2.0 * x[1] + x[0]).abs())
                .fold(0.0, f64::max)
        };
        let before = bend(still, 4_800);
        // The first 20 strides, in which the pitch gets half an octave higher.
        let during = bend(turned, 640);
        bend(turned, 13_760);
        let after = bend(turned, 4_800);
        // An octave higher bends four times as much, and 0.4 s later it is 6 dB softer.
        let louder = after / before / 4.0 * 10.0_f64.powf(0.3);
        assert!((louder - 1.0).abs() < 0.03, "{louder}");
        assert!(
            during > before && during < 2.0 * before,
            "{during} against {before}"
        );
    }

    /// A pitch that moves without a pause, as from a wheel or an envelope.
    #[test]
    fn settings_changed_on_every_sample_do_not_click() {
        for sample_rate in [8_000.0_f32, RATE, 192_000.0] {
            let at = |n: u16| ResonatorSettings {
                amount: 0.3,
                // The tone keeps its share of the sample rate, and so does the body.
                pitch: (150.0 + 0.4 * f32::from(n % 101)) * sample_rate / RATE,
                structure: 0.3 + 0.001 * f32::from(n % 97),
                brightness: 0.4 + 0.001 * f32::from(n % 89),
                length: 1.0 + 0.01 * f32::from(n % 83),
                position: 0.3 + 0.001 * f32::from(n % 79),
            };
            let mut body = Resonator::new(at(0), 32, sample_rate);
            let mut n = 0_u16;
            let bend = sharpest_bend(|input, is_turned| {
                n = n.wrapping_add(u16::from(is_turned));
                body.step(input, at(n))
            });
            assert!(bend < 3.0, "{bend} at {sample_rate}");
        }
    }

    /// The same in one sample for a body that is turned as for one that began that way.
    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let turned = ResonatorSettings {
            amount: 0.7,
            pitch: 97.0,
            structure: 0.9,
            brightness: 0.2,
            length: 29.0,
            position: 0.8,
        };
        for steps_before in [0, 7] {
            let mut body = Resonator::new(WET, 16, RATE);
            // In the middle of a glide to somewhere else, too.
            for _ in 0..steps_before {
                body.step(
                    [0.0; 2],
                    ResonatorSettings {
                        pitch: 900.0,
                        ..WET
                    },
                );
            }
            body.jump_to(turned);
            body.strike(0.1);
            assert!(ring(&mut body, turned, 4_800) == struck(turned, 16, 4_800));
        }
    }

    #[test]
    fn a_setting_that_is_no_number_is_not_a_change() {
        let odd = ResonatorSettings {
            pitch: f32::NAN,
            length: f32::INFINITY,
            ..WET
        };
        let mut body = Resonator::new(odd, 8, RATE);
        body.step([0.0; 2], odd);
        assert_eq!(body.until_next, 0);
        assert_eq!(
            body.settings,
            ResonatorSettings {
                pitch: 20.0,
                length: 30.0,
                ..WET
            }
        );
    }

    #[test]
    fn only_what_shapes_the_modes_has_them_worked_out_anew() {
        let mut body = Resonator::new(WET, 8, RATE);
        body.step([0.0; 2], ResonatorSettings { amount: 0.5, ..WET });
        assert_eq!(body.until_next, 0);
        body.step(
            [0.0; 2],
            ResonatorSettings {
                position: 0.5,
                ..WET
            },
        );
        assert_eq!(body.until_next, STRIDE - 1);
    }

    #[test]
    fn a_pitch_above_the_sample_rate_is_silent_and_comes_back() {
        let high = ResonatorSettings {
            pitch: 12_000.0,
            ..WET
        };
        let low = ResonatorSettings {
            pitch: 440.0,
            ..WET
        };
        let mut body = Resonator::new(high, 16, 8_000.0);
        body.strike(1.0);
        assert!(ring(&mut body, high, 4_000).iter().all(|x| *x == 0.0));
        ring(&mut body, low, 4_000);
        body.strike(0.5);
        let loud = ring(&mut body, low, 4_000)
            .iter()
            .fold(0.0, |most: f64, x| most.max(x.abs()));
        assert!(loud > 0.1, "{loud}");
    }

    #[test]
    fn the_lowest_mode_fades_out_as_it_gets_too_high() {
        let loud = |pitch: f32| {
            let settings = ResonatorSettings {
                pitch,
                length: 30.0,
                ..WET
            };
            let mut body = Resonator::new(settings, 8, 20_000.0);
            body.strike(0.1);
            ring(&mut body, settings, 2_000)
                .iter()
                .map(|x| x * x)
                .sum::<f64>()
                .sqrt()
        };
        // 0.42 of the sample rate is heard in full, and 0.445 at half its level.
        let half = loud(8_900.0) / loud(8_400.0);
        assert!((half - 0.5).abs() < 0.01, "{half}");
    }

    #[test]
    fn no_sound_or_hit_is_too_loud_to_recover_from() {
        let settings = ResonatorSettings {
            length: 0.05,
            ..WET
        };
        let mut body = Resonator::new(settings, 8, RATE);
        for _ in 0..20_000 {
            body.strike(f32::MAX);
            let frame = body.step([f32::MAX; 2], settings);
            assert!(frame.iter().all(|x| x.abs() <= 1.0), "{frame:?}");
        }
        // The offset takes the longest to forget.
        assert_eq!(ring(&mut body, settings, 144_000).last(), Some(&0.0));
        body.strike(0.1);
        assert!(ring(&mut body, settings, 4_800) == struck(settings, 8, 4_800));
    }

    /// A body that was turned to its settings is the same as one that began with them.
    #[test]
    fn a_turned_setting_arrives() {
        let turned = ResonatorSettings {
            amount: 0.7,
            pitch: 97.0,
            structure: 0.9,
            brightness: 0.2,
            length: 29.0,
            position: 0.8,
        };
        let mut body = Resonator::new(WET, 16, RATE);
        for _ in 0..48_000 {
            body.step([0.0; 2], turned);
        }
        assert_eq!(body.until_next, 0);
        body.strike(0.1);
        let heard = ring(&mut body, turned, 4_800);
        assert!(heard == struck(turned, 16, 4_800));
    }

    #[test]
    fn values_that_are_no_numbers_do_no_harm() {
        for wild in [f32::NAN, f32::INFINITY, -1.0, 1e30] {
            let settings = ResonatorSettings {
                amount: wild,
                pitch: wild,
                structure: wild,
                brightness: wild,
                length: wild,
                position: wild,
            };
            for sample_rate in [wild, RATE] {
                let mut body = Resonator::new(settings, 1_000, sample_rate);
                assert_eq!(body.banks.len(), 8);
                for input in [f32::NAN, f32::INFINITY, 1.0].repeat(3_000) {
                    body.strike(wild);
                    let frame = body.step([input; 2], settings);
                    assert!(frame.iter().all(|x| x.abs() <= 1.0), "{wild}: {frame:?}");
                }
            }
        }
    }

    #[test]
    fn it_has_as_many_modes_as_asked_for_in_steps_of_eight() {
        for (modes, banks) in [(0, 1), (8, 1), (9, 2), (64, 8), (65, 8)] {
            assert_eq!(Resonator::new(WET, modes, RATE).banks.len(), banks);
        }
    }

    #[test]
    fn in_the_end_it_is_silent() {
        let settings = ResonatorSettings { length: 0.2, ..WET };
        let heard = struck(settings, 32, seconds(1.5));
        assert!(heard[seconds(1.3)..].iter().all(|x| *x == 0.0));
        assert!(heard[seconds(0.1)..seconds(0.2)].iter().any(|x| *x != 0.0));
    }
}
