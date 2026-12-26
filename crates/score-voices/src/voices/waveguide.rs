//! What a string and a pipe have in common: a wave that goes round in a loop, worked out for a fixed number of places.
//!
//! A loop of a note always takes the same whole number of steps. Its pitch is how fast the steps follow each other, not
//! how many there are. So a note is exactly in tune at every pitch, sample rate and setting, all that a corner or a
//! reed adds in the loop are true overtones, and the lowest note needs no more memory than any other. What is heard is
//! read between the steps, at the rate of the output, after a filter that takes away most of what is too high for it.
//!
//! The rest follows J. O. Smith, "Physical Audio Signal Processing" (2010), and V. Välimäki and T. I. Laakso,
//! "Principles of fractional delay filters" (2000).

use super::line::{EVERY, Line};
use super::strike::CURVED;
use super::{Note, has_ended, white_noise};
use crate::convert::{approximate, narrow, whole};
use crate::motion::Motion;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step};
use std::f32::consts::{PI, TAU};

/// Samples of the output that are worked out at once.
pub const TOGETHER: usize = EVERY as usize;
/// Steps of the longest loop. A power of two, as [`Ring`] needs.
pub const LONGEST: usize = 256;
/// The highest pitch in Hz. Anything above plays this one.
const HIGHEST: f32 = 8_000.0;
/// The most steps in a second. A note that is turned up further than its loop can go stays there.
const FASTEST: f32 = 512_000.0;
/// Where the filter against false tones starts, as a share of the sample rate, and how round its three parts are.
const FENCE: f32 = 0.41;
const ROUND: [f32; 3] = [1.932, 1.414, 0.518];
/// Hz above which the sound is dark with `brightness` at 0, and how many octaves higher that is at 1.
const DARKEST: f32 = 1_080.0;
pub const BRIGHTER: f32 = 4.2;
/// What is lower than this share of a pitch is not of the note.
const LEAST: f32 = 0.05;
/// Seconds that a quick tap counts as, so that it is heard.
const TAP: f32 = 0.05;

/// The steps of a loop at a pitch. High notes need fewer, as more of their overtones are too high to be heard.
fn steps(hz: f32) -> f32 {
    if hz <= 200.0 {
        256.0
    } else if hz <= 400.0 {
        128.0
    } else {
        64.0
    }
}

/// A pitch that a loop of so many steps can play at this sample rate.
fn playable(hz: f32, steps: f32, sample_rate: f32) -> f32 {
    hz.clamp(1.0, HIGHEST.min(FASTEST / steps).min(0.4 * sample_rate))
}

/// The curve through four values in a row, `share` of the way from the second to the third.
#[inline]
fn between([a, b, c, d]: [f32; 4], share: f32) -> f32 {
    let first = c - a / 3.0 - b / 2.0 - d / 6.0;
    let second = f32::midpoint(a, c) - b;
    let third = (d - a) / 6.0 + (b - c) / 2.0;
    ((third * share + second) * share + first) * share + b
}

/// The last `N` values, where `N` is a power of two.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ring<const N: usize> {
    values: [f32; N],
    next: usize,
}

impl<const N: usize> Ring<N> {
    const MASK: usize = {
        assert!(N.is_power_of_two());
        N - 1
    };

    /// `value(1)` came last, `value(2)` before it, and so on.
    pub fn filled(value: impl Fn(f32) -> f32) -> Self {
        let mut values = [0.0; N];
        for (place, ago) in values.iter_mut().rev().zip(1_u16..) {
            *place = value(f32::from(ago));
        }
        Self { values, next: 0 }
    }

    #[inline]
    pub fn push(&mut self, value: f32) {
        if let Some(place) = self.values.get_mut(self.next & Self::MASK) {
            *place = value;
        }
        self.next = (self.next + 1) & Self::MASK;
    }

