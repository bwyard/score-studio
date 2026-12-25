//! Settings that move by themselves: each one is a function of the time in the bar.

use crate::convert::{exact, narrow, whole};
use prime_osc::{lfo_sawtooth, lfo_sine, lfo_square, lfo_triangle};
use score_plan::{MovementPlan, MovementSetting, MovementSource, WaveShape};

/// The furthest a pitch or filter moves, in octaves.
const MOST_OCTAVES: f32 = 20.0;
/// Beyond this many turns in a bar an `f32` cannot tell one from the next.
const MOST_TURNS: f32 = 100_000.0;

/// Samples between the moments where movement is worked out. In between it goes in a straight line, which nobody can
/// hear in a third of a millisecond, and costs far less.
const STRIDE: u8 = 16;

/// A moment in a bar.
#[derive(Clone, Copy, Debug)]
pub struct Moment {
    /// How much of the bar has passed, from 0 to 1.
    pub progress: f32,
    /// How often the bar was played before this time, because the next one was late.
    pub repeats: u32,
    /// How much of the bar one sample is.
    pub sample: f64,
}

impl Moment {
    /// What goes up or down over the bar stays where it got to when the bar repeats.
    pub fn once(self) -> f32 {
        if self.repeats > 0 { 1.0 } else { self.progress }
    }

    fn after(self, samples: u8) -> Self {
        Self {
            progress: self.progress + narrow(self.sample) * f32::from(samples),
            ..self
        }
    }
}

/// Where the moving settings of a track are at one moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Motion {
    /// Multiplies the level.
    pub level: f32,
    /// Added to the place between left and right.
    pub pan: f32,
    /// Multiplies the frequency of notes.
    pub pitch: f32,
    /// Multiplies the frequency of the filter.
    pub filter: f32,
    /// Multiplies the resonance of the filter, in decibels.
    pub resonance: f32,
    /// Multiplies how far one sine bends another.
    pub index: f32,
    /// Multiplies how far oscillators are out of tune.
    pub detune: f32,
    /// Multiplies how hard a drum is pressed.
    pub drive: f32,
    /// How much of a bar one sample is, for a sound that follows the tempo.
    pub tempo: f64,
}

impl Motion {
    pub const STILL: Self = Self {
        level: 1.0,
        pan: 0.0,
        pitch: 1.0,
        filter: 1.0,
        resonance: 1.0,
        index: 1.0,
        detune: 1.0,
        drive: 1.0,
        tempo: 0.0,
    };

    pub fn at(movements: &[Movement], moment: Moment) -> Self {
        movements.iter().fold(Self::STILL, |motion, movement| {
            let value = movement.at(moment);
            match movement.setting {
                MovementSetting::Level => Self {
                    level: motion.level * value,
                    ..motion
                },
                MovementSetting::Pan => Self {
                    pan: motion.pan + value,
                    ..motion
                },
                MovementSetting::Pitch => Self {
                    pitch: within(motion.pitch * ratio(value / 12.0)),
                    ..motion
                },
                MovementSetting::Filter => Self {
                    filter: within(motion.filter * ratio(value)),
                    ..motion
                },
                MovementSetting::Resonance => Self {
                    resonance: motion.resonance * value,
                    ..motion
                },
                MovementSetting::Index => Self {
                    index: motion.index * value,
                    ..motion
                },
                MovementSetting::Detune => Self {
                    detune: motion.detune * value,
                    ..motion
                },
                MovementSetting::Drive => Self {
                    drive: motion.drive * value,
                    ..motion
                },
            }
        })
    }
}

/// The movement of a track, worked out now and then.
#[derive(Clone, Copy, Debug)]
pub struct Moving {
    pub now: Motion,
    step: Motion,
    samples_left: u8,
    /// Whether it was heard before, so that it has somewhere to come from.
    has_begun: bool,
}

impl Moving {
    pub const STILL: Self = Self {
        now: Motion::STILL,
        step: Motion {
            level: 0.0,
            pan: 0.0,
            pitch: 0.0,
            filter: 0.0,
            resonance: 0.0,
            index: 0.0,
            detune: 0.0,
            drive: 0.0,
            tempo: 0.0,
        },
        samples_left: 0,
        has_begun: false,
    };

