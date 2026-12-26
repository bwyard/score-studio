//! Short overlapping pieces of what was just heard.
//!
//! The idea is Dennis Gabor's ("Acoustical quanta and the theory of hearing", 1947). A grain fades in and out while it
//! reads the past at a speed of its own, so it can change the pitch without the pace. Each one keeps the place, size and
//! pitch it began with, which is why turning them does not click.

use crate::glide::Pace;
use crate::{Frame, Past, clean, heard, mix, playable, samples, within};
use prime_random::prng_next;

/// Grains at once. With `scatter` there can be more of them for a moment than `density` says.
const MOST_GRAINS: usize = 32;
const MOST_DENSITY: f32 = 16.0;
/// Seconds.
const LONGEST_GRAIN: f32 = 0.5;
/// Seconds that `scatter` moves a grain back at most.
const SCATTERED: f32 = 0.25;
const MOST_SEMITONES: f32 = 24.0;
/// How often faster the highest grains are read.
const FASTEST: f32 = 4.0;
/// Seconds in which recording stops or starts, so that there is no edge in the past to be heard later.
const EDGE: f32 = 0.01;
/// Hertz of a tone in the middle of those that add up in step in grains that are close together.
const IN_STEP: f32 = 300.0;
/// Hertz of the lowest tone for which more than two grains have to be apart.
const LOWEST: f32 = 30.0;
/// The least chance while frozen. Grains that all began at the same place would repeat like a machine, and some tones
/// would cancel in them.
const LEAST_FROZEN: f32 = 0.1;

/// How the grains sound. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GrainsSettings {
    /// How much is heard of the grains, from 0 to 1. At 1 the sound itself is gone.
    pub amount: f32,
    /// Seconds back to where a grain begins to read, up to the `longest` that [`Grains::new`] was given. Grains that would
    /// overtake the present begin further back: high ones, and frozen ones, which need `size` times their speed.
    pub time: f32,
    /// Seconds that a grain lasts, from 0.005 to 0.5. A much longer one is reached step by step, which takes up to about a
    /// second.
    pub size: f32,
    /// How many grains sound at once on average, up to 16. Below 2 there are gaps, and with chance a few up to 4.
    ///
    /// Without `scatter` and `pitch` two grains are already the whole sound, so there are never more, and with little of
    /// both there are fewer than asked for.
    pub density: f32,
    /// Semitones up or down, at most 24. Without `scatter`, many grains of another pitch cancel some tones, and make
    /// others up to 10 dB louder.
    pub pitch: f32,
    /// How much chance decides, from 0 to 1. It moves when a grain begins, and where it reads up to 0.25 seconds further
    /// back. While frozen there is always a little, or the grains would repeat like a machine.
    pub scatter: f32,
    /// How far chance moves a grain to one side, from 0 to 1. All the way, that side is 3 dB louder.
    pub spread: f32,
    /// Keeps the past as it was at that moment, and plays on from it. Grains that began before play to their end.
    pub freeze: bool,
}

impl Default for GrainsSettings {
    fn default() -> Self {
        Self {
            amount: 0.5,
            time: 0.1,
            size: 0.1,
            density: 4.0,
            pitch: 0.0,
            scatter: 0.5,
            spread: 0.5,
            freeze: false,
        }
    }
}

impl GrainsSettings {
    fn within_reach(self, longest: f32) -> Self {
        Self {
            amount: within(self.amount, 0.0, 1.0),
            time: within(self.time, 0.0, longest),
            size: within(self.size, 0.005, LONGEST_GRAIN),
            density: within(self.density, 0.0, MOST_DENSITY),
            pitch: within(self.pitch, -MOST_SEMITONES, MOST_SEMITONES),
            scatter: within(self.scatter, 0.0, 1.0),
            spread: within(self.spread, 0.0, 1.0),
            freeze: self.freeze,
        }
    }
}

/// What the settings come down to.
#[derive(Clone, Copy, Debug)]
struct Shape {
    amount: f32,
    /// Samples back.
    time: f32,
    length: usize,
    density: f32,
    speed: f32,
    scatter: f32,
    spread: f32,
    in_step: f32,
}

impl Shape {
    fn of(settings: GrainsSettings, sample_rate: f32) -> Self {
        let GrainsSettings {
            amount,
            time,
            size,
            density,
            pitch,
            scatter,
            spread,
            freeze,
        } = settings;
        let speed = (pitch / 12.0).exp2();
        let scatter = if freeze {
            scatter.max(LEAST_FROZEN)
        } else {
            scatter
        };
        // The past moves on with the grains, unless it is frozen.
        let past = if freeze { 0.0 } else { 1.0 };
        let apart = scatter * SCATTERED + (speed - past).abs() * size;
        Self {
            amount,
            time: time * sample_rate,
            length: samples(size, sample_rate).max(2),
            // Two grains at the same place already are the whole sound, and more would only make its level uneven.
            density: density.min(2.0) + (density - 2.0).max(0.0) * (1.0 - alike(apart, LOWEST)),
            speed,
            scatter,
            spread,
            in_step: alike(apart, IN_STEP),
        }
    }
}

/// How far a tone is still in step with itself some seconds `apart`, from 1 at the same place down to 0.
fn alike(apart: f32, hertz: f32) -> f32 {
    1.0 / (1.0 + (apart * hertz).powi(2))
}

/// Exact for any length a grain can have.
#[expect(clippy::cast_precision_loss, reason = "far below 2^24")]
fn counted(count: usize) -> f32 {
    count as f32
}

/// From 0 up to 1 in the middle and back. Two that are half a length apart add up to 1.
fn window(part: f32) -> f32 {
    smooth(1.0 - (2.0 * part - 1.0).abs())
}

/// From 0 to 1 without a corner at either end, where a corner would click.
fn smooth(part: f32) -> f32 {
    part * part * (3.0 - 2.0 * part)
}

