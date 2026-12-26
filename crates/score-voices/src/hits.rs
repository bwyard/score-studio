//! Where the hits in a sound file are, found once when it is loaded.
//!
//! It listens in eight bands, so a soft hi-hat shows above a loud bass. A hit is where most of them get louder than they
//! were for longer than one wave of a bass, and by more than is usual around it. This is known as spectral flux.

use crate::convert::approximate;
use crate::sound::Frame;
use std::f32::consts::TAU;

/// Frames in one piece of the sound, about a millisecond.
const PIECE: usize = 64;
/// Bands of an octave each. The highest is around a quarter of the sample rate.
const BANDS: usize = 8;
/// How narrow a band is.
const NARROW: f32 = 0.35;
/// Frames that go through the bands before the start, which are the last ones of the file.
const WARM_UP: usize = 4_800;
/// Pieces before a hit that are quieter. 37 ms, so that not every wave of a bass counts as a hit.
const BEFORE: usize = 28;
/// Pieces that show how far it rises.
const GROWS: usize = 20;
/// It has started when it has risen by this share of that.
const STARTED: f32 = 0.3;
/// Pieces on both sides that rise less than a hit does.
const AROUND: usize = 23;
/// Pieces on both sides that say what is usual, a tenth of a second.
const USUAL: usize = 75;
/// How much a hit rises on average over the bands, as a natural logarithm of the energy.
const LEAST: f32 = 0.3;
/// How many times more that is than usual.
const ABOVE: f32 = 2.5;
/// One rise counts for no more than this in what is usual, or one hit out of silence would hide those around it.
const MOST: f32 = 1.0;
/// What counts as silence, next to the energy of the loudest band and piece.
const SILENCE: f32 = 1e-5;
/// Frames between two hits.
const APART: u32 = 1_500;
/// Pieces in which the front of a hit is.
const FRONT: usize = 3;
/// The front is where it gets to this share of its first peak.
const NEAR_PEAK: f32 = 0.2;
/// Frames before that which belong to it too.
const MARGIN: usize = 24;

type Bands = [f32; BANDS];

/// Lets the tones of one band through.
#[derive(Clone, Copy)]
struct Band {
    gain: f32,
    last: f32,
    last_but_one: f32,
    /// The last two frames that went in, and that came out.
    heard: [Frame; 2],
    given: [Frame; 2],
}

impl Band {
    /// The first is seven octaves below the last.
    fn all() -> [Self; BANDS] {
        let mut turn = TAU / 4.0;
        let mut bands = [(); BANDS].map(|()| {
            let width = turn.sin() * NARROW;
            let band = Self {
                gain: width / (1.0 + width),
                last: 2.0 * turn.cos() / (1.0 + width),
                last_but_one: (width - 1.0) / (1.0 + width),
                heard: [[0.0; 2]; 2],
                given: [[0.0; 2]; 2],
            };
            turn /= 2.0;
            band
        });
        bands.reverse();
        bands
    }

    /// The energy of what comes through. In place, because a file has millions of frames.
    fn hear(&mut self, frame: Frame) -> f32 {
        let [[_, _], [old_left, old_right]] = self.heard;
        let [[left, right], [older_left, older_right]] = self.given;
        let through = |now: f32, old: f32, last: f32, last_but_one: f32| {
            self.gain * (now - old) + self.last * last + self.last_but_one * last_but_one
        };
        let given = [
            through(frame[0], old_left, left, older_left),
            through(frame[1], old_right, right, older_right),
        ];
        self.heard = [frame, self.heard[0]];
        self.given = [given, self.given[0]];
        given[0] * given[0] + given[1] * given[1]
    }
}

/// The logarithm of the energy in each band, for each piece.
fn energies(frames: &[Frame]) -> Vec<Bands> {
    let mut bands = Band::all();
    for frame in frames.iter().skip(frames.len().saturating_sub(WARM_UP)) {
        for band in &mut bands {
            band.hear(*frame);
        }
    }
    let energies: Vec<Bands> = frames
        .chunks(PIECE)
        .map(|piece| {
            let mut sums = [0.0; BANDS];
            for frame in piece {
                for (sum, band) in sums.iter_mut().zip(&mut bands) {
                    *sum += band.hear(*frame);
                }
            }
            let count = u32::try_from(piece.len()).map_or(1.0, approximate);
            sums.map(|sum| sum / count)
        })
        .collect();
    let loudest = energies.iter().flatten().copied().fold(0.0, f32::max);
    let silence = loudest * SILENCE + 1e-12;
    energies
        .iter()
        .map(|bands| bands.map(|energy| (energy + silence).ln()))
        .collect()
}