    /// Exactly where it is at a moment, whatever came before.
    pub fn starting(movements: &[Movement], moment: Moment) -> Self {
        if movements.is_empty() {
            return Self {
                has_begun: true,
                ..Self::STILL
            };
        }
        let now = Motion::at(movements, moment);
        let next = Motion::at(movements, moment.after(STRIDE));
        let part = |now: f32, next: f32| (next - now) / f32::from(STRIDE);
        Self {
            now,
            step: Motion {
                level: part(now.level, next.level),
                pan: part(now.pan, next.pan),
                pitch: part(now.pitch, next.pitch),
                filter: part(now.filter, next.filter),
                resonance: part(now.resonance, next.resonance),
                index: part(now.index, next.index),
                detune: part(now.detune, next.detune),
                drive: part(now.drive, next.drive),
                tempo: 0.0,
            },
            samples_left: STRIDE,
            has_begun: true,
        }
    }

    /// Where it goes from here. Settings that change how loud a note is go no faster than `most` for each sample, or
    /// a square wave and a new bar would click.
    fn onwards(self, movements: &[Movement], moment: Moment, most: f32) -> Self {
        let aim = Self::starting(movements, moment);
        if !self.has_begun || (movements.is_empty() && self.now == Motion::STILL) {
            return aim;
        }
        let strides = f32::from(STRIDE);
        let slow = |was: f32, step: f32, now: f32, next: f32| {
            let was = was + step;
            let step = (now + next * strides - was) / strides;
            (was, step.clamp(-most, most))
        };
        let (last, by, now, next) = (self.now, self.step, aim.now, aim.step);
        let resonance = slow(last.resonance, by.resonance, now.resonance, next.resonance);
        let index = slow(last.index, by.index, now.index, next.index);
        let detune = slow(last.detune, by.detune, now.detune, next.detune);
        let drive = slow(last.drive, by.drive, now.drive, next.drive);
        Self {
            now: Motion {
                resonance: resonance.0,
                index: index.0,
                detune: detune.0,
                drive: drive.0,
                ..now
            },
            step: Motion {
                resonance: resonance.1,
                index: index.1,
                detune: detune.1,
                drive: drive.1,
                ..next
            },
            samples_left: STRIDE,
            has_begun: true,
        }
    }

    /// Work it out afresh at the next sample, because the movements are other ones.
    pub fn renewed(self) -> Self {
        Self {
            samples_left: 0,
            ..self
        }
    }

    pub fn step(self, movements: &[Movement], moment: Moment, most: f32) -> Self {
        if self.samples_left <= 1 {
            return self.onwards(movements, moment, most);
        }
        let Self { now, step, .. } = self;
        Self {
            now: Motion {
                level: now.level + step.level,
                pan: now.pan + step.pan,
                pitch: now.pitch + step.pitch,
                filter: now.filter + step.filter,
                resonance: now.resonance + step.resonance,
                index: now.index + step.index,
                detune: now.detune + step.detune,
                drive: now.drive + step.drive,
                ..now
            },
            samples_left: self.samples_left - 1,
            ..self
        }
    }
}

/// Many movements together go no further than one.
fn within(times: f32) -> f32 {
    times.clamp(ratio(-MOST_OCTAVES), ratio(MOST_OCTAVES))
}

/// How many times higher a number of octaves is.
pub fn ratio(octaves: f32) -> f32 {
    octaves.clamp(-MOST_OCTAVES, MOST_OCTAVES).exp2()
}

/// One setting that moves, for one bar.
#[derive(Clone, Debug)]
pub struct Movement {
    setting: MovementSetting,
    low: f32,
    high: f32,
    source: Source,
}

#[derive(Clone, Debug)]
enum Source {
    Wave {
        shape: fn(f32) -> f32,
        phase: f32,
        turns: f32,
    },
    Curve(Box<[f32]>),
}

impl Movement {
    pub fn read(plan: &MovementPlan) -> Self {
        let range = match plan.setting {
            // A level below 0 would turn the sound upside down.
            MovementSetting::Level
            | MovementSetting::Resonance
            | MovementSetting::Index
            | MovementSetting::Detune
            | MovementSetting::Drive => 0.0..=4.0,
            MovementSetting::Pan => -2.0..=2.0,
            MovementSetting::Pitch => -240.0..=240.0,
            MovementSetting::Filter => -20.0..=20.0,
        };
        let within = |value: f64| narrow(value).clamp(*range.start(), *range.end());
        Self {
            setting: plan.setting,
            low: within(plan.low),
            high: within(plan.high),
            source: match &plan.source {
                MovementSource::Wave(wave) => Source::Wave {
                    shape: match wave.shape {
                        WaveShape::Sine => lfo_sine,
                        WaveShape::Triangle => lfo_triangle,
                        WaveShape::Square => |phase| lfo_square(phase, 0.5),
                        WaveShape::Sawtooth => lfo_sawtooth,
                    },
                    phase: narrow(wave.phase),
                    turns: narrow(wave.turns).clamp(0.0, MOST_TURNS),
                },
                MovementSource::Curve(curve) => {
                    Source::Curve(curve.points.iter().map(|point| narrow(*point)).collect())
                }
            },
        }
    }