#[derive(Clone, Copy, Debug, Default)]
struct Grain {
    /// Samples back from the newest one to where it reads.
    back: f64,
    speed: f32,
    age: usize,
    length: usize,
    /// How much of it goes to both sides.
    sides: Frame,
    in_step: f32,
    /// Began far enough back to go on when nothing new is recorded.
    can_freeze: bool,
}

impl Grain {
    fn loud(&self) -> f32 {
        window(counted(self.age) / counted(self.length))
    }
}

/// Grains that sound together.
#[derive(Clone, Copy, Debug, Default)]
struct Sum {
    frame: Frame,
    loud: f32,
    in_step: f32,
    power: f32,
}

impl Sum {
    fn with(self, grain: &Grain, [left, right]: Frame) -> Self {
        let (loud, sides) = (grain.loud(), grain.sides);
        Self {
            frame: [
                self.frame[0] + left * loud * sides[0],
                self.frame[1] + right * loud * sides[1],
            ],
            loud: self.loud + loud,
            in_step: self.in_step + loud * grain.in_step,
            power: self.power + loud * loud,
        }
    }

    /// As loud as the sound was. What is in step adds up like one sound, and the rest like many.
    ///
    /// Worked out from the grains that sound now, so it also holds while their size and density change.
    fn level(self) -> Frame {
        let in_step = self.in_step / self.loud.max(f32::MIN_POSITIVE);
        let power = in_step * self.loud * self.loud + (1.0 - in_step) * self.power;
        let gain = 1.0 / at_least_one(power).sqrt();
        self.frame.map(|x| x * gain)
    }
}

/// Near 1 for a power below 1, so that the gaps between grains stay, and the power itself from there on. It has no
/// corner, where short grains would sound rough, and never falls below the power, so nothing gets louder than it was.
fn at_least_one(power: f32) -> f32 {
    power.max(1.0) - power * power * (1.0 - power).max(0.0)
}

/// The past between two samples, along a curve through the four around it (Catmull and Rom).
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a whole number of samples, and a part of one"
)]
fn curved(past: impl Fn(usize) -> Frame, back: f64) -> Frame {
    let whole = back.floor();
    let between = (back - whole) as f32;
    let place = whole as usize;
    // The newest value is 1 before the next.
    let [newer, a, b, older] = [0, 1, 2, 3].map(|n| past(place + n));
    let curve = |side: usize| {
        let [newer, a, b, older] = [newer, a, b, older].map(|frame| at(frame, side));
        let bend = 2.0 * newer - 5.0 * a + 4.0 * b - older;
        let turn = 3.0 * (a - b) + older - newer;
        a + 0.5 * between * (b - newer + between * (bend + between * turn))
    };
    [curve(0), curve(1)]
}

fn at([left, right]: Frame, side: usize) -> f32 {
    if side == 0 { left } else { right }
}

/// A cloud of grains, and the past they read.
#[derive(Clone, Debug)]
pub struct Grains {
    past: Past<Frame>,
    /// Samples in the past that count. What is older is silence.
    known: usize,
    sample_rate: f32,
    longest: f32,
    pace: Pace,
    settings: GrainsSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    /// Of the grain that began last.
    length: usize,
    slots: Box<[Grain]>,
    /// The first grains are playing, and the others wait.
    playing: usize,
    /// How far it is to the next grain, and how far it has come.
    distance: f64,
    walked: f64,
    seed: u32,
    /// How far recording has faded in.
    recording: f32,
    /// Where that fade leads. It ends before it turns round, or it would leave a corner in the past.
    is_opening: bool,
    /// Samples that were still recorded after it was frozen. No grain plays them.
    late: usize,
}

