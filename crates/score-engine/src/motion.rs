//! Settings that move by themselves: each one is a function of the time in the bar.

use crate::convert::{exact, narrow, whole};
use prime_osc::{lfo_sawtooth, lfo_sine, lfo_square, lfo_triangle};
use score_plan::{MovementPlan, MovementSetting, MovementSource, WaveShape};

/// The furthest a pitch or filter moves, in octaves.
const MOST_OCTAVES: f32 = 20.0;
/// Beyond this many turns in a bar an `f32` cannot tell one from the next.
const MOST_TURNS: f32 = 100_000.0;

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
}

impl Motion {
    pub const STILL: Self = Self {
        level: 1.0,
        pan: 0.0,
        pitch: 1.0,
        filter: 1.0,
    };

    /// `progress` is how much of the bar has passed, from 0 to 1.
    pub fn at(movements: &[Movement], progress: f32) -> Self {
        movements.iter().fold(Self::STILL, |motion, movement| {
            let value = movement.at(progress);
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
                    pitch: motion.pitch * ratio(value / 12.0),
                    ..motion
                },
                MovementSetting::Filter => Self {
                    filter: motion.filter * ratio(value),
                    ..motion
                },
            }
        })
    }
}

fn ratio(octaves: f32) -> f32 {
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
            MovementSetting::Level => 0.0..=4.0,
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

    fn at(&self, progress: f32) -> f32 {
        let height = match &self.source {
            Source::Wave {
                shape,
                phase,
                turns,
            } => f32::midpoint(shape((phase + turns * progress).fract()), 1.0),
            Source::Curve(points) => between(points, progress),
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