    fn at(&self, moment: Moment) -> f32 {
        let height = match &self.source {
            Source::Wave {
                shape,
                phase,
                turns,
            } => {
                let bars = f64::from(moment.repeats) + f64::from(moment.progress);
                let turn = f64::from(*phase) + f64::from(*turns) * bars;
                f32::midpoint(shape(narrow(turn.fract())), 1.0)
            }
            Source::Curve(points) => between(points, moment.once()),
        };
        self.low + (self.high - self.low) * height
    }
}

/// The height of a curve on the straight line between two of its points.
fn between(points: &[f32], progress: f32) -> f32 {
    let lines = points.len().saturating_sub(1);
    let place = f64::from(progress.clamp(0.0, 1.0)) * exact(lines as u64);
    let first = (whole(place) as usize).min(lines.saturating_sub(1));
    let part = narrow(place - exact(first as u64));
    let point = |place: usize| points.get(place).copied().unwrap_or_default();
    point(first) + (point(first + 1) - point(first)) * part
}

#[cfg(test)]
mod tests {
    use super::*;

    const BAR: u16 = 1_000;

    fn moment(sample: u16) -> Moment {
        Moment {
            progress: f32::from(sample) / f32::from(BAR),
            repeats: 0,
            sample: 1.0 / f64::from(BAR),
        }
    }

    fn rising(low: f32, high: f32) -> [Movement; 8] {
        [
            MovementSetting::Level,
            MovementSetting::Pan,
            MovementSetting::Pitch,
            MovementSetting::Filter,
            MovementSetting::Resonance,
            MovementSetting::Index,
            MovementSetting::Detune,
            MovementSetting::Drive,
        ]
        .map(|setting| Movement {
            setting,
            low,
            high,
            source: Source::Curve([0.0, 1.0].into()),
        })
    }

    fn assert_near(motion: Motion, expected: Motion) {
        let values = |motion: Motion| {
            [
                motion.level,
                motion.pan,
                motion.pitch,
                motion.filter,
                motion.resonance,
                motion.index,
                motion.detune,
                motion.drive,
            ]
        };
        for (value, expected) in values(motion).into_iter().zip(values(expected)) {
            assert!(
                (value - expected).abs() < 1e-3,
                "{motion:?}, not {expected:?}"
            );
        }
    }

    #[test]
    fn every_setting_follows_its_movement_between_the_moments_that_are_worked_out() {
        let movements = rising(0.0, 1.0);
        let start = Moving::starting(&movements, moment(0));
        (1..BAR - u16::from(STRIDE)).fold(start, |moving, sample| {
            let moving = moving.step(&movements, moment(sample), 1.0);
            assert_near(moving.now, Motion::at(&movements, moment(sample)));
            moving
        });
    }

    #[test]
    fn a_new_bar_is_followed_from_its_first_sample() {
        let old = Moving::starting(&rising(0.0, 1.0), moment(0));
        let next = rising(0.5, 0.7);
        let there = Motion::at(&next, moment(0));
        let moving = old.renewed().step(&next, moment(0), 1.0);
        let kept = |motion: Motion| Motion {
            resonance: 0.0,
            index: 0.0,
            detune: 0.0,
            drive: 0.0,
            ..motion
        };
        assert_near(kept(moving.now), kept(there));
        // A track that was not there before has nowhere to come from.
        let new = Moving::STILL.renewed().step(&next, moment(0), 1.0);
        assert_near(new.now, there);
    }

    #[test]
    fn what_changes_the_loudness_goes_no_faster_than_it_may_and_arrives() {
        let most = 0.01;
        let low = rising(0.2, 0.2);
        let start = Moving::STILL.step(&[], moment(0), most);
        let went = |start: Moving, movements: &[Movement]| {
            (1..300).fold((start, 0.0_f32), |(moving, fastest), sample| {
                let next = moving.step(movements, moment(sample), most);
                let by = [
                    next.now.resonance - moving.now.resonance,
                    next.now.index - moving.now.index,
                    next.now.detune - moving.now.detune,
                    next.now.drive - moving.now.drive,
                ];
                (next, by.iter().fold(fastest, |all, by| all.max(by.abs())))
            })
        };
        let (down, fastest) = went(start, &low);
        assert!((fastest - most).abs() < 1e-5, "{fastest}");
        assert_near(down.now, Motion::at(&low, moment(299)));
        let (up, fastest) = went(down.renewed(), &[]);
        assert!((fastest - most).abs() < 1e-5, "{fastest}");
        assert_near(up.now, Motion::STILL);
    }
}
