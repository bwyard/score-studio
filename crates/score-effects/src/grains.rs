//! Short overlapping pieces of what was just heard.
//!
//! The idea is Dennis Gabor's ("Acoustical quanta and the theory of hearing", 1947). A grain fades in and out while it
//! reads the past at a speed of its own, so it can change the pitch without the pace. Each one keeps the settings it
//! began with, which is why turning them does not click.

use crate::glide::Pace;
use crate::{Frame, Past, clean, mix, playable, samples, within};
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
/// Mean square of the window.
const WINDOW_POWER: f32 = 13.0 / 35.0;
/// Hertz up to which grains that are almost at the same place still add up in step.
const IN_STEP: f32 = 300.0;

/// How the grains sound. A value out of its range counts as the nearest one within it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GrainsSettings {
    /// How much is heard of the grains, from 0 to 1. At 1 the sound itself is gone.
    pub amount: f32,
    /// Seconds back to where a grain begins to read. High ones begin further back when they would overtake the present.
    pub time: f32,
    /// Seconds that a grain lasts, from 0.005 to 0.5.
    pub size: f32,
    /// How many grains sound at once on average, up to 16. Below 2 there are gaps.
    pub density: f32,
    /// Semitones up or down, at most 24.
    pub pitch: f32,
    /// How much chance decides when a grain begins and where it reads, from 0 to 1.
    pub scatter: f32,
    /// How far chance moves a grain to one side, from 0 to 1.
    pub spread: f32,
    /// Keeps the past as it is, and plays on from it.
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
    /// Part of the way to the next grain that one sample is.
    hurry: f64,
    speed: f32,
    scatter: f32,
    spread: f32,
    gain: f32,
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
            ..
        } = settings;
        let speed = (pitch / 12.0).exp2();
        let length = samples(size, sample_rate).max(2);
        Self {
            amount,
            time: time * sample_rate,
            length,
            hurry: f64::from(density) / f64::from(counted(length)),
            speed,
            scatter,
            spread,
            gain: gain(density, scatter * SCATTERED + (speed - 1.0).abs() * size),
        }
    }
}

/// Keeps the level where it is, whatever the density.
///
/// Grains of the same place add up like one sound, and those that are `apart` by some seconds like many.
fn gain(density: f32, apart: f32) -> f32 {
    let in_step = 1.0 / (1.0 + (apart * IN_STEP).powi(2));
    let together = (density / 2.0).powi(2);
    let power = in_step * together + (1.0 - in_step) * density * WINDOW_POWER;
    // A few grains with gaps between them are not made louder than the sound was.
    1.0 / power.max(1.0).sqrt()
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
    /// How loud it is on both sides.
    sides: Frame,
    /// Began far enough back to go on when nothing new is recorded.
    can_freeze: bool,
}

impl Grain {
    fn read(&self, past: &Past<Frame>) -> Frame {
        let loud = window(counted(self.age) / counted(self.length));
        let [left, right] = curved(past, self.back);
        [left * loud * self.sides[0], right * loud * self.sides[1]]
    }
}

/// The past between two samples, along a curve through the four around it (Catmull and Rom).
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a whole number of samples, and a part of one"
)]
fn curved(past: &Past<Frame>, back: f64) -> Frame {
    let whole = back.floor();
    let between = (back - whole) as f32;
    let place = whole as usize;
    // The newest value is 1 before the next.
    let [newer, a, b, older] = [0, 1, 2, 3].map(|n| past.ago(place + n));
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
    sample_rate: f32,
    longest: f32,
    pace: Pace,
    settings: GrainsSettings,
    /// Where the settings lead.
    wanted: Shape,
    amount: f32,
    slots: Box<[Grain]>,
    /// The first grains are playing, and the others wait.
    playing: usize,
    /// How far it is to the next grain, and how far it has come.
    distance: f64,
    walked: f64,
    seed: u32,
    /// How far recording has faded in.
    recording: f32,
}

