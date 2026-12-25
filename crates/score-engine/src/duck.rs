//! Making room: a track's level as a function of the time since another track started a note.

use crate::bar::MAX_TRACKS;
use crate::convert::{exact, narrow};
use score_plan::DuckPlan;

const _: () = assert!(MAX_TRACKS <= u128::BITS as usize);

/// The longest attack and release.
const MOST_SECONDS: f64 = 60.0;
/// Seconds to move to the level an edit asks for.
const EDIT_SECONDS: f32 = 0.005;

/// How a track makes room.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Duck {
    /// One bit for each track of the bar that it follows.
    pub sources: u128,
    amount: f32,
    /// In samples, as is `release`. At least one.
    attack: f32,
    release: f32,
    rises: bool,
}

impl Duck {
    /// `ids` are the tracks of the bar, in order.
    pub fn read<'a>(plan: &DuckPlan, ids: impl Iterator<Item = &'a str>, sample_rate: f32) -> Self {
        let samples = |seconds: f64| {
            let seconds = seconds.clamp(0.0, MOST_SECONDS);
            (narrow(seconds) * sample_rate).max(1.0)
        };
        let sources = ids
            .zip(0_u32..u128::BITS)
            .filter(|(id, _)| plan.sources.iter().any(|source| source.as_str() == *id))
            .fold(0, |sources, (_, place)| sources | 1_u128 << place);
        Self {
            sources,
            amount: narrow(plan.amount).clamp(0.0, 1.0),
            attack: samples(plan.attack),
            release: samples(plan.release),
            rises: plan.rises,
        }
    }

    /// The level some samples after a hit, or without one. The way down is in [`Ducking::level`].
    fn level(self, since_hit: Option<f32>) -> f32 {
        let depth = since_hit.map_or(0.0, |since| {
            let back = ((since - self.attack) / self.release).clamp(0.0, 1.0);
            (1.0 - back) * (1.0 - back)
        });
        1.0 - self.amount * if self.rises { 1.0 - depth } else { depth }
    }

    fn follows_the_same_curve(self, other: Self) -> bool {
        self == Self {
            sources: self.sources,
            ..other
        }
    }
}

/// How a track is making room now.
///
/// Holds when things happened and not how far along they are, so the level depends only on the time.
#[derive(Clone, Copy, Debug)]
pub struct Ducking {
    duck: Option<Duck>,
    hit: Option<u64>,
    /// Since the last hit or edit the level is on its way from `from`, and takes `over` samples.
    from: f32,
    since: u64,
    over: f32,
}

impl Ducking {
    pub const NONE: Self = Self {
        duck: None,
        hit: None,
        from: 1.0,
        since: 0,
        over: 1.0,
    };

    /// The level at a sample.
    pub fn level(&self, now: u64) -> f32 {
        let Some(duck) = self.duck else {
            return self.on_the_way(now, 1.0);
        };
        self.on_the_way(now, duck.level(self.hit.map(|hit| samples(hit, now))))
    }

    fn on_the_way(&self, now: u64, to: f32) -> f32 {
        let done = (samples(self.since, now) / self.over).min(1.0);
        self.from + (to - self.from) * done
    }

    pub fn follows(&self, track: usize) -> bool {
        self.duck
            .is_some_and(|duck| duck.sources.checked_shr(place(track)).unwrap_or(0) & 1 == 1)
    }

    /// A track it follows starts a note.
    pub fn hit(self, now: u64) -> Self {
        Self {
            hit: Some(now),
            from: self.level(now),
            since: now,
            over: self.duck.map_or(1.0, |duck| duck.attack),
            ..self
        }
    }

    /// The settings of the next bar. A track that was not there before has them from the start.
    pub fn enter_bar(
        self,
        duck: Option<Duck>,
        same_track: bool,
        now: u64,
        sample_rate: f32,
    ) -> Self {
        let same = self
            .duck
            .zip(duck)
            .is_some_and(|(old, new)| old.follows_the_same_curve(new));
        if !same_track {
            Self {
                duck,
                from: duck.map_or(1.0, |duck| duck.level(None)),
                ..Self::NONE
            }
        } else if same {
            Self { duck, ..self }
        } else {
            Self {
                duck,
                from: self.level(now),
                since: now,
                over: EDIT_SECONDS * sample_rate,
                ..self
            }
        }
    }

    /// The numbers of the tracks belong to a bar, so outside it there is nothing to follow.
    pub fn leave_bar(self) -> Self {
        Self {
            duck: self.duck.map(|duck| Duck { sources: 0, ..duck }),
            ..self
        }
    }
}

fn samples(from: u64, to: u64) -> f32 {
    narrow(exact(to.saturating_sub(from)))
}

fn place(track: usize) -> u32 {
    u32::try_from(track).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_track_that_rises_is_low_from_its_first_sample() {
        let rising = Duck {
            sources: 1,
            amount: 0.75,
            attack: 48.0,
            release: 480.0,
            rises: true,
        };
        let ducking = Ducking::NONE.enter_bar(Some(rising), false, 0, 48_000.0);
        assert!((ducking.level(0) - 0.25).abs() < 1e-6);
        assert!((ducking.level(9_000) - 0.25).abs() < 1e-6);
    }

    #[test]
    fn follows_the_last_track_of_a_bar() {
        let last = Duck {
            sources: 1 << 127,
            amount: 1.0,
            attack: 1.0,
            release: 1.0,
            rises: false,
        };
        let ducking = Ducking::NONE.enter_bar(Some(last), false, 0, 48_000.0);
        let followed: Vec<usize> = (0..200).filter(|track| ducking.follows(*track)).collect();
        assert_eq!(followed, [MAX_TRACKS - 1]);
        assert!(!ducking.leave_bar().follows(MAX_TRACKS - 1));
    }
}
