//! A body that rings: a string, a bar, and what lies between them.
//!
//! A body moves in many modes at once, and each is a sine that fades. Their pitches are those of a stiff string held at
//! both ends: `f(n) = f(1) * n * sqrt((1 + B * n * n) / (1 + B))` (Fletcher, "Normal vibration frequencies of a stiff
//! piano string", Journal of the Acoustical Society of America 36, 1964). With `b = B / (1 + B)` that is
//! `f(1) * n * sqrt(1 - b + b * n * n)`: a string with whole multiples at `b = 0`, and a bar at `b = 1`.
//! Where it is struck says how much each mode takes in: `sin(pi * n * position)`.
//!
//! A real body rings far louder with a held tone that it is tuned to than with noise or a hit, here by more than 40 dB.
//! So the two are kept apart. A [`strike`](Resonator::strike) rings at its full level. A sound that is sent through is
//! turned down, mode by mode, until no steady sound gets more than about twice as loud, or 6.5 dB. That is its loudness
//! over time: the peaks of a square wave can get 16 dB higher. How far it is turned down follows from the settings alone,
//! so a sound is only filtered. It comes out in the same shape at every level, and what rings does not change what enters.
//!
//! What that costs, and the way round, is told at [`Resonator`] and [`ResonatorSettings`].
//!
//! The controls are named after those of Rings by Mutable Instruments (Emilie Gillet). The formulas are other ones.

use crate::glide::{Pace, has_arrived};
use crate::{Frame, clean, heard, mix, playable, samples, within};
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
/// How many times as loud a held tone gets at the pitch of a mode. Between the modes it can be a little more.
const LOUDER: f32 = 1.9;
/// How loud all that rings can get by hits, where a full one is 1.
const FULLEST: f32 = 2.0;
/// Seconds in which a body that is too full makes room for a hit.
const MAKING_ROOM: f32 = 0.02;
/// Decibels.
const MOST_BOOST: f32 = 48.0;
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
    ///
    /// A long body also answers slowly. A held tone comes within 3 dB of its loudest after 0.4 s with a length of 2, after
    /// 1.7 s with 10, and after 5 s with 30. And the longer it is, the softer noise and drums that are sent through come
    /// out: with an amount of 1 and the other defaults, noise is 7 dB softer than it went in at 0.3, 12 dB at 2, and 22 dB
    /// at 30. See [`boost`](Self::boost).
    pub length: f32,
    /// Where it is struck, from 0 at its end for a thin sound to 1 in the middle, where every other mode is missing. What
    /// rings already does not change with it.
    pub position: f32,
    /// Decibels by which the body is brought up, from 0 to 48, before it is pressed together at full level. Drums that are
    /// sent through a body come out soft, and this is the way to hear them. A [`strike`](Resonator::strike) keeps its
    /// level.
    ///
    /// With a boost of 18, an amount of 1 and the defaults, the loudest 50 ms of a snare or a click are at least as loud as
    /// those of the drum alone. A kick has little that a body at 220 Hz can ring with, and is up to 18 dB softer. With a
    /// pitch of 55 it is as loud too. A length of 30 needs twice the boost for that.
    ///
    /// Held tones get louder by as much: one that the body is tuned to is then up to 24 dB louder than it went in, until
    /// full level stops it. From half of full level on, that adds overtones.
    pub boost: f32,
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
            boost: 0.0,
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
            boost: within(self.boost, 0.0, MOST_BOOST),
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

/// What says how loud a held tone gets in some modes.
#[derive(Clone, Copy, Debug, Default)]
struct Peak {
    /// How far a mode goes around in one sample, as a point on a circle.
    across: Lane,
    up: Lane,
    /// How much it loses in one sample.
    lost: Lane,
    /// How much of it each side hears when it is not too high. One that is hardly heard still stores what it takes in,
    /// and lets it out when the pitch comes down.
    left: Lane,
    right: Lane,
}

/// Some modes: what they do, and where they are.
#[derive(Clone, Copy, Debug, Default)]
struct Bank {
    shape: Shape,
    /// What each sample adds to the shape while something is turned.
    change: Shape,
    wanted: Shape,
    peak: Peak,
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

    /// Adds what these modes make of a held tone that goes around by `tone` in one sample: on the left and on the right,
    /// each in step with the tone and a quarter turn off.
    fn answer(&self, tone: [f32; 2], sums: &mut [Lane; 4]) {
        let Peak {
            across,
            up,
            lost,
            left,
            right,
        } = &self.peak;
        let entering = &self.wanted.entering;
        let [x, y] = tone;
        let [left_in, left_off, right_in, right_off] = sums;
        let modes = across
            .iter()
            .zip(up)
            .zip(lost)
            .zip(entering)
            .zip(left)
            .zip(right);
        let sums = left_in
            .iter_mut()
            .zip(left_off)
            .zip(right_in)
            .zip(right_off);
        for (mode, sum) in modes.zip(sums) {
            let (((((across, up), lost), entering), left), right) = mode;
            let kept = 1.0 - lost;
            // A wave is a point that turns and its mirror image.
            let beside = (x - across) * (x - across);
            let near = kept * (beside + (y - up) * (y - up));
            let far = kept * (beside + (y + up) * (y + up));
            let [size, mirrored] = [lost * lost + near, lost * lost + far];
            let part = 0.5 * entering / (size * mirrored);
            let in_step = part * ((lost + 0.5 * near) * mirrored + (lost + 0.5 * far) * size);
            let off =
                part * kept * ((up * x - across * y) * mirrored - (up * x + across * y) * size);
            let (((left_in, left_off), right_in), right_off) = sum;
            *left_in += in_step * left;
            *left_off += off * left;
            *right_in += in_step * right;
            *right_off += off * right;
        }
    }
}