/// Values from a place on. After the last one comes the first.
fn round<T: Copy>(values: &[T], from: usize) -> impl Iterator<Item = T> {
    let from = from.checked_rem(values.len()).unwrap_or(0);
    values.iter().cycle().skip(from).copied()
}

/// The loudest that each band is.
fn loudest(pieces: impl Iterator<Item = Bands>) -> Bands {
    pieces.fold([f32::MIN; BANDS], |mut most, bands| {
        for (most, energy) in most.iter_mut().zip(bands) {
            *most = most.max(energy);
        }
        most
    })
}

/// How much louder the bands are than before, on average. One that gets quieter does not count.
fn rise(before: Bands, after: Bands) -> f32 {
    let rises = before.iter().zip(after);
    rises
        .map(|(before, after)| (after - before).max(0.0))
        .sum::<f32>()
        / 8.0
}

/// The first frame of every hit, in order.
///
/// The end counts as what comes before the start, because a loop plays it that way.
pub fn hits(frames: &[Frame]) -> Vec<u32> {
    let pieces = energies(frames);
    let count = pieces.len();
    // So many pieces back, on a file of any length.
    let back = |n: usize, by: usize| n + count * by.div_ceil(count.max(1)) - by;
    let before = |n: usize| loudest(round(&pieces, back(n, BEFORE)).take(BEFORE.min(count)));
    let rises: Vec<f32> = (0..count)
        .map(|n| rise(before(n), loudest(round(&pieces, n).take(GROWS))))
        .collect();
    let around = |n: usize, side: usize| round(&rises, back(n, side)).take(2 * side + 1);
    let mut found: Vec<u32> = rises
        .iter()
        .copied()
        .enumerate()
        .filter(|(n, rise)| {
            let usual = around(*n, USUAL).map(|rise| rise.min(MOST)).sum::<f32>() / 151.0;
            *rise > LEAST && *rise > ABOVE * usual && around(*n, AROUND).all(|x| x <= *rise)
        })
        .map(|(n, whole)| {
            let before = before(n);
            let quiet = round(&pieces, n)
                .take(GROWS)
                .take_while(|bands| rise(before, *bands) < STARTED * whole)
                .count();
            front(frames, (n + quiet % GROWS) * PIECE)
        })
        .collect();
    // One that starts across the end is at the start.
    found.sort_unstable();
    found.into_iter().fold(Vec::new(), |mut hits, start| {
        if hits.last().is_none_or(|last| start > last + APART) {
            hits.push(start);
        }
        hits
    })
}