    /// The value from 1 to `N` steps ago.
    #[inline]
    pub fn ago(&self, steps: usize) -> f32 {
        let place = self.next.wrapping_sub(steps) & Self::MASK;
        self.values.get(place).copied().unwrap_or(0.0)
    }

    /// The value from 2 to `N` - 2 steps ago, also between two of them.
    #[inline]
    pub fn around(&self, steps: f32) -> f32 {
        let least = whole(f64::from(steps));
        let near = least as usize;
        let four = [near - 1, near, near + 1, near + 2].map(|steps| self.ago(steps));
        between(four, steps - approximate(least))
    }
}

/// What a wave loses when it is thrown back. High overtones lose more, and all of them come back one step later, so
/// none of it moves the pitch.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Loss {
    last: f32,
    before: f32,
}

impl Loss {
    /// How much each neighbour counts when `hz` has to lose `share` of its level, at so many steps in a second.
    pub fn rounding(share: f32, hz: f32, rate: f32) -> f32 {
        let turn = (TAU * hz / rate).min(PI);
        (share / (2.0 * (1.0 - turn.cos()))).min(0.25)
    }

    #[inline]
    pub fn step(&mut self, value: f32, rounding: f32) -> f32 {
        let rounded = rounding * (value + self.before) + (1.0 - 2.0 * rounding) * self.last;
        (self.before, self.last) = (self.last, value);
        rounded
    }
}

/// How bright it is: a low-pass filter of 12 dB per octave that leaves the pitch of the note as loud as it was.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Tone {
    share: f32,
    lift: f32,
    once: f32,
    twice: f32,
}

impl Tone {
    /// Set it for the next steps. It is never lower than the note itself, or there would be nothing but noise.
    fn open(&mut self, cutoff: f32, hz: f32, rate: f32) {
        let cutoff = cutoff.clamp(hz, 20_000.0_f32.max(hz));
        self.share = 1.0 - (-TAU * cutoff / rate).exp();
        self.lift = 1.0 + (hz / cutoff) * (hz / cutoff);
    }

    #[inline]
    fn step(&mut self, value: f32) -> f32 {
        // Not at the end, where a jump of the pitch would raise what is already in here.
        self.once += self.share * (value * self.lift - self.once);
        self.twice += self.share * (self.once - self.twice);
        self.twice
    }
}

/// Takes away what is lower than a pitch, the constant part first of all, and leaves the note as loud as it was.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Rise {
    share: f32,
    lift: f32,
    mean: f32,
}

impl Rise {
    fn from(&mut self, corner: f32, hz: f32, rate: f32) {
        self.share = 1.0 - (-TAU * corner / rate).exp();
        self.lift = (1.0 + (corner / hz) * (corner / hz)).sqrt();
    }

    #[inline]
    fn step(&mut self, value: f32) -> f32 {
        self.mean += self.share * (value - self.mean);
        (value - self.mean) * self.lift
    }
}

/// A filter as A. Simper wrote it down in "Linear trapezoidal integrated state variable filter" (2013).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Filter {
    shares: [f32; 3],
    low: f32,
    band: f32,
}

impl Filter {
    /// Set it to a pitch, and to how wide its band is as a share of that.
    pub fn tune(&mut self, hz: f32, width: f32, rate: f32) {
        // One that is too high for this rate sits at the highest pitch there is.
        let turn = (PI * hz / rate).min(1.5).tan();
        let first = 1.0 / (1.0 + turn * (turn + width));
        self.shares = [first, turn * first, turn * turn * first];
    }

    /// What is in its band and what is below, of the next value.
    #[inline]
    pub fn step(&mut self, value: f32) -> [f32; 2] {
        let [first, second, third] = self.shares;
        let change = value - self.low;
        let band = first * self.band + second * change;
        let low = self.low + second * self.band + third * change;
        self.band = 2.0 * band - self.band;
        self.low = 2.0 * low - self.low;
        [band, low]
    }
}

/// What is heard of a loop.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Ear {
    rise: Rise,
    tone: Tone,
    /// Takes away what is too high for the output, where it would come back as a false lower tone.
    fence: [Filter; ROUND.len()],
}