/// How many times as loud a held tone gets on the side where it is louder.
fn loudness(banks: &[Bank], tone: [f32; 2]) -> f32 {
    let mut sums = [Lane::default(); 4];
    for bank in banks {
        bank.answer(tone, &mut sums);
    }
    let [a, b, c, d] = sums.map(|lane| lane.iter().sum::<f32>());
    (a * a + b * b).max(c * c + d * d).sqrt()
}

/// How far what enters is turned down, for this loudness.
fn share(loudness: f32) -> f32 {
    if loudness > LOUDER {
        LOUDER / loudness
    } else {
        1.0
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

/// How many times as loud a boost makes the body, as a part of this. It glides like other levels, which go up to 1.
const BOOST_UNIT: f32 = 256.0;

fn boost(decibels: f32) -> f32 {
    10.0_f32.powf(decibels / 20.0) / BOOST_UNIT
}

/// Turns down what rings, bit by bit.
#[derive(Clone, Copy, Debug)]
struct Fading {
    /// How much is left after each sample.
    keeps: f32,
    samples: u16,
}

/// Keeps a constant offset out of the body.
#[derive(Clone, Copy, Debug)]
struct Door {
    /// How much of an offset is left after each sample.
    keeps: f32,
    before: f32,
    centred: f32,
}

impl Door {
    fn at(sample_rate: f32) -> Self {
        Self {
            keeps: (-std::f32::consts::TAU * LOWEST / sample_rate).exp(),
            before: 0.0,
            centred: 0.0,
        }
    }

    fn step(&mut self, input: f32) -> f32 {
        // Beyond full level it is cut off, or one wild sample would ring for as long as the body can.
        let input = input.clamp(-1.0, 1.0);
        self.centred = heard(input - self.before + self.centred * self.keeps);
        self.before = input;
        self.centred
    }
}

/// A body, and what still rings in it. Send a sound through it, [`strike`](Self::strike) it, or both.
///
/// A [`strike`](Self::strike) rings at its full level. A sound that is sent through is turned down, because a body rings
/// far louder with a tone that it is tuned to than with anything else. Without a [`boost`](ResonatorSettings::boost) no
/// steady sound gets more than 6.5 dB louder on either side, at sample rates of 2,000 to 192,000. That is its loudness over
/// time: the peaks of a square wave can get 16 dB higher. At higher rates, tones above 250,000 Hz can get 8 dB louder.
///
/// The price is that drums and noise that are sent through come out soft. With the default settings and an amount of 1, the
/// loudest 50 ms of a snare are 15 dB softer than the snare alone, and of a kick 35 dB. There are two ways round: a boost,
/// which makes held tones louder by as much, or a strike, if you know when the hit comes.
///
/// While something that shapes the body is turned, it takes two to eight times the work, the more modes the more so.
/// At 192,000 samples per second that is four times as much of a processor as at 48,000.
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
    /// How many times as loud the body is made, in `BOOST_UNIT`.
    boost: f32,
    wanted_boost: f32,
    fading: Fading,
    wanted: Turned,
    turned: Turned,
    door: Door,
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
            boost: boost(settings.boost),
            wanted_boost: boost(settings.boost),
            fading: Fading {
                keeps: 1.0,
                samples: 0,
            },
            wanted: turned,
            turned,
            door: Door::at(sample_rate),
            banks: vec![Bank::default(); banks].into(),
            until_next: 0,
        };
        body.shape();
        body.arrive();
        body
    }

    /// Hit it, with a `level` from 0 to 1, which is loud. A second hit adds to what still rings.
    ///
    /// Hits alone fill the body up to twice as loud as one full hit. After that, what rings makes room for the next one
    /// within 20 ms. A boost does not change how loud a hit is, but one that is turned later takes what rings with it.
    pub fn strike(&mut self, level: f32) {
        let before = self.stored() * self.fading.keeps.powi(self.fading.samples.into());
        let level = within(level, 0.0, 1.0) / (self.boost * BOOST_UNIT);
        for bank in &mut self.banks {
            // Not where it is heard, so that a hit begins at 0.
            bank.across = each(bank.across, bank.taking, |a, taking| a + level * taking);
        }
        let after = self.stored();
        // A sound can have filled it further. That stays.
        let most = FULLEST.max(before);
        if after > most {
            let samples = u16::try_from(samples(MAKING_ROOM, self.sample_rate)).unwrap_or(u16::MAX);
            self.fading = Fading {
                keeps: (most / after).powf(f32::from(samples).recip()),
                samples,
            };
        }
    }

    /// How loud all that rings is, where a full hit is 1.
    fn stored(&self) -> f32 {
        let energy: f32 = self
            .banks
            .iter()
            .flat_map(|bank| {
                each(
                    times(bank.across, bank.across),
                    times(bank.up, bank.up),
                    |a, b| a + b,
                )
            })
            .sum();
        (energy * narrow(1.0 + LEAN * LEAN)).sqrt() * self.boost * BOOST_UNIT
    }

    /// One sample of making room.
    fn fade(&mut self) {
        if self.fading.samples > 0 {
            self.fading.samples -= 1;
            let keeps = self.fading.keeps;
            for bank in &mut self.banks {
                bank.across = each(bank.across, bank.across, |a, _| heard(a * keeps));
                bank.up = each(bank.up, bank.up, |a, _| heard(a * keeps));
            }
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead, or
    /// the next sound begins with the old settings. It also forgets the last sound, so the next one is taken to begin from
    /// 0. What rings stays, see [`silence`](Self::silence).
    pub fn jump_to(&mut self, settings: ResonatorSettings) {
        self.want(settings);
        self.amount = self.settings.amount;
        self.boost = self.wanted_boost;
        self.turned = self.wanted;
        self.until_next = 0;
        self.door = Door::at(self.sample_rate);
        self.shape();
        self.arrive();
    }

    /// Stop all that rings at once, which clicks if it is still loud. A sound that is being sent through goes on.
    ///
    /// Settings still glide. Call `jump_to` too for a fresh start.
    pub fn silence(&mut self) {
        for bank in &mut self.banks {
            bank.across = Lane::default();
            bank.up = Lane::default();
        }
        self.fading.samples = 0;
    }

    /// The next frame. The body is one, so both sides of a sound enter it together, and what is opposite on them cancels.
    /// What is louder than full level is cut off before it enters.
    ///
    /// Beyond half of full level the body is pressed together softly, so it never gets louder than full level.
    pub fn step(&mut self, input: Frame, settings: ResonatorSettings) -> Frame {
        self.want(settings);
        self.turn();
        self.fade();
        let input = clean(input);
        let entering = self.door.step(f32::midpoint(input[0], input[1]));
        let mut sides = [Lane::default(); 2];
        for bank in &mut self.banks {
            bank.step(entering, &mut sides);
        }
        let louder = self.boost * BOOST_UNIT;
        let body = sides.map(|side| soft(side.iter().sum::<f32>() * louder));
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
        if !has_arrived(self.settings.boost, settings.boost) {
            self.wanted_boost = boost(settings.boost);
        }
        self.settings = settings;
    }

    /// Bring everything one sample closer to the settings.
    fn turn(&mut self) {
        self.amount = self.pace.toward(self.amount, self.settings.amount);
        self.boost = self.pace.toward(self.boost, self.wanted_boost);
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
            bank.peak = Peak {
                across: modes.map(|mode| narrow(mode.turn.cos())),
                up: modes.map(|mode| narrow(mode.turn.sin())),
                lost: modes.map(|mode| narrow(1.0 - mode.left_over)),
                left: modes.map(|mode| narrow(1.0 + mode.lean)),
                right: modes.map(|mode| narrow(1.0 - mode.lean)),
            };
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
        self.limit();
    }

    /// Turn down what enters, so that no held tone gets too loud. First each mode by what all of them make of its pitch,
    /// for wide ones lie on top of each other, and then all by what is still too much.
    fn limit(&mut self) {
        let mut shares = [Lane::default(); MOST_MODES / TOGETHER];
        for (shares, bank) in shares.iter_mut().zip(&self.banks) {
            let Peak { across, up, .. } = bank.peak;
            *shares = each(across, up, |a, b| share(loudness(&self.banks, [a, b])));
        }
        for (bank, shares) in self.banks.iter_mut().zip(shares) {
            bank.wanted.entering = times(bank.wanted.entering, shares);
        }
        let loudest = self.banks.iter().fold(0.0, |most: f32, bank| {
            let Peak { across, up, .. } = bank.peak;
            each(across, up, |a, b| loudness(&self.banks, [a, b]))
                .into_iter()
                .fold(most, f32::max)
        });
        for bank in &mut self.banks {
            bank.wanted.entering = bank
                .wanted
                .entering
                .map(|x| narrow(f64::from(x * share(loudest))));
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
        boost: 0.0,
    };

    /// Boosts that the settings name, and how loud a kick, a snare and a click are at least, in decibels against the dry
    /// drum.
    const BOOSTED: [(ResonatorSettings, [f64; 3]); 3] = [
        (
            ResonatorSettings {
                amount: 1.0,
                pitch: 220.0,
                structure: 0.2,
                brightness: 0.5,
                length: 2.0,
                position: 0.3,
                boost: 18.0,
            },
            [-18.0, 0.0, 0.0],
        ),
        (
            ResonatorSettings {
                amount: 1.0,
                pitch: 55.0,
                structure: 0.2,
                brightness: 0.5,
                length: 2.0,
                position: 0.3,
                boost: 18.0,
            },
            [0.0, 0.0, 0.0],
        ),
        (
            ResonatorSettings {
                amount: 1.0,
                pitch: 55.0,
                structure: 0.2,
                brightness: 0.5,
                length: 30.0,
                position: 0.3,
                boost: 36.0,
            },
            [0.0, 0.0, 0.0],
        ),
    ];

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
        for (hit, lean) in from_hit.into_iter().zip([0.4, -0.4]) {
            assert!(
                (f64::from(hit) / (0.1 * expected(lean, f64::sin)) - 1.0).abs() < 1e-3,
                "{hit}"
            );
        }
        // Each mode takes just as much of a click as gives a held tone its limit on the louder side.
        let lost = 1.0 - 10.0_f64.powf(-3.0 / (30.0 * 48_000.0));
        let expected = 8.0 * (1.4 + 0.6) / 1.4 * 1.9 * 2.0 * lost;
        for click in from_click {
            assert!(
                (f64::from(click) / expected - 1.0).abs() < 0.01,
                "{click}, not {expected}"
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
                .flat_map(|bank| [bank.across, bank.up])
                .flatten()
                .map(|x| f64::from(x).powi(2))
                .sum();
            assert!(rings <= came_in * 1.001, "{rings} of {came_in} after {n}");
        }
    }

    /// The price of the limit for held tones.
    #[test]
    fn noise_that_is_sent_comes_out_softer_the_longer_the_body_rings() {
        for (length, expected) in [(0.3, -7.3), (2.0, -11.6), (30.0, -21.9)] {
            let settings = ResonatorSettings {
                amount: 1.0,
                length,
                ..ResonatorSettings::default()
            };
            let mut noise = noise();
            let mut body = Resonator::new(settings, 32, RATE);
            let mut part = |frames: usize| -> [f32; 2] {
                (0..frames).fold([0.0_f32; 2], |[came_in, went_out]: [f32; 2], _| {
                    let input = 0.2 * noise();
                    let [left, right] = body.step([input; 2], settings);
                    [
                        came_in + 2.0 * input * input,
                        went_out + left * left + right * right,
                    ]
                })
            };
            part(seconds(2.0));
            let [came_in, went_out] = part(seconds(4.0));
            let louder = 10.0 * (went_out / came_in).log10();
            assert!((louder - expected).abs() < 2.0, "{louder} dB at {length} s");
        }
    }

    /// A filter makes no steady sound louder than the tone it makes loudest. Only its peaks can be higher.
    #[test]
    fn a_saw_a_square_and_a_chord_get_no_louder_than_a_tone() {
        let sine = |turn: f64| (TAU * turn).sin();
        let saw = |turn: f64| 2.0 * turn.fract() - 1.0;
        let square = |turn: f64| 1.0_f64.copysign((TAU * turn).sin());
        let chord = |turn: f64| {
            [1.0, 1.259_9, 1.498_3]
                .map(|n| (TAU * n * turn).sin())
                .iter()
                .sum::<f64>()
                / 3.0
        };
        let sounds: [&dyn Fn(f64) -> f64; 4] = [&sine, &saw, &square, &chord];
        for (pitch, length, brightness, position) in [
            (30.0, 0.05, 0.5, 0.3),
            (55.0, 0.3, 1.0, 0.0),
            (220.0, 0.05, 0.0, 0.0),
            (220.0, 2.0, 1.0, 1.0),
            (880.0, 2.0, 0.5, 0.3),
        ] {
            let settings = ResonatorSettings {
                pitch,
                brightness,
                length,
                position,
                ..WET
            };
            for sound in sounds {
                let mut body = Resonator::new(settings, 32, RATE);
                let (mut came_in, mut went_out, mut peak) = (0.0, [0.0; 2], 0.0_f64);
                for n in 0..72_000_u32 {
                    let x = 0.05 * sound(f64::from(pitch) * f64::from(n) / 48_000.0);
                    let frame = body.step([x as f32; 2], settings).map(f64::from);
                    peak = peak.max(frame[0].abs()).max(frame[1].abs());
                    if n >= 48_000 {
                        came_in += x * x;
                        went_out = [
                            went_out[0] + frame[0] * frame[0],
                            went_out[1] + frame[1] * frame[1],
                        ];
                    }
                }
                let louder = 10.0 * (went_out[0].max(went_out[1]) / came_in).log10();
                assert!(louder < 6.5, "{louder} dB with {settings:?}");
                let higher = 20.0 * (peak / 0.05).log10();
                assert!(higher < 16.5, "peaks {higher} dB higher with {settings:?}");
            }
        }
    }

    #[test]
    fn a_soft_sound_enters_a_body_that_rings_loudly() {
        for length in [2.0, 30.0] {
            let settings = ResonatorSettings { length, ..WET };
            let heard = |hit: f32, volume: f32| {
                let mut noise = noise();
                let mut body = Resonator::new(settings, 32, RATE);
                body.strike(hit);
                ring(&mut body, settings, 4_800);
                (0..9_600)
                    .map(|n| {
                        let input = if n < 480 { volume * noise() } else { 0.0 };
                        f64::from(body.step([input; 2], settings)[0])
                    })
                    .collect::<Vec<_>>()
            };
            let energy = |a: &[f64], b: &[f64]| -> f64 {
                a.iter().zip(b).map(|(a, b)| (a - b).powi(2)).sum()
            };
            let ringing = energy(&heard(1.0, 0.05), &heard(1.0, 0.0));
            let silent = energy(&heard(0.0, 0.05), &heard(0.0, 0.0));
            // Only the soft edge at half of full level takes some of it.
            let softer = 10.0 * (ringing / silent).log10();
            assert!((-6.0..0.5).contains(&softer), "{softer} dB at {length} s");
        }
    }

    /// The loudest tenth of a second on the louder side, while a tone is held and then turned, in decibels above the tone.
    fn held(hz: f64, volume: f64, from: ResonatorSettings, to: ResonatorSettings) -> f64 {
        let mut body = Resonator::new(from, 32, RATE);
        let mut n = 0.0;
        let mut most = 0.0_f64;
        for settings in [from, to] {
            for _ in 0..7 {
                let mut energy = [0.0; 2];
                for _ in 0..4_800 {
                    n += 1.0;
                    let x = volume * (TAU * hz * n / 48_000.0).sin();
                    let [left, right] = body.step([x as f32; 2], settings).map(f64::from);
                    energy = [energy[0] + left * left, energy[1] + right * right];
                }
                most = most.max(energy[0]).max(energy[1]);
            }
        }
        10.0 * (most / 4_800.0 / (0.5 * volume * volume)).log10()
    }

    /// How much louder the louder side of a tone gets that is held for good, from what the modes do in each sample.
    fn answer(body: &Resonator, turn: f64) -> f64 {
        // One and two samples ago.
        let ([c, s], [cc, ss]) = (
            [turn.cos(), turn.sin()],
            [(2.0 * turn).cos(), (2.0 * turn).sin()],
        );
        let mut sides = [[0.0; 2]; 2];
        for Bank { shape, .. } in &body.banks {
            for n in 0..TOGETHER {
                let [lost, around, entering, left, right] = [
                    shape.lost,
                    shape.around,
                    shape.entering,
                    shape.left,
                    shape.right,
                ]
                .map(|lane| f64::from(lane[n]));
                let kept = 1.0 - lost;
                let all = kept * kept + around * around;
                let over = [1.0 - kept * c, kept * s];
                let under = [1.0 - 2.0 * kept * c + all * cc, 2.0 * kept * s - all * ss];
                let size = under[0] * under[0] + under[1] * under[1];
                let across = entering * (over[0] * under[0] + over[1] * under[1]) / size;
                let up = entering * (over[1] * under[0] - over[0] * under[1]) / size;
                for (side, loud) in sides.iter_mut().zip([left, right]) {
                    *side = [side[0] + across * loud, side[1] + up * loud];
                }
            }
        }
        sides
            .map(|[across, up]| across.hypot(up))
            .into_iter()
            .fold(0.0, f64::max)
    }

    /// The tone that gets loudest: in hertz, and in decibels above what is sent.
    fn loudest(settings: ResonatorSettings, modes: usize, sample_rate: f32) -> [f64; 2] {
        let rate = f64::from(sample_rate);
        let body = Resonator::new(settings, modes, sample_rate);
        let shapes = body.banks.iter().map(|bank| bank.shape);
        let near = shapes.flat_map(|shape| {
            (0..TOGETHER).flat_map(move |n| {
                let kept = 1.0 - f64::from(shape.lost[n]);
                let around = f64::from(shape.around[n]);
                let width = 1.0 - kept.hypot(around);
                [-1.0, 0.0, 1.0].map(|by| around.atan2(kept) + by * width)
            })
        });
        let far = (0..80).map(|n| TAU * 15.0 * 1_400.0_f64.powf(f64::from(n) / 80.0) / rate);
        near.chain(far)
            .filter(|turn| (0.0..3.1).contains(turn))
            .map(|turn| [turn * rate / TAU, 20.0 * answer(&body, turn).log10()])
            .fold(
                [0.0, -99.0],
                |most, one| if one[1] > most[1] { one } else { most },
            )
    }

    /// Settings from one end to the other.
    fn everywhere() -> impl Iterator<Item = ResonatorSettings> {
        [30.0, 55.0, 220.0, 880.0].into_iter().flat_map(|pitch| {
            [0.05, 0.3, 2.0, 30.0].into_iter().flat_map(move |length| {
                [0.0, 0.5, 1.0].into_iter().flat_map(move |brightness| {
                    [0.0, 0.3, 1.0].into_iter().flat_map(move |position| {
                        [0.0, 0.4].map(|structure| ResonatorSettings {
                            amount: 1.0,
                            pitch,
                            structure,
                            brightness,
                            length,
                            position,
                            boost: 0.0,
                        })
                    })
                })
            })
        })
    }

    #[test]
    fn no_held_tone_gets_more_than_twice_as_loud() {
        for sample_rate in [8_000.0, RATE, 192_000.0] {
            for modes in [8, 32, 64] {
                for settings in everywhere() {
                    let [hz, louder] = loudest(settings, modes, sample_rate);
                    assert!(
                        louder < 6.5,
                        "{louder} dB at {hz} Hz of {sample_rate} with {modes} modes and {settings:?}"
                    );
                    assert!(louder > 2.0, "{louder} dB is no resonance: {settings:?}");
                }
            }
        }
    }

    /// A mode that is too high to be heard well must not store what comes out when the pitch is turned down.
    #[test]
    fn a_mode_near_the_top_does_not_ring_louder_than_the_others() {
        for (sample_rate, pitch, times, length) in [
            (48_000.0_f32, 11_184.0, 2.0, 2.0),
            (16_000.0, 7_512.0, 1.0, 30.0),
            (8_000.0, 3_756.0, 1.0, 30.0),
        ] {
            let rate = f64::from(sample_rate);
            let high = ResonatorSettings {
                pitch,
                length,
                ..WET
            };
            let low = ResonatorSettings {
                pitch: pitch / 4.0,
                ..high
            };
            let mut body = Resonator::new(high, 8, sample_rate);
            let turn = TAU * f64::from(pitch) * times / rate;
            for n in 0..(rate * 6.0) as u32 {
                body.step([(0.05 * (turn * f64::from(n)).sin()) as f32; 2], high);
            }
            for _ in 0..50 {
                let part = (rate / 50.0) as usize;
                let energy = (0..part).fold([0.0_f64; 2], |sum, _| {
                    let [left, right] = body.step([0.0; 2], low).map(f64::from);
                    [sum[0] + left * left, sum[1] + right * right]
                });
                let louder = 10.0 * (energy[0].max(energy[1]) / part as f64 / 0.001_25).log10();
                assert!(louder < 6.5, "{louder} dB at {sample_rate}");
            }
        }
    }

    #[test]
    fn a_tone_that_is_sent_gets_softer_near_the_top_too() {
        let louder = |part: f64| {
            let settings = ResonatorSettings {
                pitch: (part * 20_000.0) as f32,
                ..WET
            };
            answer(&Resonator::new(settings, 8, 20_000.0), TAU * part)
        };
        let usual = louder(0.41);
        for (part, share) in [(0.42, 1.0), (0.445, 0.5), (0.46, 0.2), (0.468, 0.04)] {
            let measured = louder(part) / usual;
            assert!(
                (measured - share).abs() < 0.01,
                "{measured}, not {share}, at {part}"
            );
        }
    }

    /// One hit of a drum, half a second long.
    fn drums() -> [(&'static str, Vec<f32>); 3] {
        let mut noise = noise();
        let noise: Vec<f64> = (0..24_000).map(|_| f64::from(noise())).collect();
        let drum = |sound: &dyn Fn(f64, f64) -> f64| {
            let times = (0..24_000).map(|n| f64::from(n) / 48_000.0);
            times
                .zip(&noise)
                .map(|(at, noise)| sound(at, *noise) as f32)
                .collect()
        };
        [
            // From 150 Hz down to 50.
            (
                "kick",
                drum(&|at, _| {
                    let turns = 50.0 * at + 3.0 * (1.0 - (-at / 0.03).exp());
                    0.9 * (TAU * turns).sin() * (-at / 0.12).exp()
                }),
            ),
            (
                "snare",
                drum(&|at, noise| {
                    0.5 * noise * (-at / 0.06).exp()
                        + 0.4 * (TAU * 190.0 * at).sin() * (-at / 0.05).exp()
                }),
            ),
            (
                "click",
                drum(&|at, noise| if at < 0.000_5 { 0.8 * noise } else { 0.0 }),
            ),
        ]
    }

    /// The loudest 50 ms on the louder side.
    fn loudest_part(heard: &[Frame]) -> f64 {
        heard
            .chunks(2_400)
            .flat_map(|part| {
                [0, 1].map(|side| part.iter().map(|x| f64::from(x[side]).powi(2)).sum::<f64>())
            })
            .fold(0.0, f64::max)
    }

    #[test]
    fn a_boost_brings_up_drums() {
        for (settings, smallest) in BOOSTED {
            for ((name, drum), smallest) in drums().iter().zip(smallest) {
                let mut body = Resonator::new(settings, 32, RATE);
                let heard: Vec<Frame> = drum.iter().map(|x| body.step([*x; 2], settings)).collect();
                let dry: Vec<Frame> = drum.iter().map(|x| [*x; 2]).collect();
                let louder = 10.0 * (loudest_part(&heard) / loudest_part(&dry)).log10();
                assert!(louder > smallest, "{name}: {louder} dB with {settings:?}");
            }
        }
    }

    #[test]
    fn a_boost_makes_a_held_tone_louder_by_as_much() {
        let boosted = ResonatorSettings { boost: 12.0, ..WET };
        let louder = held(220.0, 0.01, boosted, boosted) - held(220.0, 0.01, WET, WET);
        assert!((louder - 12.0).abs() < 0.01, "{louder}");
    }

    #[test]
    fn a_boosted_body_stays_below_full_level() {
        let settings = ResonatorSettings {
            boost: 1e9,
            length: 30.0,
            ..WET
        };
        let mut body = Resonator::new(settings, 32, RATE);
        assert_eq!(body.settings.boost, 48.0);
        let mut noise = noise();
        let mut most = 0.0_f32;
        for _ in 0..48_000 {
            let frame = body.step([noise(); 2], settings);
            most = most.max(frame[0].abs()).max(frame[1].abs());
        }
        assert!((0.9..=1.0).contains(&most), "{most}");
    }

    #[test]
    fn a_hit_is_as_loud_with_a_boost_as_without() {
        let boosted = ResonatorSettings { boost: 40.0, ..WET };
        let mut body = Resonator::new(boosted, 32, RATE);
        body.strike(0.1);
        for (loud, usual) in ring(&mut body, boosted, 4_800)
            .iter()
            .zip(struck(WET, 32, 4_800))
        {
            assert!((loud - usual).abs() < 1e-6, "{loud}, not {usual}");
        }
    }

    #[test]
    fn a_boost_glides() {
        let boosted = ResonatorSettings { boost: 12.0, ..WET };
        let mut body = Resonator::new(WET, 1, RATE);
        body.strike(0.01);
        let usual = struck(WET, 1, 48_000);
        let heard = ring(&mut body, boosted, 48_000);
        let louder = |from: usize| {
            let energy = |part: &[f64]| part[from..from + 48].iter().map(|x| x * x).sum::<f64>();
            10.0 * (energy(&heard) / energy(&usual) * 100.0).log10()
        };
        // Two thirds of the way in 20 ms: from 1 to 2.9 times as loud.
        assert!(
            louder(0) < 0.5 && (louder(960) - 9.2).abs() < 0.3,
            "{} {}",
            louder(0),
            louder(960)
        );
        assert!((louder(47_000) - 12.0).abs() < 0.01, "{}", louder(47_000));
        body.jump_to(WET);
        body.silence();
        body.strike(0.1);
        assert!(ring(&mut body, WET, 4_800) == usual[..4_800]);
    }

    /// How loud all that rings is, where a full hit is 1.
    fn stored(body: &Resonator) -> f64 {
        let lanes = body.banks.iter().flat_map(|bank| [bank.across, bank.up]);
        let energy: f64 = lanes.flatten().map(|x| f64::from(x).powi(2)).sum();
        (energy * 1.16).sqrt()
    }

    #[test]
    fn hits_do_not_fill_the_body_beyond_two_full_ones() {
        let settings = ResonatorSettings {
            length: 30.0,
            ..WET
        };
        let mut body = Resonator::new(settings, 32, RATE);
        for _ in 0..40 {
            body.strike(1.0);
            ring(&mut body, settings, 6_000);
            assert!(stored(&body) < 2.01, "{}", stored(&body));
        }
        assert!(stored(&body) > 1.5, "{}", stored(&body));
        // Two at once are still as loud as two.
        let mut body = Resonator::new(settings, 32, RATE);
        body.strike(1.0);
        body.strike(1.0);
        ring(&mut body, settings, 4_800);
        assert!((stored(&body) - 2.0).abs() < 0.05, "{}", stored(&body));
        // Many before the next sample, too.
        for _ in 0..50 {
            body.strike(1.0);
        }
        ring(&mut body, settings, 4_800);
        assert!((stored(&body) - 2.0).abs() < 0.05, "{}", stored(&body));
    }

    /// Whichever way the modes happen to point when it is hit.
    #[test]
    fn it_is_known_how_loud_all_that_rings_is() {
        let settings = ResonatorSettings {
            length: 30.0,
            boost: 6.0,
            ..WET
        };
        let mut body = Resonator::new(settings, 1, RATE);
        body.strike(0.5);
        for n in 0..100 {
            let known = f64::from(body.stored());
            assert!((known - 0.5).abs() < 0.001, "{known} after {n}");
            ring(&mut body, settings, 1);
        }
    }

    /// What a loud sound has left in the body stays when it is hit softly.
    #[test]
    fn a_soft_hit_does_not_take_away_what_rings() {
        let settings = ResonatorSettings {
            length: 30.0,
            boost: 40.0,
            ..WET
        };
        let mut body = Resonator::new(settings, 32, RATE);
        for n in 0..48_000 {
            body.step(
                [(TAU * 220.0 * f64::from(n) / 48_000.0).sin() as f32; 2],
                settings,
            );
        }
        let before = stored(&body);
        assert!(before * 100.0 > 10.0, "{before}");
        body.strike(0.01);
        ring(&mut body, settings, 960);
        assert!(
            (stored(&body) / before - 1.0).abs() < 0.02,
            "{}",
            stored(&body) / before
        );
    }

    #[test]
    fn a_full_body_makes_room_without_a_click() {
        let settings = ResonatorSettings {
            brightness: 0.0,
            length: 30.0,
            position: 1.0,
            ..WET
        };
        let mut body = Resonator::new(settings, 1, RATE);
        body.strike(1.0);
        body.strike(1.0);
        // To where the wave of the lowest mode is at its top, so that a jump would be a large one.
        let bends = |heard: &[f64]| {
            heard
                .windows(3)
                .map(|x| (x[2] - 2.0 * x[1] + x[0]).abs())
                .fold(0.0, f64::max)
        };
        let before = bends(&ring(&mut body, settings, 4_800 + 55));
        let start = ring(&mut body, settings, 1)[0];
        body.strike(0.5);
        let mut heard = vec![start];
        heard.extend(ring(&mut body, settings, 1_200));
        let during = bends(&heard);
        assert!(during < 1.6 * before, "{during} against {before}");
    }

    /// The limit adds the modes up in another way than `answer`, and only where none of them is too high.
    #[test]
    fn the_limit_knows_how_loud_a_tone_gets() {
        for (pitch, length, position) in [(55.0, 0.05, 0.0), (220.0, 0.3, 0.5), (330.0, 0.05, 0.9)]
        {
            let settings = ResonatorSettings {
                pitch,
                length,
                position,
                ..WET
            };
            let body = Resonator::new(settings, 16, RATE);
            for times in [0.6, 1.0, 1.4, 1.9, 2.0, 2.1, 2.5, 4.0, 5.3] {
                let turn = TAU * f64::from(pitch) * times / 48_000.0;
                let known = loudness(&body.banks, [turn.cos() as f32, turn.sin() as f32]);
                let expected = answer(&body, turn);
                assert!(
                    (f64::from(known) / expected - 1.0).abs() < 1e-3,
                    "{known}, not {expected}, at {times} times {settings:?}"
                );
            }
        }
    }

    /// The same as the limit above, but played.
    #[test]
    fn a_held_tone_gets_as_loud_as_the_modes_say() {
        for (pitch, length, brightness, hz) in [
            (55.0, 0.1, 0.0, 55.0),
            (55.0, 0.1, 0.0, 1_000.0),
            (30.0, 0.05, 0.3, 500.0),
            (220.0, 0.3, 1.0, 440.0),
        ] {
            let settings = ResonatorSettings {
                pitch,
                brightness,
                length,
                position: 0.0,
                ..WET
            };
            let played = held(hz, 0.1, settings, settings);
            let body = Resonator::new(settings, 32, RATE);
            let expected = 20.0 * answer(&body, TAU * hz / 48_000.0).log10();
            assert!(
                (played - expected).abs() < 0.05,
                "{played}, not {expected}, at {hz} Hz"
            );
            assert!(played < 6.5, "{played} dB at {hz} Hz with {settings:?}");
        }
    }

    /// What is sent through is only scaled and delayed by the modes. Two sounds at once are the sum of both.
    #[test]
    fn sounds_do_not_change_each_other() {
        for (pitch, length) in [(55.0, 0.1), (55.0, 2.0), (220.0, 30.0)] {
            let settings = ResonatorSettings {
                pitch,
                length,
                ..WET
            };
            let sent = |sound: fn(f64) -> f64, hit: f32| {
                let mut body = Resonator::new(settings, 32, RATE);
                body.strike(hit);
                (0..48_000_u16)
                    .map(|n| f64::from(body.step([sound(f64::from(n)) as f32; 2], settings)[0]))
                    .collect::<Vec<_>>()
            };
            let low = |n: f64| 0.1 * (TAU * 55.0 * n / 48_000.0).sin();
            let high = |n: f64| 0.001 * (n * n).sin();
            let both = sent(
                |n| 0.1 * (TAU * 55.0 * n / 48_000.0).sin() + 0.001 * (n * n).sin(),
                0.1,
            );
            let parts = [sent(low, 0.0), sent(high, 0.0), sent(|_| 0.0, 0.1)];
            for (n, both) in both.iter().enumerate() {
                let sum: f64 = parts.iter().map(|part| part[n]).sum();
                assert!((both - sum).abs() < 2e-5, "{both}, not {sum}, at {n}");
            }
        }
    }

    #[test]
    fn a_held_tone_stays_one_tone() {
        for pitch in [55.0_f32, 220.0] {
            for (brightness, length) in [(0.0, 0.05), (1.0, 0.3), (1.0, 2.0), (1.0, 30.0)] {
                let settings = ResonatorSettings {
                    pitch,
                    brightness,
                    length,
                    ..WET
                };
                let mut body = Resonator::new(settings, 32, RATE);
                let heard: Vec<f64> = (0..96_000)
                    .map(|n| {
                        let x = 0.1 * (TAU * f64::from(pitch) * f64::from(n) / 48_000.0).sin();
                        f64::from(body.step([x as f32; 2], settings)[0])
                    })
                    .collect();
                let loud = |n: f64| tone(&heard[48_000..], n * f64::from(pitch), 0).0;
                for n in 2..10 {
                    let false_tone = 20.0 * (loud(f64::from(n)) / loud(1.0)).log10();
                    assert!(
                        false_tone < -40.0,
                        "{false_tone} dB at {n} times {settings:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_wild_sample_does_not_fill_the_body() {
        let settings = ResonatorSettings {
            length: 30.0,
            ..WET
        };
        let after = |input: f32| {
            let mut body = Resonator::new(settings, 32, RATE);
            body.step([input; 2], settings);
            ring(&mut body, settings, 4_800)
        };
        assert!(after(1e6) == after(1.0));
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
    fn a_held_tone_stays_below_its_limit_while_a_setting_is_turned() {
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
            let loudest = held(220.0, 0.05, from, to);
            assert!(loudest < 6.5, "{loudest} dB from {from:?} to {to:?}");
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
        let low = (0..4_800_u16).map(|n| door.step((f32::from(n) * 0.005_235_988).sin()));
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
        ring(&mut body, WET, 4_800);
        body.silence();
        assert_eq!(body.step([0.0; 2], WET), [0.0; 2]);
        body.strike(0.1);
        assert!(ring(&mut body, WET, 4_800) == struck(WET, 16, 4_800));
        // A sound that is held goes on as it was. It does not begin anew with a jump.
        for _ in 0..96_000 {
            body.step([0.3; 2], WET);
        }
        body.silence();
        let after = body.step([0.3; 2], WET);
        assert!(after.iter().all(|x| x.abs() < 1e-9), "{after:?}");
    }

    #[test]
    fn a_jump_forgets_the_last_sound() {
        let mut body = Resonator::new(WET, 16, RATE);
        body.step([0.8; 2], WET);
        body.silence();
        body.jump_to(WET);
        assert_eq!(body.step([0.0; 2], WET), [0.0; 2]);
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
            boost: 0.0,
        };
        for turned in [
            ResonatorSettings {
                amount: 0.9,
                ..still
            },
            ResonatorSettings {
                boost: 6.0,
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
                boost: 0.0,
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
            boost: 0.0,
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
            boost: 0.0,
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
                boost: 0.0,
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