impl Grains {
    /// Silence, with memory for grains that begin up to `longest` seconds back, a minute at most.
    ///
    /// Even the shortest takes two megabytes at 48 kHz, for high and scattered grains. That lasts up to 4.3 seconds.
    ///
    /// Begin before the sound does. One that is already running begins with a hard edge, which the grains repeat.
    ///
    /// A new one with the same `seed` that is given the same calls gives the same grains. On another kind of computer the
    /// last digits can differ. The sample rate can be 1,000 to 768,000. One outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: GrainsSettings, longest: f32, seed: u32, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let longest = within(longest, 0.0, 60.0);
        // The highest grain begins this far back. A freeze may have to wait for a whole grain, and when it is let go, a
        // low grain that began then falls behind.
        let to_freeze = LONGEST_GRAIN + EDGE;
        let behind = (1.0 - 1.0 / FASTEST) * LONGEST_GRAIN;
        let furthest = longest.max(FASTEST * LONGEST_GRAIN) + SCATTERED + to_freeze + behind;
        let settings = settings.within_reach(longest);
        let wanted = Shape::of(settings, sample_rate);
        Self {
            past: Past::silent(samples(furthest, sample_rate) + 8),
            known: 0,
            sample_rate,
            longest,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            amount: wanted.amount,
            length: wanted.length,
            slots: vec![Grain::default(); MOST_GRAINS].into(),
            playing: 0,
            distance: 0.0,
            walked: 0.0,
            seed,
            recording: 1.0,
            is_opening: true,
            late: 0,
        }
    }

    /// True when grains can begin this many seconds back. For more, they begin as far back as they can.
    #[must_use]
    pub fn reaches(&self, seconds: f32) -> bool {
        (0.0..=self.longest).contains(&seconds)
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead, or
    /// the next sound begins with the old settings. Grains that still play are cut off, and a new one begins. The past
    /// stays, so a longer `time` can bring back what was heard before. Call [`Grains::silence`] too if it should not.
    pub fn jump_to(&mut self, settings: GrainsSettings) {
        self.want(settings);
        self.amount = self.wanted.amount;
        self.begin_again();
    }

    /// Forget all sound, which is as quick as a step. Grains that still play are cut off, so while something is heard,
    /// that clicks. Sound that goes on is recorded with a short fade.
    ///
    /// While frozen, nothing is heard after this until `freeze` is let go.
    ///
    /// Settings still glide. Call `jump_to` too for a fresh start.
    pub fn silence(&mut self) {
        // A wave can be at 0 for a moment.
        let mut last = [1, 2].into_iter().flat_map(|n| self.past.ago(n));
        if last.any(|x| x.abs() > 0.0) {
            self.recording = 0.0;
        }
        self.known = 0;
        self.begin_again();
    }

    fn begin_again(&mut self) {
        self.playing = 0;
        self.distance = 0.0;
        self.walked = 0.0;
    }

    /// Note where these settings lead.
    fn want(&mut self, settings: GrainsSettings) {
        if self.settings == settings {
            return;
        }
        let settings = settings.within_reach(self.longest);
        if self.settings != settings {
            self.settings = settings;
            self.wanted = Shape::of(settings, self.sample_rate);
        }
    }

    /// The next frame.
    pub fn step(&mut self, input: Frame, settings: GrainsSettings) -> Frame {
        self.want(settings);
        self.amount = self.pace.toward(self.amount, self.wanted.amount);
        let input = clean(input);
        let is_recorded = self.record(input);
        self.age(is_recorded);
        let length = self.length.min(self.wanted.length);
        self.walked += f64::from(self.wanted.density / counted(length));
        if self.walked >= self.distance && self.wanted.density > 0.0 {
            self.begin();
        }
        let past = |samples| {
            if samples > self.known {
                [0.0; 2]
            } else {
                self.past.ago(samples)
            }
        };
        let playing = self.slots.iter().take(self.playing);
        let cloud = playing.fold(Sum::default(), |sum, grain| {
            sum.with(grain, curved(past, grain.back))
        });
        mix(input, cloud.level(), self.amount)
    }

    /// True when the frame went into the past. To freeze waits for the grains that would run out of it.
    fn record(&mut self, input: Frame) -> bool {
        let mut playing = self.slots.iter().take(self.playing);
        let is_frozen = self.settings.freeze && playing.all(|grain| grain.can_freeze);
        if self.recording <= 0.0 || self.recording >= 1.0 {
            self.is_opening = !is_frozen;
        }
        let step = 1.0 / (EDGE * self.sample_rate);
        let step = if self.is_opening { step } else { -step };
        self.recording = (self.recording + step).clamp(0.0, 1.0);
        let is_recorded = self.recording > 0.0;
        if is_recorded {
            let loud = smooth(self.recording);
            self.past.append(input.map(|x| heard(x * loud)));
            self.known = (self.known + 1).min(self.past.longest());
        }
        self.late = if self.settings.freeze {
            self.late + usize::from(is_recorded)
        } else {
            0
        };
        is_recorded
    }

    /// Move every grain on, and let go of those that have ended.
    fn age(&mut self, is_recorded: bool) {
        let newer = if is_recorded { 1.0 } else { 0.0 };
        let mut kept = 0;
        for n in 0..self.playing {
            let Some(mut grain) = self.slots.get(n).copied() else {
                break;
            };
            grain.age += 1;
            grain.back += newer - f64::from(grain.speed);
            if grain.age < grain.length
                && let Some(place) = self.slots.get_mut(kept)
            {
                *place = grain;
                kept += 1;
            }
        }
        self.playing = kept;
    }

    /// Longer grains take longer to fade in. So they grow step by step, twice as long after as many as sound at once, and
    /// leave no gap.
    fn next_length(&self) -> usize {
        let Shape {
            length, density, ..
        } = self.wanted;
        if self.playing == 0 {
            return length;
        }
        let longer = counted(self.length) * (1.0 / density.max(1.0)).exp2();
        length.min(samples(longer, 1.0) + 1)
    }

    fn begin(&mut self) {
        let Shape {
            time,
            speed,
            scatter,
            spread,
            in_step,
            ..
        } = self.wanted;
        let length = self.next_length();
        self.length = length;
        let (place, seed) = prng_next(self.seed);
        let (side, seed) = prng_next(seed);
        let (moment, seed) = prng_next(seed);
        self.seed = seed;
        self.walked = (self.walked - self.distance).min(1.0);
        self.distance = 1.0 + f64::from(scatter * (2.0 * moment - 1.0));
        let can_freeze = self.settings.freeze;
        // Where it has to begin so that it never reaches what is not there yet.
        let nearest = if can_freeze {
            speed * counted(length) + 2.0
        } else {
            (speed - 1.0).max(0.0) * counted(length) + 2.0
        };
        let back =
            counted(self.late) + time.max(nearest) + place * scatter * SCATTERED * self.sample_rate;
        let aside = spread * (2.0 * side - 1.0);
        if let Some(waiting) = self.slots.get_mut(self.playing) {
            *waiting = Grain {
                back: f64::from(back.round()),
                speed,
                age: 0,
                length,
                sides: [(1.0 - aside).sqrt(), (1.0 + aside).sqrt()],
                in_step,
                can_freeze,
            };
            self.playing += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{RATE, sharpest_bend};
    use std::f32::consts::TAU;

    /// Only the grains, one like the other.
    const PLAIN: GrainsSettings = GrainsSettings {
        amount: 1.0,
        time: 0.2,
        size: 0.1,
        density: 2.0,
        pitch: 0.0,
        scatter: 0.0,
        spread: 0.0,
        freeze: false,
    };

    fn cloud(settings: GrainsSettings) -> Grains {
        Grains::new(settings, 1.0, 7, RATE)
    }

    fn play(
        grains: &mut Grains,
        settings: GrainsSettings,
        seconds: f32,
        sound: impl Fn(usize) -> f32,
    ) -> Vec<Frame> {
        (0..samples(seconds, RATE))
            .map(|n| grains.step([sound(n); 2], settings))
            .collect()
    }

    #[expect(clippy::cast_possible_truncation, reason = "a part of a turn")]
    fn sine(pitch: f32) -> impl Fn(usize) -> f32 {
        move |n| (f64::from(pitch) * f64::from(counted(n)) / f64::from(RATE)).fract() as f32 * TAU
    }

    fn tone(pitch: f32) -> impl Fn(usize) -> f32 {
        let turn = sine(pitch);
        move |n| 0.3 * turn(n).sin()
    }

    fn noise(n: usize) -> f32 {
        prng_next(u32::try_from(n * 7_919 + 3).expect("a short test")).0 - 0.5
    }

    fn level(frames: &[Frame]) -> f32 {
        let power: f32 = frames.iter().flatten().map(|x| x * x).sum();
        (power / counted(2 * frames.len())).sqrt()
    }

    /// The sharpest bend of a wave. A click is a sharp one.
    fn sharpest(wave: impl Iterator<Item = Frame>) -> f32 {
        let wave: Vec<f32> = wave.map(|frame| frame[0]).collect();
        wave.windows(3)
            .map(|x| (x[2] - 2.0 * x[1] + x[0]).abs())
            .fold(0.0, f32::max)
    }

    #[test]
    fn without_chance_or_pitch_the_grains_put_the_sound_together_again() {
        let heard = play(&mut cloud(PLAIN), PLAIN, 1.0, noise);
        let late = samples(0.2, RATE);
        for (n, frame) in heard.iter().enumerate().skip(late + 4_800) {
            assert!((frame[0] - noise(n - late)).abs() < 2e-3, "{n}");
        }
    }

    #[test]
    fn a_grain_is_as_much_higher_as_pitch_says() {
        for (pitch, time) in [
            (12.0, 0.2),
            (7.0, 0.0),
            (0.3, 0.2),
            (-12.0, 0.2),
            (24.0, 0.0),
        ] {
            // One grain at a time. The second begins when there is sound everywhere it reads.
            let settings = GrainsSettings {
                size: 0.5,
                density: 0.2,
                time,
                pitch,
                ..PLAIN
            };
            let heard = play(&mut cloud(settings), settings, 3.0, tone(440.0));
            let grain = &heard[samples(2.6, RATE)..samples(2.9, RATE)];
            let ups: Vec<f32> = grain
                .windows(2)
                .enumerate()
                .filter(|(_, two)| two[0][0] < 0.0 && two[1][0] >= 0.0)
                .map(|(n, two)| counted(n) - two[0][0] / (two[1][0] - two[0][0]))
                .collect();
            let waves = counted(ups.len() - 1);
            let measured = waves * RATE / (ups[ups.len() - 1] - ups[0]);
            let cents = 1_200.0 * (measured / 440.0).log2() - 100.0 * pitch;
            assert!(cents.abs() < 0.5, "{pitch}: {cents} cents off");
        }
    }

    #[test]
    fn a_grain_lasts_as_long_as_size_says() {
        for size in [0.005, 0.05, 0.5] {
            let settings = GrainsSettings {
                size,
                density: 0.25,
                time: 0.0,
                ..PLAIN
            };
            let heard = play(&mut cloud(settings), settings, 3.9 * size, |_| 1.0);
            // The first and the last value of a grain are 0. The first grain begins before there is any sound.
            let sounding = heard.iter().filter(|frame| frame[0] > 0.0).count();
            assert!(
                sounding.abs_diff(samples(size, RATE)) <= 4,
                "{size}: {sounding}"
            );
            let mut grains = cloud(settings);
            play(&mut grains, settings, size, |_| 1.0);
            assert_eq!(grains.playing, 1, "{size}");
            grains.step([1.0; 2], settings);
            assert_eq!(grains.playing, 0, "{size}");
        }
    }

    /// A few samples long, where a small part more is less than one sample.
    #[test]
    fn grains_soon_grow_to_a_much_longer_size() {
        let short = GrainsSettings {
            size: 0.005,
            density: 16.0,
            scatter: 0.5,
            ..PLAIN
        };
        let long = GrainsSettings { size: 0.5, ..short };
        let mut grains = Grains::new(short, 1.0, 7, 1_000.0);
        for _ in 0..1_000 {
            grains.step([0.0; 2], short);
        }
        for _ in 0..2_000 {
            grains.step([0.0; 2], long);
        }
        assert_eq!(grains.length, 500);
    }

    #[test]
    fn grains_in_step_are_never_louder_than_the_sound_while_size_changes() {
        let mut grains = cloud(PLAIN);
        let heard: Vec<Frame> = (0..240_000)
            .map(|n| {
                let size = if (n / 9_001) % 2 == 0 { 0.3 } else { 0.01 };
                grains.step([1.0; 2], GrainsSettings { size, ..PLAIN })
            })
            .collect();
        let most = heard.iter().flatten().copied().fold(0.0, f32::max);
        assert!((most - 1.0).abs() < 1e-3, "{most}");
    }

    /// More grains at the same place would change nothing.
    #[test]
    fn as_many_grains_sound_at_once_as_density_says() {
        for density in [0.5, 3.0, 16.0] {
            for scatter in [0.0, 1.0] {
                let settings = GrainsSettings {
                    size: 0.02,
                    density,
                    scatter,
                    ..PLAIN
                };
                let mut grains = cloud(settings);
                let frames = samples(20.0, RATE);
                let sum: usize = (0..frames)
                    .map(|_| {
                        grains.step([0.0; 2], settings);
                        grains.playing
                    })
                    .sum();
                let expected = if scatter > 0.0 {
                    density
                } else {
                    density.min(2.0)
                };
                let measured = counted(sum / 100) / counted(frames / 100);
                assert!(
                    (measured / expected - 1.0).abs() < 0.05,
                    "{density}, {scatter}: {measured}"
                );
            }
        }
    }

    /// Decibels above the level of the sound itself.
    fn louder(heard: &[Frame], sound: impl Fn(usize) -> f32) -> f32 {
        let whole: Vec<Frame> = (0..48_000).map(|n| [sound(n); 2]).collect();
        20.0 * (level(heard) / level(&whole)).log10()
    }

    #[test]
    fn the_level_stays_whatever_the_density() {
        for (scatter, pitch) in [
            (0.0, 0.0),
            (0.002, 0.0),
            (0.005, 0.0),
            (0.01, 0.0),
            (0.02, 0.0),
            (0.05, 0.0),
            (0.5, 0.0),
            (1.0, 0.0),
            (0.0, 0.1),
            (0.0, 0.3),
            (0.0, 1.0),
            (0.0, 7.0),
            (0.5, -12.0),
            (0.4, 12.0),
        ] {
            for density in [2.0, 4.0, 16.0] {
                let settings = GrainsSettings {
                    density,
                    pitch,
                    scatter,
                    ..PLAIN
                };
                let heard = play(&mut cloud(settings), settings, 5.0, noise);
                let decibels = louder(&heard[48_000..], noise);
                assert!(
                    (-3.0..1.0).contains(&decibels),
                    "{density}, {scatter}, {pitch}: {decibels} dB"
                );
            }
        }
    }

    #[test]
    fn the_level_stays_at_low_sample_rates() {
        let settings = GrainsSettings {
            size: 0.005,
            density: 16.0,
            ..GrainsSettings::default()
        };
        let settings = GrainsSettings {
            amount: 1.0,
            spread: 0.0,
            ..settings
        };
        for rate in [1_000.0, 4_000.0] {
            let mut grains = Grains::new(settings, 1.0, 7, rate);
            let decibels = louder(&play(&mut grains, settings, 2.0, noise)[48_000..], noise);
            assert!(decibels.abs() < 1.0, "{rate}: {decibels} dB");
        }
    }

    #[test]
    fn the_level_stays_while_size_changes() {
        for (from, to, density) in [(0.5, 0.005, 16.0), (0.01, 0.5, 16.0), (0.01, 0.5, 4.0)] {
            let before = GrainsSettings {
                size: from,
                density,
                scatter: 0.5,
                ..PLAIN
            };
            let mut grains = cloud(before);
            play(&mut grains, before, 2.0, noise);
            let heard = play(
                &mut grains,
                GrainsSettings { size: to, ..before },
                1.0,
                noise,
            );
            for part in heard.chunks(2_400) {
                let decibels = louder(part, noise);
                assert!(
                    decibels.abs() < 2.5,
                    "{from} to {to}, {density}: {decibels} dB"
                );
            }
        }
    }

    #[test]
    fn the_level_stays_while_size_and_density_swing() {
        let mut grains = cloud(PLAIN);
        let swing = tone(2.0);
        let heard: Vec<Frame> = (0..240_000)
            .map(|n| {
                let part = 0.5 + swing(n) / 0.6;
                let settings = GrainsSettings {
                    size: 0.05 + 0.25 * part,
                    density: 4.0 + 12.0 * part,
                    scatter: 0.5,
                    ..PLAIN
                };
                grains.step([noise(n); 2], settings)
            })
            .collect();
        for part in heard[48_000..].chunks(2_400) {
            let decibels = louder(part, noise);
            assert!(decibels.abs() < 2.5, "{decibels} dB");
        }
    }

    #[test]
    fn low_tones_do_not_pile_up_when_the_grains_are_close() {
        for (scatter, pitch) in [
            (0.005, 0.0),
            (0.02, 0.0),
            (0.05, 0.0),
            (0.1, 0.0),
            (0.0, 0.1),
            (0.0, 1.0),
        ] {
            for hertz in [30.0, 55.0] {
                let settings = GrainsSettings {
                    density: 16.0,
                    pitch,
                    scatter,
                    ..PLAIN
                };
                let heard = play(&mut cloud(settings), settings, 5.0, tone(hertz));
                let decibels = louder(&heard[48_000..], tone(hertz));
                assert!(
                    (-1.0..3.0).contains(&decibels),
                    "{hertz}, {scatter}, {pitch}: {decibels} dB"
                );
            }
        }
    }

    #[test]
    fn no_density_is_silence() {
        let settings = GrainsSettings {
            density: 0.0,
            time: 0.0,
            ..PLAIN
        };
        let heard = play(&mut cloud(settings), settings, 1.0, |_| 1.0);
        assert!(heard.iter().all(|frame| *frame == [0.0; 2]));
    }

    #[test]
    fn left_stays_left() {
        let mut grains = cloud(PLAIN);
        let heard: Vec<Frame> = (0..24_000)
            .map(|n| grains.step([noise(n), 0.0], PLAIN))
            .collect();
        assert!(heard.iter().all(|frame| frame[1] == 0.0));
        assert!(level(&heard) > 0.01);
    }

    #[test]
    fn a_grain_with_gaps_around_it_is_no_louder_than_the_sound() {
        let settings = GrainsSettings {
            density: 0.5,
            scatter: 1.0,
            ..PLAIN
        };
        let heard = play(&mut cloud(settings), settings, 0.5, |_| 1.0);
        let most = heard.iter().flatten().copied().fold(0.0, f32::max);
        assert!((most - 1.0).abs() < 1e-3, "{most}");
    }

    #[test]
    fn one_side_is_at_most_as_loud_as_both_were() {
        let settings = GrainsSettings {
            density: 0.5,
            spread: 1.0,
            ..PLAIN
        };
        let heard = play(&mut cloud(settings), settings, 20.0, |_| 1.0);
        let most = heard.iter().flatten().copied().fold(0.0, f32::max);
        assert!((1.3..1.415).contains(&most), "{most}");
    }

    #[test]
    fn scatter_moves_the_grains_and_spread_puts_them_aside() {
        let differ = |settings: GrainsSettings| {
            let heard = play(&mut cloud(settings), settings, 2.0, noise);
            let sides: Vec<Frame> = heard.iter().map(|[a, b]| [a - b; 2]).collect();
            let sum = |side: usize| heard.iter().map(|frame| frame[side].powi(2)).sum::<f32>();
            (level(&sides) / level(&heard), sum(0) / sum(1))
        };
        let scattered = GrainsSettings {
            scatter: 1.0,
            ..PLAIN
        };
        assert_eq!(differ(scattered).0, 0.0);
        let (apart, balance) = differ(GrainsSettings {
            spread: 1.0,
            ..scattered
        });
        assert!(apart > 0.4, "{apart}");
        assert!((0.6..1.7).contains(&balance), "{balance}");
        let plain = play(&mut cloud(PLAIN), PLAIN, 1.0, noise);
        assert!(play(&mut cloud(scattered), scattered, 1.0, noise) != plain);
    }

    #[test]
    fn the_same_seed_gives_the_same_grains() {
        let settings = GrainsSettings::default();
        let heard = |seed| {
            play(
                &mut Grains::new(settings, 1.0, seed, RATE),
                settings,
                1.0,
                noise,
            )
        };
        assert!(heard(1) == heard(1));
        assert!(heard(1) != heard(2));
    }

    #[test]
    fn nothing_clicks_when_a_setting_is_turned() {
        let still = GrainsSettings {
            amount: 0.5,
            time: 0.3,
            density: 4.0,
            ..PLAIN
        };
        for turned in [
            GrainsSettings {
                amount: 1.0,
                ..still
            },
            GrainsSettings { time: 0.1, ..still },
            GrainsSettings {
                size: 0.05,
                ..still
            },
            GrainsSettings {
                density: 16.0,
                ..still
            },
            GrainsSettings {
                pitch: 3.0,
                ..still
            },
            GrainsSettings {
                scatter: 1.0,
                ..still
            },
            GrainsSettings {
                spread: 1.0,
                ..still
            },
            GrainsSettings {
                freeze: true,
                ..still
            },
        ] {
            let mut grains = cloud(still);
            let bend = sharpest_bend(|input, is_turned| {
                grains.step(input, if is_turned { turned } else { still })
            });
            assert!(bend < 3.0, "{turned:?}: {bend}");
        }
    }

    #[test]
    fn nothing_clicks_when_it_is_frozen_and_let_go_again_and_again() {
        for (pitch, time) in [(0.0, 0.0), (3.0, 0.3)] {
            let still = GrainsSettings {
                amount: 1.0,
                time,
                pitch,
                density: 4.0,
                scatter: 0.3,
                ..PLAIN
            };
            let mut grains = cloud(still);
            let mut n = 0_usize;
            let bend = sharpest_bend(|input, is_turned| {
                n += 1;
                let freeze = is_turned && (n / 7_001) % 2 == 0;
                grains.step(input, GrainsSettings { freeze, ..still })
            });
            assert!(bend < 3.0, "{pitch}: {bend}");
        }
    }

    #[test]
    fn frozen_sound_keeps_its_level_without_chance() {
        fn check(density: f32, sound: impl Fn(usize) -> f32) {
            let frozen = GrainsSettings {
                density,
                freeze: true,
                ..PLAIN
            };
            let mut grains = cloud(PLAIN);
            play(&mut grains, PLAIN, 2.0, &sound);
            let heard = play(&mut grains, frozen, 5.0, &sound);
            let decibels = louder(&heard[48_000..], &sound);
            assert!(decibels.abs() < 2.0, "{density}: {decibels} dB");
        }
        for density in [4.0, 16.0] {
            check(density, noise);
            for hertz in [55.0, 110.0, 440.0, 1_000.0] {
                check(density, tone(hertz));
            }
        }
    }

    /// What comes after it was frozen is not heard, though it takes a moment.
    #[test]
    fn it_holds_the_moment_in_which_it_was_frozen() {
        for (time, size, density, scatter) in [
            (0.05, 0.2, 8.0, 0.2),
            (0.0, 0.5, 16.0, 0.0),
            (0.1, 0.5, 4.0, 0.5),
            (0.4, 0.5, 4.0, 0.2),
        ] {
            for pitch in [-12.0, 0.0, 12.0] {
                let open = GrainsSettings {
                    time,
                    size,
                    density,
                    pitch,
                    scatter,
                    ..PLAIN
                };
                let frozen = GrainsSettings {
                    freeze: true,
                    ..open
                };
                let mut grains = cloud(open);
                play(&mut grains, open, 2.5, noise);
                let heard = play(&mut grains, frozen, 4.0, |_| 0.0);
                let decibels = louder(&heard[48_000..], noise);
                assert!(
                    decibels.abs() < 1.5,
                    "{size}, {time}, {pitch}: {decibels} dB"
                );
                // The other way round: only silence was there before.
                let mut grains = cloud(open);
                let heard = play(&mut grains, frozen, 3.0, |n| {
                    if n == 0 { 0.0 } else { noise(n) }
                });
                assert_eq!(level(&heard), 0.0, "{size}, {time}, {pitch}");
            }
        }
    }

    #[test]
    fn frozen_sound_goes_on_without_new_sound() {
        for pitch in [-12.0, 0.0, 12.0] {
            let open = GrainsSettings {
                time: 0.1,
                density: 4.0,
                scatter: 0.5,
                pitch,
                ..PLAIN
            };
            let frozen = GrainsSettings {
                freeze: true,
                ..open
            };
            let mut grains = cloud(open);
            let before = level(&play(&mut grains, open, 2.0, noise)[48_000..]);
            play(&mut grains, frozen, 1.0, noise);
            let past = grains.past.clone();
            let after = play(&mut grains, frozen, 10.0, |_| 0.0);
            for second in after.chunks(48_000) {
                let decibels = 20.0 * (level(second) / before).log10();
                assert!(decibels.abs() < 3.0, "{pitch}: {decibels} dB");
            }
            assert!((1..50_000).all(|n| past.ago(n) == grains.past.ago(n)));
        }
    }

    #[test]
    fn it_jumps_to_settings_without_a_glide() {
        let turned = GrainsSettings {
            amount: 0.7,
            time: 0.1,
            size: 0.05,
            pitch: 5.0,
            ..PLAIN
        };
        let mut grains = cloud(PLAIN);
        play(&mut grains, PLAIN, 0.33, |_| 0.0);
        grains.jump_to(turned);
        assert_eq!(grains.playing, 0);
        assert!(
            play(&mut grains, turned, 1.0, noise) == play(&mut cloud(turned), turned, 1.0, noise)
        );
    }

    /// The jump itself may click. What was recorded around it may not.
    #[test]
    fn a_jump_leaves_no_edge_in_the_past() {
        let open = GrainsSettings {
            time: 0.3,
            density: 2.0,
            ..PLAIN
        };
        let frozen = GrainsSettings {
            freeze: true,
            ..open
        };
        let mut grains = cloud(open);
        // The recording stops and goes on at different places in the wave.
        let after = |start: usize| move |n: usize| tone(220.0)(start + n);
        let mut heard = play(&mut grains, open, 2.0, after(0));
        grains.jump_to(frozen);
        heard.extend(play(&mut grains, frozen, 0.101, after(96_000)));
        grains.jump_to(open);
        heard.extend(play(&mut grains, open, 1.0, after(100_848)));
        let [before, later] = [48_000..96_000, 100_860..heard.len()]
            .map(|part| sharpest(heard[part].iter().copied()));
        let bend = later / before;
        assert!(bend < 3.0, "{bend}");
    }

    #[test]
    fn silence_forgets_what_a_jump_would_bring_back() {
        let far = GrainsSettings { time: 0.8, ..PLAIN };
        let after_a_break = |forget: bool| {
            let mut grains = cloud(PLAIN);
            play(&mut grains, PLAIN, 1.0, noise);
            play(&mut grains, PLAIN, 0.5, |_| 0.0);
            if forget {
                grains.silence();
            }
            grains.jump_to(far);
            (level(&play(&mut grains, far, 0.5, |_| 0.0)), grains)
        };
        assert!(after_a_break(false).0 > 0.1);
        let (forgotten, mut grains) = after_a_break(true);
        assert_eq!(forgotten, 0.0);
        grains.silence();
        assert!(play(&mut grains, far, 2.0, noise) == play(&mut cloud(far), far, 2.0, noise));
    }

    /// To forget may click. What is recorded from then on may not, not even when the wave was just at 0.
    #[test]
    fn silence_leaves_no_edge_in_the_past() {
        for start in [48_001, 48_050] {
            let mut grains = cloud(PLAIN);
            let sound = tone(220.0);
            let mut step = |n| grains.step([sound(n); 2], PLAIN);
            let before = sharpest((0..start).map(&mut step).skip(24_000));
            grains.silence();
            let mut step = |n| grains.step([sound(n); 2], PLAIN);
            let after = sharpest((start..start + 48_000).map(&mut step).skip(10));
            assert!(after / before < 3.0, "{start}: {}", after / before);
        }
    }

    #[test]
    fn a_fast_change_of_freeze_leaves_no_edge_in_the_past() {
        for every in [100, 251, 470, 700] {
            let still = GrainsSettings {
                density: 0.0,
                ..PLAIN
            };
            let mut grains = cloud(still);
            for n in 0..48_000 {
                let freeze = (n / every) % 2 == 1;
                let settings = GrainsSettings { freeze, ..still };
                grains.step([tone(220.0)(n); 2], settings);
            }
            let bend = sharpest((1..40_000).map(|n| grains.past.ago(n)))
                / sharpest((0..48_000).map(|n| [tone(220.0)(n); 2]));
            assert!(bend < 3.0, "{every}: {bend}");
        }
    }

    #[test]
    fn short_grains_do_not_click() {
        // The shortest fade in so fast that they bend the wave by themselves.
        for (size, most) in [(0.005, 9.0), (0.01, 3.5), (0.02, 3.0)] {
            for density in [1.0, 2.0, 4.0, 16.0] {
                let settings = GrainsSettings {
                    size,
                    density,
                    scatter: 1.0,
                    ..PLAIN
                };
                let heard = play(&mut cloud(settings), settings, 5.0, tone(220.0));
                let bend = sharpest(heard[48_000..].iter().copied())
                    / sharpest((0..48_000).map(|n| [tone(220.0)(n); 2]));
                assert!(bend < most, "{size}, {density}: {bend}");
            }
        }
    }

    #[test]
    fn it_reaches_as_far_as_it_was_made_for() {
        let grains = cloud(PLAIN);
        assert!(grains.reaches(0.0) && grains.reaches(1.0));
        assert!(!grains.reaches(1.01) && !grains.reaches(-0.1) && !grains.reaches(f32::NAN));
    }

    #[test]
    fn sound_too_soft_to_matter_is_not_recorded() {
        let mut grains = cloud(PLAIN);
        grains.step([1e-20, 0.5], PLAIN);
        assert_eq!(grains.past.ago(1), [0.0, 0.5]);
    }

    #[test]
    fn turned_on_every_sample_it_does_not_click() {
        let turned = |n: usize| {
            let x = counted(n % 97) / 97.0;
            GrainsSettings {
                amount: 0.5,
                time: 0.1 + 0.3 * x,
                size: 0.1 + 0.2 * x,
                density: 2.0 + 8.0 * x,
                pitch: 3.0 * x,
                scatter: x,
                spread: x,
                freeze: (n / 5_003) % 2 == 1,
            }
        };
        for rate in [8_000.0, RATE, 192_000.0] {
            let mut grains = Grains::new(turned(0), 1.0, 7, rate);
            let mut n = 0;
            let bend = sharpest_bend(|input, is_turned| {
                n += usize::from(is_turned);
                grains.step(input, turned(n))
            });
            assert!(bend < 4.0, "{bend} at {rate}");
        }
    }

    #[test]
    fn no_sound_is_too_loud_to_recover_from() {
        let settings = GrainsSettings {
            density: 16.0,
            pitch: 7.0,
            ..GrainsSettings::default()
        };
        let mut grains = cloud(settings);
        for _ in 0..20_000 {
            let frame = grains.step([f32::MAX; 2], settings);
            assert!(frame.iter().all(|x| x.is_finite()));
        }
        let after = play(&mut grains, settings, 3.0, |_| 0.0);
        assert!(after.iter().flatten().all(|x| x.is_finite()));
        assert_eq!(after.last(), Some(&[0.0; 2]));
    }

    /// They would be worked out again on every sample if they were compared as they came.
    #[test]
    fn settings_that_are_no_numbers_are_kept_as_numbers() {
        let wild = GrainsSettings {
            amount: f32::NAN,
            time: f32::NAN,
            size: f32::NAN,
            density: f32::NAN,
            pitch: f32::NAN,
            scatter: f32::NAN,
            spread: f32::NAN,
            freeze: false,
        };
        let made = Grains::new(wild, 1.0, 7, RATE).settings;
        let mut grains = cloud(PLAIN);
        grains.step([0.0; 2], wild);
        assert_eq!(
            (made, grains.settings),
            (wild.within_reach(1.0), wild.within_reach(1.0))
        );
        assert_eq!(made, made);
    }

    #[test]
    fn values_that_are_no_numbers_do_no_harm() {
        for wild in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, -1.0, 1e30] {
            for freeze in [false, true] {
                let settings = GrainsSettings {
                    amount: wild,
                    time: wild,
                    size: wild,
                    density: wild,
                    pitch: wild,
                    scatter: wild,
                    spread: wild,
                    freeze,
                };
                let mut grains = Grains::new(settings, wild.min(1.0), 7, wild.min(RATE));
                for input in [f32::NAN, f32::INFINITY, 0.1].repeat(20_000) {
                    let frame = grains.step([input; 2], settings);
                    assert!(frame.iter().all(|x| x.abs() < 10.0), "{wild}: {frame:?}");
                }
            }
        }
    }

    /// The newest value is at 1, and the edge of what is frozen is quieter than the rest.
    #[test]
    fn it_never_reads_what_is_not_there_yet() {
        // With many short grains, chance also moves some by nothing.
        for (rate, size) in [(RATE, 0.5), (1_000.0, 0.005)] {
            for pitch in [-24.0, 0.0, 24.0] {
                for freeze in [false, true] {
                    let settings = GrainsSettings {
                        time: 0.0,
                        size,
                        density: 16.0,
                        pitch,
                        freeze,
                        ..PLAIN
                    };
                    // No further back than it has to be, the chance there is while frozen, and what a low one falls behind.
                    let reach = (pitch / 12.0).exp2() * size + LEAST_FROZEN * SCATTERED;
                    let furthest = f64::from((reach + 2.0 * EDGE).max(size) * rate + 3.0);
                    let mut grains = Grains::new(settings, 1.0, 7, rate);
                    for n in 0..96_000 {
                        grains.step([0.0; 2], settings);
                        let nearest = 1.0 + f64::from(counted(grains.late));
                        let mut playing = grains.slots.iter().take(grains.playing);
                        assert!(
                            playing.all(|grain| (nearest..furthest).contains(&grain.back)),
                            "{rate}, {pitch}, {freeze}, {n}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn it_never_looks_further_back_than_it_has_memory_for() {
        for pitch in [-24.0, 24.0] {
            for freeze in [false, true] {
                let settings = GrainsSettings {
                    time: 9.0,
                    size: 0.5,
                    density: 16.0,
                    scatter: 1.0,
                    pitch,
                    freeze,
                    ..PLAIN
                };
                let mut grains = Grains::new(settings, 3.0, 7, RATE);
                let longest = f64::from(counted(grains.past.longest()));
                for _ in 0..96_000 {
                    grains.step([0.0; 2], settings);
                    let playing = grains.slots.iter().take(grains.playing);
                    assert!(
                        playing
                            .into_iter()
                            .all(|grain| (1.0..longest - 3.0).contains(&grain.back))
                    );
                }
            }
        }
    }

    /// Low grains fall behind, also those that had to begin before what came after the freeze.
    #[test]
    fn a_short_freeze_does_not_run_out_of_memory() {
        let rate = 8_000.0;
        let open = GrainsSettings {
            time: 60.0,
            size: 0.5,
            density: 16.0,
            scatter: 1.0,
            pitch: -24.0,
            ..PLAIN
        };
        let made = |longest| Grains::new(open, longest, 7, rate);
        let memory = |longest| made(longest).past.longest();
        // The most seconds that still fit in the same memory.
        let longest = (0..9_999)
            .map(|n: u16| 2.0 + f32::from(n) / 1_000.0)
            .take_while(|longest| memory(*longest) == memory(2.0))
            .last()
            .expect("the first one fits");
        let mut grains = made(longest);
        let mut furthest = 0.0_f64;
        for n in 0..4_000_000 {
            // Held for 0.4 to 0.55 seconds.
            let (cycle, moment) = (n / 9_001, n % 9_001);
            let freeze = moment < 3_200 + (cycle * 37) % 1_200;
            grains.step([0.0; 2], GrainsSettings { freeze, ..open });
            let playing = grains.slots.iter().take(grains.playing);
            furthest = playing.fold(furthest, |most, grain| most.max(grain.back));
        }
        let over = furthest + 3.0 - f64::from(counted(memory(longest)));
        assert!(over <= 0.0, "{over} samples too far at {longest} seconds");
    }

    #[test]
    fn in_the_end_it_is_silent() {
        let settings = GrainsSettings::default();
        let mut grains = cloud(settings);
        play(&mut grains, settings, 1.0, noise);
        let heard = play(&mut grains, settings, 2.0, |_| 0.0);
        assert!(heard[48_000..].iter().all(|frame| *frame == [0.0; 2]));
    }
}