impl Ear {
    /// The next step of a loop, with some breath in it.
    #[inline]
    pub fn step(&mut self, value: f32, hiss: f32) -> f32 {
        let toned = self.tone.step(self.rise.step(value) + hiss);
        self.fence.iter_mut().fold(toned, |value, filter| {
            let [_, low] = filter.step(value);
            low
        })
    }
}

/// Reads a loop at the rate of the output.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Reader {
    /// How far it is on the way to the next step.
    share: f32,
    four: [f32; 4],
}

impl Reader {
    /// The next samples, `pace` steps apart.
    #[inline]
    pub fn read(&mut self, pace: f32, mut step: impl FnMut() -> f32) -> [f32; TOGETHER] {
        std::array::from_fn(|_| {
            self.share += pace;
            while self.share >= 1.0 {
                self.share -= 1.0;
                let [_, b, c, d] = self.four;
                self.four = [b, c, d, step()];
            }
            between(self.four, self.share)
        })
    }
}

/// White noise from a seed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hiss(u32);

impl Hiss {
    #[inline]
    pub fn step(&mut self) -> f32 {
        let (noise, seed) = white_noise(self.0);
        self.0 = seed;
        noise
    }
}

/// How loud a note is from its start to its end, and what is ready of it.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Stroke {
    times: AdsrParams,
    level: AdsrState,
    gain: Line,
    ready: [f32; TOGETHER],
    age: u32,
    gate: u32,
}

impl Stroke {
    fn start(times: AdsrParams, gate: u32) -> Self {
        Self {
            times: AdsrParams {
                // Any faster is a click.
                attack: times.attack.max(0.004),
                release: times.release.max(0.01),
                ..times
            },
            level: AdsrState::IDLE,
            gain: Line::at(0.0),
            ready: [0.0; TOGETHER],
            age: 0,
            gate,
        }
    }

    /// Seconds since the note started.
    fn seconds(&self, sample_rate: f32) -> f32 {
        approximate(self.age) / sample_rate
    }

    /// Fade the next [`EVERY`] samples in or out.
    fn fill(&mut self, sound: [f32; TOGETHER], sample_rate: f32) {
        let is_held = self.gate > 0 || self.seconds(sample_rate) < TAP;
        let dt = approximate(EVERY) / sample_rate;
        let (level, state) = adsr_curve_step(self.level, &self.times, CURVED, is_held, dt);
        self.level = state;
        self.gate = self.gate.saturating_sub(EVERY);
        self.gain = self.gain.towards(level);
        self.ready = sound.map(|sample| {
            let faded = sample * self.gain.now();
            self.gain = self.gain.next();
            faded
        });
    }

    #[inline]
    fn next(&mut self) -> f32 {
        let sample = self.ready.get(self.age as usize % TOGETHER);
        // A note that is held for a day goes on from an age that is as good as any.
        self.age = self.age.checked_add(1).unwrap_or(1 << 31);
        sample.copied().unwrap_or(0.0)
    }
}

/// A sum that forgets nothing and rounds nothing away, for the mean of the last values.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sum(f64);

impl Sum {
    #[inline]
    pub fn step(&mut self, comes: f32, goes: f32) -> f32 {
        self.0 += f64::from(comes) - f64::from(goes);
        narrow(self.0)
    }
}

/// The loops of a note, how they are heard, and how loud. A string has two of them, one on each side of the bow. A
/// pipe has the first alone, but every voice takes the room of the largest anyway.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wave {
    hz: f32,
    /// Steps of a whole wave.
    pub steps: f32,
    /// Times that the hand on the key opens the tone.
    touch: f32,
    pub long: Ring<LONGEST>,
    pub short: Ring<{ LONGEST / 4 }>,
    pub loss: Loss,
    pub ear: Ear,
    pub reader: Reader,
    pub hiss: Hiss,
    stroke: Stroke,
}

