//! Where the hits in a sound file are, found once when it is loaded.

use crate::convert::approximate;
use crate::sound::Frame;

/// Frames in one piece of the sound, about a millisecond.
const PIECE: usize = 64;
/// Pieces before a hit that have to be quieter, 16 ms.
const BEFORE: usize = 12;
/// Pieces in which a hit gets to its loudest.
const RISE: usize = 3;
/// Pieces on both sides that rise less than a hit does.
const AROUND: usize = 8;
/// How much louder a hit is than what comes before it, as a natural logarithm of the energy. About 7 dB.
const LOUDER: f32 = 1.6;
/// How far below the loudest piece a hit can be, on the same scale. About 39 dB.
const QUIETEST: f32 = 9.0;
/// Frames between two hits.
const APART: u32 = 1_500;
/// A hit has started when it gets to this share of its first peak.
const NEAR_PEAK: f32 = 0.2;
/// Frames before that which belong to it too.
const MARGIN: u32 = 24;

/// The first frame of every hit, in order.
///
/// The end counts as what comes before the start, because a loop plays it that way.
pub fn hits(frames: &[Frame]) -> Vec<u32> {
    let all: Vec<f32> = frames.iter().map(|[left, right]| left + right).collect();
    // What changes from frame to frame is mostly high tones, so a hi-hat shows above a bass.
    let before = all.last().into_iter().chain(&all);
    let high: Vec<f32> = all
        .iter()
        .zip(before)
        .map(|(now, before)| now - before)
        .collect();
    let (low_energy, high_energy) = (energy(&all), energy(&high));
    let loudest = low_energy.iter().copied().fold(f32::MIN, f32::max);
    let rises: Vec<(f32, bool)> = (0..low_energy.len())
        .map(|n| {
            if most(&low_energy, n, RISE) < loudest - QUIETEST {
                return (0.0, false);
            }
            let (low, high) = (rise(&low_energy, n), rise(&high_energy, n));
            (low.max(high), high > low)
        })
        .collect();
    let heights: Vec<f32> = rises.iter().map(|(rise, _)| *rise).collect();
    let count = heights.len();
    rises
        .iter()
        .enumerate()
        .filter(|(n, (rise, _))| {
            let around = most(&heights, n + count - AROUND.min(count), 2 * AROUND + 1);
            *rise > LOUDER && *rise >= around
        })
        .fold(Vec::new(), |mut hits, (n, (_, is_high))| {
            let start = front(if *is_high { &high } else { &all }, n * PIECE);
            if hits.last().is_none_or(|last| start > last + APART) {
                hits.push(start);
            }
            hits
        })
}

/// Just before the sound first gets near the loudest it is in the pieces from `start` on.
fn front(sound: &[f32], start: usize) -> u32 {
    let near = || sound.iter().skip(start).take(RISE * PIECE).map(|x| x.abs());
    let peak = near().fold(0.0, f32::max);
    let quiet = near().take_while(|x| *x < peak * NEAR_PEAK).count();
    u32::try_from(start + quiet)
        .unwrap_or(u32::MAX)
        .saturating_sub(MARGIN)
}

/// The logarithm of the energy of each piece.
fn energy(sound: &[f32]) -> Vec<f32> {
    sound
        .chunks(PIECE)
        .map(|piece| {
            let count = u32::try_from(piece.len()).map_or(1.0, approximate);
            (piece.iter().map(|x| x * x).sum::<f32>() / count + 1e-9).ln()
        })
        .collect()
}

/// The largest of `count` values from place `from` on. After the last one comes the first.
fn most(values: &[f32], from: usize, count: usize) -> f32 {
    let from = from.checked_rem(values.len()).unwrap_or(0);
    values
        .iter()
        .cycle()
        .skip(from)
        .take(count)
        .copied()
        .fold(f32::MIN, f32::max)
}

fn rise(values: &[f32], n: usize) -> f32 {
    let count = values.len();
    let before = BEFORE.min(count);
    most(values, n, RISE) - most(values, n + count - before, before)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Tones that start at `starts` and fade.
    fn struck(starts: &[u32], length: u32) -> Vec<Frame> {
        (0..length)
            .map(|n| {
                let since = starts.iter().rev().find_map(|start| n.checked_sub(*start));
                let x = since.map_or(0.0, |n| {
                    (approximate(n) * 0.05).cos() * (-approximate(n) / 2_000.0).exp()
                });
                [x; 2]
            })
            .collect()
    }

    #[test]
    fn finds_each_hit_a_moment_before_it_sounds() {
        let starts = [0, 12_000, 24_050, 40_000];
        let found = hits(&struck(&starts, 60_000));
        assert_eq!(found.len(), starts.len(), "{found:?}");
        for (found, start) in found.iter().zip(starts) {
            assert!(
                (start.saturating_sub(48)..=start + 8).contains(found),
                "{found} for {start}"
            );
        }
    }

    #[test]
    fn a_quiet_hi_hat_shows_above_a_loud_bass() {
        let bass = |n: u32| (approximate(n) * 0.007).sin();
        let hat = |n: u32| {
            n.checked_sub(20_032).map_or(0.0, |n| {
                0.1 * (approximate(n) * 2.5).sin() * (-approximate(n) / 1_000.0).exp()
            })
        };
        let sound: Vec<Frame> = (0..48_000).map(|n| [bass(n) + hat(n); 2]).collect();
        let found = hits(&sound);
        assert!(
            found.iter().any(|hit| (19_984..=20_040).contains(hit)),
            "{found:?}"
        );
    }

    #[test]
    fn a_steady_tone_or_silence_has_none() {
        // A whole number of waves, so the end runs into the start.
        let wave = |n: u32| (approximate(n % 480) / 480.0 * std::f32::consts::TAU).sin();
        let tone: Vec<Frame> = (0..48_000).map(|n| [wave(n); 2]).collect();
        assert_eq!(hits(&tone), Vec::<u32>::new());
        assert_eq!(hits(&vec![[0.0; 2]; 5_000]), Vec::<u32>::new());
        assert_eq!(hits(&[]), Vec::<u32>::new());
    }

    #[test]
    fn hits_do_not_crowd_each_other() {
        assert_eq!(hits(&struck(&[10_000, 10_700], 30_000)).len(), 1);
        assert_eq!(hits(&struck(&[10_000, 13_000], 30_000)).len(), 2);
    }
}