/// Just before the sound first gets near its peak in the pieces from `start` on. It goes by how much it changes from
/// frame to frame, which is mostly high tones.
fn front(frames: &[Frame], start: usize) -> u32 {
    let changes = |from: usize, count: usize| {
        let from = from + frames.len();
        round(frames, from)
            .zip(round(frames, from - 1))
            .take(count)
            .map(|([left, right], [old_left, old_right])| {
                (left - old_left).abs().max((right - old_right).abs())
            })
    };
    let peak = changes(start, FRONT * PIECE).fold(0.0, f32::max);
    let quiet = changes(start, FRONT * PIECE).take_while(|x| *x < peak * NEAR_PEAK);
    let place = (start + quiet.count()).checked_rem(frames.len());
    u32::try_from(place.unwrap_or(0).saturating_sub(MARGIN)).unwrap_or(u32::MAX)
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
                (start.saturating_sub(48)..=start.saturating_sub(8)).contains(found),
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
    fn a_hit_at_the_start_is_not_found_at_the_end_as_well() {
        // Neither length is a whole number of pieces.
        for length in [36_000, 36_010] {
            assert_eq!(hits(&struck(&[0, 12_000, 24_000], length)).len(), 3);
        }
        assert_eq!(hits(&struck(&[0], 36_000)), [0]);
    }

    #[test]
    fn a_hit_is_found_on_either_side_and_on_opposite_ones() {
        let sound = struck(&[0, 12_000, 24_000], 36_000);
        for sides in [[1.0, 0.0], [0.0, 1.0], [1.0, -1.0]] {
            let other: Vec<Frame> = sound
                .iter()
                .map(|[x, _]| sides.map(|side| side * x))
                .collect();
            assert_eq!(hits(&other), hits(&sound));
        }
    }

    #[test]
    fn hits_do_not_crowd_each_other() {
        assert_eq!(hits(&struck(&[10_000, 10_700], 30_000)).len(), 1);
        assert_eq!(hits(&struck(&[10_000, 14_500], 30_000)).len(), 2);
    }

    #[test]
    fn a_loop_that_starts_in_the_middle_of_a_wave_has_no_hit_there() {
        let wave = |n: u32| (approximate(n % 480) / 480.0 * TAU).cos();
        let tone: Vec<Frame> = (0..48_000).map(|n| [wave(n); 2]).collect();
        assert_eq!(hits(&tone), Vec::<u32>::new());
    }

    #[test]
    fn a_hit_soon_after_one_out_of_silence_is_found() {
        for apart in [3_000, 4_138, 6_000] {
            let sound: Vec<Frame> = (0..60_000_u32)
                .map(|n| {
                    let knock = |start: u32, turn: f32, fade: f32| {
                        let since = n.checked_sub(start).map(approximate);
                        since.map_or(0.0, |x| (x * turn).cos() * (-x / fade).exp())
                    };
                    [knock(20_000, 0.01, 3_000.0) + knock(20_000 + apart, 0.03, 2_000.0); 2]
                })
                .collect();
            let found = hits(&sound);
            assert_eq!(found.len(), 2, "{found:?}, {apart} apart");
        }
    }

    #[test]
    fn a_small_rise_between_loud_hits_is_none() {
        let sound: Vec<Frame> = (0..60_000_u32)
            .map(|n| {
                let fall = |start: u32, size: f32| {
                    let since = n.checked_sub(start).map(approximate);
                    since.map_or(0.0, |since| size * (-since / 1_500.0).exp())
                };
                let loud = [10_000, 20_000, 30_000, 40_000].map(|start| fall(start, 4.0));
                let level = 0.5 + loud.iter().sum::<f32>() + fall(27_018, 0.25);
                [level * (approximate(n) * 0.05).sin(); 2]
            })
            .collect();
        let found = hits(&sound);
        assert!(found.len() >= 4, "{found:?}");
        assert!(
            !found.iter().any(|hit| (26_000..29_000).contains(hit)),
            "{found:?}"
        );
    }

    #[test]
    fn steady_noise_has_few() {
        // Its low bands go up and down all the time, as chance has it.
        let noise = |n: u32| {
            let mixed = (n ^ (n >> 7)).wrapping_mul(0x9E37_79B1);
            let mixed = (mixed ^ (mixed >> 15)).wrapping_mul(0x85EB_CA77);
            approximate((mixed ^ (mixed >> 13)) & 0xFFFF) / 32_768.0 - 1.0
        };
        let sound: Vec<Frame> = (0..96_000).map(|n| [noise(n); 2]).collect();
        let found = hits(&sound);
        assert!(found.len() <= 6, "{found:?}");
    }

    #[test]
    fn a_hit_in_a_loud_hiss_is_placed_at_its_front() {
        let sound: Vec<Frame> = struck(&[0, 20_050], 40_000)
            .iter()
            .zip(0_u32..)
            .map(|([x, _], n)| [x * 4.0 + 0.05 * (approximate(n) * 2.0).sin(); 2])
            .collect();
        let found = hits(&sound);
        assert!(
            found.iter().any(|hit| (20_002..=20_050).contains(hit)),
            "{found:?}"
        );
    }

    #[test]
    fn a_sound_that_takes_twenty_milliseconds_to_swell_is_a_hit() {
        let sound: Vec<Frame> = (0..48_000_u32)
            .map(|n| {
                let since = n.checked_sub(20_000).map_or(0.0, approximate);
                let level = 0.5 + 0.18 * (since / 960.0).min(1.0) * (-since / 9_000.0).exp();
                [level * (approximate(n) * 0.05).sin(); 2]
            })
            .collect();
        let found = hits(&sound);
        assert!(
            found.iter().any(|hit| (19_500..=21_000).contains(hit)),
            "{found:?}"
        );
    }
}