impl Grains {
    /// Silence, with memory for grains that begin up to `longest` seconds back, a minute at most.
    ///
    /// The same `seed`, sound and settings always give the same grains. The sample rate can be 1,000 to 768,000. One
    /// outside counts as the nearest of those.
    #[must_use]
    pub fn new(settings: GrainsSettings, longest: f32, seed: u32, sample_rate: f32) -> Self {
        let sample_rate = playable(sample_rate);
        let longest = within(longest, 0.0, 60.0);
        // The highest grain begins this far back, and a low one falls behind by less than its length.
        let furthest = longest.max(FASTEST * LONGEST_GRAIN + EDGE) + SCATTERED + LONGEST_GRAIN;
        let settings = settings.within_reach(longest);
        let wanted = Shape::of(settings, sample_rate);
        Self {
            past: Past::silent(samples(furthest, sample_rate) + 8),
            sample_rate,
            longest,
            pace: Pace::at(sample_rate),
            settings,
            wanted,
            amount: wanted.amount,
            slots: vec![Grain::default(); MOST_GRAINS].into(),
            playing: 0,
            distance: 0.0,
            walked: 0.0,
            seed,
            recording: 1.0,
        }
    }

    /// Take these settings at once, without gliding. While something is heard, that clicks.
    ///
    /// Settings only glide while `step` is called. A program that stops calling it during silence calls this instead, or
    /// the next sound begins with the old settings. Grains that still play are cut off, and a new one begins.
    pub fn jump_to(&mut self, settings: GrainsSettings) {
        self.want(settings);
        self.amount = self.wanted.amount;
        self.recording = if settings.freeze { 0.0 } else { 1.0 };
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
        self.walked += self.wanted.hurry;
        if self.walked >= self.distance && self.wanted.hurry > 0.0 {
            self.begin();
        }
        let playing = self.slots.iter().take(self.playing);
        let cloud = playing.fold([0.0; 2], |[left, right], grain| {
            let [a, b] = grain.read(&self.past);
            [left + a, right + b]
        });
        mix(input, cloud, self.amount)
    }