impl Wave {
    /// A note at `hz` whose loops are still empty.
    pub fn start(note: Note, hz: f32, touch: f32, times: AdsrParams) -> Self {
        Self {
            hz,
            steps: steps(hz * note.bend),
            touch: note.velocity.max(0.01).powf(1.5 * touch),
            long: Ring::filled(|_| 0.0),
            short: Ring::filled(|_| 0.0),
            loss: Loss::default(),
            ear: Ear::default(),
            reader: Reader::default(),
            hiss: Hiss(note.seed),
            stroke: Stroke::start(times, note.gate),
        }
    }

    /// Steps in a second that give the note its pitch.
    pub fn rate(&self, sample_rate: f32, motion: Motion) -> f32 {
        playable(self.hz * motion.pitch, self.steps, sample_rate) * self.steps
    }

    /// Set how bright the next samples are, in octaves above the darkest, and the pitch in Hz below which it gets quieter.
    pub fn open(&mut self, octaves: f32, corner: f32, sample_rate: f32, motion: Motion) {
        let rate = self.rate(sample_rate, motion);
        let hz = rate / self.steps;
        let cutoff = DARKEST * octaves.exp2() * self.touch * motion.filter;
        self.ear.tone.open(cutoff, hz, rate);
        self.ear.rise.from(corner.max(LEAST * hz), hz, rate);
        for (filter, round) in self.ear.fence.iter_mut().zip(ROUND) {
            filter.tune(FENCE * sample_rate, round, rate);
        }
    }

    /// Seconds since the note started.
    pub fn seconds(&self, sample_rate: f32) -> f32 {
        self.stroke.seconds(sample_rate)
    }

    /// True until something of it was heard.
    pub fn is_new(&self) -> bool {
        self.stroke.age == 0
    }

    /// True when the next sample needs new ones from [`Self::fill`].
    #[inline]
    pub fn is_empty(&self) -> bool {
        self.stroke.age.is_multiple_of(EVERY)
    }

    /// True once there is nothing more to hear.
    pub fn is_over(&self) -> bool {
        self.stroke.age > 0 && has_ended(&self.stroke.level)
    }

    /// Fade the next samples in or out, and keep them ready.
    pub fn fill(&mut self, sound: [f32; TOGETHER], sample_rate: f32) {
        self.stroke.fill(sound, sample_rate);
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        self.stroke.next()
    }

    /// Hold it for another while, longer than a count of samples goes.
    pub fn hold(&mut self) {
        self.stroke.gate = u32::MAX;
    }