    /// True when the frame went into the past. To freeze waits for the grains that would run out of it.
    fn record(&mut self, input: Frame) -> bool {
        let mut playing = self.slots.iter().take(self.playing);
        let is_frozen = self.settings.freeze && playing.all(|grain| grain.can_freeze);
        let step = 1.0 / (EDGE * self.sample_rate);
        self.recording = if is_frozen {
            (self.recording - step).max(0.0)
        } else {
            (self.recording + step).min(1.0)
        };
        let is_recorded = self.recording > 0.0;
        if is_recorded {
            let loud = smooth(self.recording);
            self.past.append(input.map(|x| x * loud));
        }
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

    fn begin(&mut self) {
        let Shape {
            time,
            length,
            speed,
            scatter,
            spread,
            gain,
            ..
        } = self.wanted;
        let (place, seed) = prng_next(self.seed);
        let (side, seed) = prng_next(seed);
        let (moment, seed) = prng_next(seed);
        self.seed = seed;
        self.walked = (self.walked - self.distance).min(1.0);
        self.distance = 1.0 + f64::from(scatter * (2.0 * moment - 1.0));
        let can_freeze = self.settings.freeze;
        // Where it has to begin so that it never reaches what is not there yet.
        let nearest = if can_freeze {
            speed * counted(length) + EDGE * self.sample_rate + 2.0
        } else {
            (speed - 1.0).max(0.0) * counted(length) + 2.0
        };
        let back = time.max(nearest) + place * scatter * SCATTERED * self.sample_rate;
        let aside = spread * (2.0 * side - 1.0);
        if let Some(waiting) = self.slots.get_mut(self.playing) {
            *waiting = Grain {
                back: f64::from(back.round()),
                speed,
                age: 0,
                length,
                sides: [(1.0 - aside).sqrt() * gain, (1.0 + aside).sqrt() * gain],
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
        }
    }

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
                let measured = counted(sum / 100) / counted(frames / 100);
                assert!(
                    (measured / density - 1.0).abs() < 0.05,
                    "{density}, {scatter}: {measured}"
                );
            }
        }
    }

    #[test]
    fn the_level_stays_whatever_the_density() {
        let whole = level(&(0..48_000).map(|n| [noise(n); 2]).collect::<Vec<_>>());
        for (scatter, pitch) in [
            (0.0, 0.0),
            (0.05, 0.0),
            (0.5, 0.0),
            (1.0, 0.0),
            (0.0, 7.0),
            (0.5, -12.0),
            // As far apart by chance as by pitch.
            (0.4, 12.0),
        ] {
            for density in [2.0, 4.0, 8.0, 16.0] {
                let settings = GrainsSettings {
                    density,
                    pitch,
                    scatter,
                    ..PLAIN
                };
                let heard = play(&mut cloud(settings), settings, 5.0, noise);
                let decibels = 20.0 * (level(&heard[48_000..]) / whole).log10();
                assert!(
                    decibels.abs() < 2.5,
                    "{density}, {scatter}, {pitch}: {decibels} dB"
                );
            }
        }
    }

    #[test]
    fn low_tones_do_not_pile_up_when_the_grains_are_close() {
        for (scatter, pitch) in [(0.02, 0.0), (0.0, 0.1)] {
            let settings = GrainsSettings {
                density: 16.0,
                pitch,
                scatter,
                ..PLAIN
            };
            let heard = play(&mut cloud(settings), settings, 5.0, tone(55.0));
            let decibels = 20.0 * (level(&heard[48_000..]) / (0.3 / 2.0_f32.sqrt())).log10();
            assert!(decibels.abs() < 4.0, "{scatter}, {pitch}: {decibels} dB");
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
            pitch: 5.0,
            scatter: 0.4,
            spread: 0.8,
            ..PLAIN
        };
        let mut grains = cloud(PLAIN);
        grains.jump_to(turned);
        assert!(
            play(&mut grains, turned, 1.0, noise) == play(&mut cloud(turned), turned, 1.0, noise)
        );
        grains.jump_to(PLAIN);
        assert_eq!(
            (grains.playing, grains.amount, grains.recording),
            (0, 1.0, 1.0)
        );
        grains.jump_to(GrainsSettings {
            freeze: true,
            ..PLAIN
        });
        let past = grains.past.ago(1);
        grains.step([9.0; 2], grains.settings);
        assert_eq!(grains.past.ago(1), past);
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
        for pitch in [-24.0, 0.0, 24.0] {
            for (freeze, nearest) in [(false, 1.0), (true, f64::from(EDGE * RATE) + 1.0)] {
                let settings = GrainsSettings {
                    time: 0.0,
                    size: 0.5,
                    density: 16.0,
                    pitch,
                    freeze,
                    ..PLAIN
                };
                // No further back than it has to be, and what it falls behind while the edge is recorded.
                let furthest =
                    f64::from((pitch / 12.0).exp2() * 24_000.0 + 2.0 * EDGE * RATE + 3.0)
                        .max(24_000.0);
                let mut grains = cloud(settings);
                for n in 0..96_000 {
                    grains.step([0.0; 2], settings);
                    let mut playing = grains.slots.iter().take(grains.playing);
                    assert!(
                        n < 480 || playing.all(|grain| (nearest..furthest).contains(&grain.back)),
                        "{pitch}, {freeze}"
                    );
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

    #[test]
    fn in_the_end_it_is_silent() {
        let settings = GrainsSettings::default();
        let mut grains = cloud(settings);
        play(&mut grains, settings, 1.0, noise);
        let heard = play(&mut grains, settings, 2.0, |_| 0.0);
        assert!(heard[48_000..].iter().all(|frame| *frame == [0.0; 2]));
    }
}