    pub fn release(&mut self) {
        self.stroke.gate = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    fn sine(hz: f32, n: u16) -> f32 {
        (TAU * hz * f32::from(n) / RATE).sin()
    }

    /// The highest of the last samples.
    fn height(sound: &[f32]) -> f32 {
        let last = sound.iter().rev().take(2_000);
        last.fold(0.0, |most, x| most.max(x.abs()))
    }

    fn assert_near(one: f32, other: f32, within: f32) {
        assert!((one - other).abs() <= within, "{one}, not {other}");
    }

    #[test]
    fn higher_notes_take_fewer_steps() {
        let loops = [1.0, 200.0, 200.1, 400.0, 400.1, 8_000.0].map(steps);
        assert_eq!(loops, [256.0, 256.0, 128.0, 128.0, 64.0, 64.0]);
    }

    #[test]
    fn a_pitch_stays_where_it_can_be_played() {
        let all = [
            (0.1, 64.0, RATE),
            (440.0, 64.0, RATE),
            (9_000.0, 64.0, RATE),
            (9_000.0, 64.0, 10_000.0),
            // One that started low and is turned up.
            (9_000.0, 128.0, RATE),
            (9_000.0, 256.0, RATE),
        ];
        let played = all.map(|(hz, steps, rate)| playable(hz, steps, rate));
        assert_eq!(played, [1.0, 440.0, 8_000.0, 4_000.0, 4_000.0, 2_000.0]);
    }

    #[test]
    fn a_curve_is_followed_between_its_values() {
        let curve = |x: f32| 0.5 * x * x * x - 2.0 * x * x + 3.0 * x - 1.0;
        for share in [0.0, 0.25, 0.5, 0.9, 1.0] {
            let found = between([-1.0, 0.0, 1.0, 2.0].map(curve), share);
            assert_near(found, curve(share), 1e-5);
        }
    }

    #[test]
    fn a_ring_knows_its_last_values() {
        let mut ring = Ring::<8>::filled(|ago| -ago);
        assert_eq!([1, 2, 8].map(|ago| ring.ago(ago)), [-1.0, -2.0, -8.0]);
        for n in 0..11_u8 {
            ring.push(f32::from(n));
        }
        assert_eq!([1, 2, 8].map(|ago| ring.ago(ago)), [10.0, 9.0, 3.0]);
        for steps in [2.0, 2.5, 4.75, 6.0] {
            assert_near(ring.around(steps), 11.0 - steps, 1e-5);
        }
    }

    #[test]
    fn a_wave_loses_its_share_and_comes_a_step_later() {
        for (hz, share) in [(8_000.0, 0.05), (9_000.0, 0.2)] {
            let rounding = Loss::rounding(share, hz, RATE);
            let mut loss = Loss::default();
            loss.step(sine(hz, 0), rounding);
            loss.step(sine(hz, 1), rounding);
            for n in 2..200 {
                let kept = loss.step(sine(hz, n), rounding);
                assert_near(kept, (1.0 - share) * sine(hz, n - 1), 1e-4);
            }
        }
        // Any more would turn high overtones upside down. Above half the steps there is no higher pitch to lose.
        assert_near(Loss::rounding(0.9, 100.0, RATE), 0.25, 0.0);
        assert_near(Loss::rounding(0.4, 40_000.0, RATE), 0.1, 1e-6);
    }

    #[test]
    fn a_tone_leaves_the_pitch_and_takes_away_what_is_above() {
        let through = |hz: f32, cutoff: f32| {
            let mut tone = Tone::default();
            tone.open(cutoff, 440.0, RATE);
            height(
                &(0..9_600)
                    .map(|n| tone.step(sine(hz, n)))
                    .collect::<Vec<_>>(),
            )
        };
        for cutoff in [600.0, 2_000.0, 9_000.0] {
            assert_near(through(440.0, cutoff), 1.0, 0.03);
        }
        // Two of 6 dB each. At its cutoff each leaves 1 / √2, and an octave above 1 / √5.
        let lift = 1.0 + 0.22 * 0.22;
        assert_near(through(2_000.0, 2_000.0), 0.5 * lift, 0.03);
        assert_near(through(4_000.0, 2_000.0), 0.2 * lift, 0.03);
        // Never below the pitch.
        assert_near(through(880.0, 10.0), through(880.0, 440.0), 0.0);
        assert_near(through(9_000.0, 90_000.0), through(9_000.0, 20_000.0), 0.0);
    }

    /// How high a wave at `hz` is after a filter.
    fn after(hz: f32, mut step: impl FnMut(f32) -> f32) -> f32 {
        let heard: Vec<f32> = (0..24_000).map(|n| step(sine(hz, n))).collect();
        height(&heard)
    }

    #[test]
    fn what_is_lower_than_the_note_is_taken_away() {
        for (corner, below) in [(22.0, 0.44), (440.0, 0.1)] {
            let rise = || {
                let mut rise = Rise::default();
                rise.from(corner, 440.0, RATE);
                rise
            };
            let through = |hz: f32| {
                let mut rise = rise();
                after(hz, |x| rise.step(x))
            };
            assert_near(through(440.0), 1.0, 0.03);
            let lift = (1.0 + (corner / 440.0_f32).powi(2)).sqrt();
            assert_near(
                through(corner),
                std::f32::consts::FRAC_1_SQRT_2 * lift,
                0.03,
            );
            assert_near(through(corner / 10.0), 0.0995 * lift, 0.03);
            assert!(through(10.0) < below);
            let mut constant = rise();
            assert!((0..24_000).fold(1.0, |_, _| constant.step(1.0)).abs() < 1e-3);
        }
    }

    #[test]
    fn a_filter_lets_its_band_through_and_what_is_below() {
        let through = |hz: f32| {
            [0, 1].map(|part| {
                let mut filter = Filter::default();
                filter.tune(500.0, 0.25, RATE);
                after(hz, |x| filter.step(x)[part])
            })
        };
        // As high as its band is narrow.
        let [band, low] = through(500.0);
        assert_near(band, 4.0, 0.05);
        assert_near(low, 4.0, 0.05);
        // Half of the power at both sides of a band that is a quarter of its pitch wide.
        for side in [441.4, 566.4] {
            assert_near(
                through(side)[0],
                4.0 * std::f32::consts::FRAC_1_SQRT_2,
                0.05,
            );
        }
        let [band, low] = through(50.0);
        assert_near(band, 0.1, 0.01);
        assert_near(low, 1.01, 0.01);
        let [band, low] = through(5_000.0);
        assert!(band < 0.11 && low < 0.011);
    }

    #[test]
    fn a_filter_that_is_too_high_for_the_steps_does_no_harm() {
        let mut filter = Filter::default();
        filter.tune(2_500.0, 1.0, 1_000.0);
        assert!((0..500).all(|_| filter.step(1.0).iter().all(|x| x.abs() < 1.5)));
    }

    #[test]
    fn what_is_too_high_for_the_output_is_not_heard() {
        // A loop of 64 steps that is four times as fast as the output.
        let rate = 4.0 * RATE;
        let through = |hz: f32| {
            let mut wave = wave(rate / 64.0, 1.0, 1);
            wave.open(9.0, 0.0, RATE, Motion::STILL);
            let sound = (0..24_000_u16).map(|n| {
                let value = (TAU * hz * f32::from(n) / rate).sin();
                wave.ear.step(value, 0.0)
            });
            height(&sound.collect::<Vec<_>>())
        };
        let usual = through(6_000.0);
        assert!(through(15_000.0) > 0.6 * usual, "{}", through(15_000.0));
        for hz in [30_000.0, 40_000.0, 60_000.0] {
            assert!(through(hz) < 0.12 * usual, "{hz}: {}", through(hz));
        }
    }

    #[test]
    fn a_reader_goes_through_the_steps_at_its_own_pace() {
        for pace in [0.3, 1.0, 2.5] {
            let mut reader = Reader::default();
            let mut step = 0.0;
            let mut read = || {
                reader.read(pace, || {
                    step += 1.0;
                    step
                })
            };
            read();
            let heard = [read(), read()].concat();
            for (n, sample) in (17_u8..).zip(heard) {
                // The last two of four steps are still to come.
                assert_near(sample, f32::from(n) * pace - 2.0, 1e-3);
            }
        }
    }

    #[test]
    fn a_sum_is_of_what_came_and_has_not_gone() {
        let mut sum = Sum::default();
        assert_eq!(
            [(1.5, 0.0), (2.0, 0.5), (0.0, 3.0)].map(|(a, b)| sum.step(a, b)),
            [1.5, 3.0, 0.0]
        );
    }

    const SHORT: AdsrParams = AdsrParams {
        attack: 0.0,
        decay: 0.0,
        sustain: 1.0,
        release: 0.0,
    };

    fn note(hz: f32, velocity: f32, gate: u32) -> Note {
        Note {
            frequency: Some(hz),
            velocity,
            seed: 1,
            gate,
            bend: 1.0,
            accent: false,
            slide: false,
            time: 0.0,
        }
    }

    fn wave(hz: f32, velocity: f32, gate: u32) -> Wave {
        Wave::start(note(hz, velocity, gate), hz, 1.0, SHORT)
    }

    #[test]
    fn the_steps_come_as_fast_as_the_pitch_needs() {
        let motion = Motion {
            pitch: 0.5,
            ..Motion::STILL
        };
        assert_near(wave(440.0, 1.0, 1).rate(RATE, motion), 64.0 * 220.0, 0.01);
    }

    #[test]
    fn a_note_has_the_steps_of_the_pitch_it_is_moved_to() {
        for (hz, bend, wanted) in [
            (196.0, 12.0, 64.0),
            (196.0, 1.5, 128.0),
            (440.0, 0.25, 256.0),
            (440.0, 1.0, 64.0),
        ] {
            let note = Note {
                bend,
                ..note(hz, 1.0, 1)
            };
            assert_near(Wave::start(note, hz, 1.0, SHORT).steps, wanted, 0.0);
        }
    }

    #[test]
    fn a_soft_note_and_a_low_filter_are_darker() {
        let toned = |velocity: f32, octaves: f32, filter: f32| {
            let mut wave = wave(110.0, velocity, 1);
            wave.open(
                octaves,
                0.0,
                RATE,
                Motion {
                    filter,
                    ..Motion::STILL
                },
            );
            let mut wanted = Tone::default();
            let cutoff = DARKEST * octaves.exp2() * velocity.powf(1.5) * filter;
            wanted.open(cutoff, 110.0, 256.0 * 110.0);
            assert_near(wave.ear.tone.share, wanted.share, 1e-6);
            assert_near(wave.ear.tone.lift, wanted.lift, 1e-6);
            wave.ear.tone.share
        };
        let usual = toned(1.0, 2.0, 1.0);
        assert!(toned(0.5, 2.0, 1.0) < usual && toned(1.0, 2.0, 0.5) < usual);
        assert!(toned(1.0, 3.0, 1.0) > usual);
    }

    /// How many samples of it are heard, and how loud the loudest is.
    fn play(mut wave: Wave) -> (usize, f32) {
        let mut most = 0.0_f32;
        let count = (0..48_000).find(|_| {
            if wave.is_empty() {
                if wave.is_over() {
                    return true;
                }
                wave.fill([1.0; TOGETHER], RATE);
            }
            most = most.max(wave.next());
            false
        });
        (count.unwrap_or(0), most)
    }

    #[test]
    fn a_note_lasts_for_its_gate_and_a_tap_for_a_moment() {
        // 50 ms and the shortest release of 10 ms, in whole blocks.
        let (tap, loudest) = play(wave(440.0, 1.0, 1));
        assert!((2_880..=2_928).contains(&tap), "{tap}");
        assert_near(loudest, 1.0, 1e-3);
        let (long, _) = play(wave(440.0, 1.0, 9_600));
        assert!((10_080..=10_128).contains(&long), "{long}");
        let mut let_go = wave(440.0, 1.0, 9_600);
        let_go.release();
        assert_eq!(play(let_go).0, tap);
    }

    #[test]
    fn even_the_fastest_attack_takes_a_moment() {
        let mut wave = wave(440.0, 1.0, 9_600);
        for _ in 0..3 {
            wave.fill([1.0; TOGETHER], RATE);
        }
        // One of 4 ms, after 1 ms.
        let level = wave.stroke.ready[0];
        assert!((0.1..0.9).contains(&level), "{level}");
    }

    #[test]
    fn a_note_that_is_held_for_a_day_goes_on() {
        let mut wave = wave(440.0, 1.0, u32::MAX);
        assert!(wave.is_new());
        wave.fill([1.0; TOGETHER], RATE);
        (wave.stroke.age, wave.stroke.gate) = (u32::MAX, 1);
        wave.hold();
        assert_eq!(wave.stroke.gate, u32::MAX);
        wave.next();
        assert!(!wave.is_new() && !wave.is_over() && wave.is_empty());
        assert!(wave.seconds(RATE) > 1_000.0);
    }
}
