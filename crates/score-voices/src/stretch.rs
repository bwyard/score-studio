//! Plays a sound faster or slower without changing its pitch, or the other way round.
//!
//! It plays the file as it is. When it has drifted too far from where the tempo wants it, it goes on from a place nearby
//! where the sound is alike, with a short crossfade. Every hit starts exactly on time, and none is heard twice. All it
//! needs is where the sound should be now, so the tempo can change at any sample.

use crate::convert::{exact, narrow, whole};
use crate::sound::{Frame, Sound};

/// Seconds it may be early or late between hits.
const DRIFT: f64 = 0.012;
/// Seconds that a note may look for a new place early.
const EARLY: f64 = 0.006;
/// Seconds on both sides in which it looks for a place that is alike.
const SEARCH: f64 = 0.015;
/// Seconds of a crossfade, which is also how much of the sound is compared.
const FADE: f64 = 0.02;
/// A crossfade takes at most this share of the time until the next hit.
const FADE_SHARE: f64 = 0.125;
/// Seconds that a hit may be off without a jump.
const ON_TIME: f64 = 0.002;
/// Seconds that it may start late, to find a place where the sound goes on well.
const EASE: f64 = 0.003;
/// Seconds that are compared for that.
const EASED: f64 = 0.005;
/// Seconds of a crossfade into a hit.
const HIT_FADE: f64 = 0.001_5;
/// Seconds of a hit that are always played as they are.
const WHOLE: f64 = 0.02;
/// Seconds it may be off without going back before the next hit comes too early.
const NEARLY: f64 = 0.001;
/// The first look tries so many places, and compares so many points at each.
const TRIES: u32 = 320;
const POINTS: u32 = 160;
/// The second one goes through the distance between two of those places in so many steps, on both sides.
const FINER: u32 = 6;
const CLOSE_POINTS: u32 = 480;
/// Points that are copied for a comparison: as many as either look needs.
const COPIED: usize = 512;
const _: () = assert!(TRIES + 1 + POINTS <= 512 && 2 * FINER + 1 + CLOSE_POINTS <= 512);
/// How much a place at the far end of the search has to be better than one in the middle.
const NEAR_IS_BETTER: f64 = 0.05;

/// A sound file as a voice hears it. After the end of a loop comes its start, and after any other end there is silence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tape {
    pub sound: Sound,
    pub looped: bool,
}

impl Tape {
    pub fn length(self) -> f64 {
        exact(self.sound.frames().len() as u64)
    }

    /// The sound at a position between two frames, on a smooth curve through the four around it.
    pub fn at(self, position: f64) -> Frame {
        let whole = position.floor();
        let part = narrow(position - whole);
        let [before, from, to, after] =
            [-1.0, 0.0, 1.0, 2.0].map(|offset| self.frame(whole + offset));
        if part == 0.0 {
            return from;
        }
        let side = |a: f32, b: f32, c: f32, d: f32| {
            let slope = (c - a) / 2.0;
            let bend = a - 2.5 * b + 2.0 * c - 0.5 * d;
            let twist = 1.5 * (b - c) + (d - a) / 2.0;
            b + part * (slope + part * (bend + part * twist))
        };
        let ([a0, a1], [b0, b1], [c0, c1], [d0, d1]) = (before, from, to, after);
        [side(a0, b0, c0, d0), side(a1, b1, c1, d1)]
    }

    fn frame(self, place: f64) -> Frame {
        let frames = self.sound.frames();
        // A division only where it is needed: most places are in the first round.
        let place = if self.looped && !(0.0..self.length()).contains(&place) {
            place.rem_euclid(self.length())
        } else {
            place
        };
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "checked to be 0 or more, and a sound is far shorter than 2^53 frames"
        )]
        let found = (place >= 0.0).then_some(place as usize);
        found
            .and_then(|place| frames.get(place))
            .copied()
            .unwrap_or_default()
    }

    /// Both sides as one. Not equally, or sides that are each other's opposite would be silent.
    fn mono(self, place: f64) -> f32 {
        let [left, right] = self.frame(place);
        left + 0.5 * right
    }

    /// Where a hit is, counted on through every round of a loop. A sound that does not loop ends with one, so that the
    /// end is not heard early either.
    fn hit(self, number: u64) -> Option<f64> {
        let hits = self.sound.hits();
        let count = hits.len() as u64;
        let (round, place) = if self.looped {
            (number.checked_div(count)?, number.checked_rem(count)?)
        } else {
            (0, number)
        };
        let found = usize::try_from(place)
            .ok()
            .and_then(|place| hits.get(place));
        match found {
            Some(hit) => Some(f64::from(*hit) + exact(round) * self.length()),
            None if number == count => Some(self.length()),
            None => None,
        }
    }
}

impl Tape {
    /// How many hits have started once it is at `wanted`, when `before` of them had already.
    fn started(self, before: u64, wanted: f64) -> u64 {
        let is_due = |number: u64| self.hit(number).is_some_and(|hit| hit <= wanted);
        // One or none as a rule, but a sound that goes by very fast can have thousands. So twice as far every time, and then
        // back by halves.
        let (mut number, mut step) = (before, 1);
        while is_due(number + step - 1) {
            number += step;
            step *= 2;
        }
        while step > 1 {
            step /= 2;
            if is_due(number + step - 1) {
                number += step;
            }
        }
        number
    }
}

/// How fast it goes, in frames of the file for each sample.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pace {
    /// How fast the sound goes by.
    pub tempo: f64,
    /// How fast its waves are played.
    pub pitch: f64,
}

/// Where it is in the file.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stretch {
    /// Where the tempo wants it, which decides when it is over.
    wanted: f64,
    at: f64,
    /// The place it is fading out from.
    from: f64,
    fade_left: u32,
    fade: u32,
    /// Hits that have started.
    hits: u64,
    /// Samples before it may search again, and how many that are after each search. A search costs as much as hundreds of
    /// samples, so without this a sound that goes by very fast needs more than a processor has.
    rest: u32,
    pause: u32,
    /// Seconds that it looks for a new place before it has to.
    early: f64,
}

impl Stretch {
    pub const START: Self = Self {
        wanted: 0.0,
        at: 0.0,
        from: 0.0,
        fade_left: 0,
        fade: 1,
        hits: 0,
        rest: 0,
        pause: 0,
        early: 0.0,
    };

    pub fn with_pause(self, pause: u32) -> Self {
        Self { pause, ..self }
    }

    /// Notes that start together and each have their own part of `EARLY`, from 0 to 1, do not all search at once.
    pub fn with_early(self, part: f64) -> Self {
        Self {
            early: part * EARLY,
            ..self
        }
    }

    /// Where the tempo has got to, in frames of the file.
    pub fn wanted(self) -> f64 {
        self.wanted
    }

    /// Further along, for a sound whose pitch goes with its tempo.
    pub fn along(self, frames: f64) -> Self {
        Self {
            wanted: self.wanted + frames,
            ..self
        }
    }

    /// The next frame. Never allocates.
    pub fn step(self, tape: Tape, pace: Pace, sample_rate: f64) -> (Frame, Self) {
        let now = self.on_the_hit(tape, pace, sample_rate);
        let now = if now.fade_left == 0 {
            now.kept_near(tape, pace, sample_rate)
        } else {
            now
        };
        let heard = tape.at(now.at);
        let frame = if now.fade_left > 0 {
            let part = narrow(f64::from(now.fade_left) / f64::from(now.fade));
            let share = part * part * (3.0 - 2.0 * part);
            let [left, right] = tape.at(now.from);
            [
                heard[0] + (left - heard[0]) * share,
                heard[1] + (right - heard[1]) * share,
            ]
        } else {
            heard
        };
        let next = Self {
            wanted: now.wanted + pace.tempo,
            at: now.at + pace.pitch,
            from: now.from + pace.pitch,
            fade_left: now.fade_left.saturating_sub(1),
            rest: now.rest.saturating_sub(1),
            ..now
        };
        (frame, next)
    }

    fn jump(self, to: f64, samples: f64) -> Self {
        let fade = whole(samples).max(1);
        Self {
            from: self.at,
            at: to,
            fade_left: fade,
            fade,
            ..self
        }
    }

    /// A hit that is due starts now, whatever was going on.
    fn on_the_hit(self, tape: Tape, pace: Pace, sample_rate: f64) -> Self {
        let mut now = Self {
            hits: tape.started(self.hits, self.wanted),
            ..self
        };
        // At a low pitch the same way through the file takes longer.
        let slow = pace.pitch.min(1.0) * sample_rate;
        if now.hits > self.hits && (now.at - now.wanted).abs() > ON_TIME * slow {
            // On a frame, because a place between two dulls the high tones.
            let to = if now.rest > 0 {
                now.wanted
            } else {
                now.rest = now.pause;
                let search = Search {
                    low: now.wanted - EASE * slow,
                    middle: now.wanted,
                    high: now.wanted,
                    width: EASE * slow,
                    faded: EASED * sample_rate,
                };
                search.best(tape, now.at).unwrap_or(now.wanted)
            };
            now.jump(to.round(), shortest_fade(pace) * sample_rate)
        } else {
            now
        }
    }

    /// Go on from another place when it is too far off, or would play the next hit too early.
    fn kept_near(self, tape: Tape, pace: Pace, sample_rate: f64) -> Self {
        if self.rest > 0 {
            return self;
        }
        let last = self.hits.checked_sub(1).and_then(|hit| tape.hit(hit));
        let first = match last {
            Some(last) => last,
            None if tape.looped => f64::MIN,
            None => 0.0,
        };
        let until = tape
            .hit(self.hits)
            .map(|next| Until::hit(next, self.wanted, first, pace, sample_rate));
        let nearly = NEARLY * sample_rate;
        let off = self.at - self.wanted;
        let is_whole = last.is_none_or(|last| self.at > last + WHOLE * sample_rate);
        let is_far = off.abs() > (DRIFT - self.early) * sample_rate && is_whole;
        let is_early = until.is_some_and(|until| {
            (until.left <= until.call + self.early * sample_rate
                && self.at > until.in_one_go + nearly)
                || (off > nearly && self.at > until.latest)
        });
        if !is_far && !is_early {
            return self;
        }
        // A bit to the side that it drifts away from.
        let side = if pace.pitch > pace.tempo { -0.5 } else { 0.5 };
        let middle = self.wanted + side * DRIFT * sample_rate;
        let width = SEARCH * sample_rate;
        // At a high pitch the next hit can be so near that only an earlier place is left.
        let latest = until.map_or(f64::MAX, |until| until.latest);
        let low = (middle - width).min(latest - width).max(first);
        let usual = FADE * sample_rate;
        let (high, fade) = match until {
            None => (f64::MAX, usual),
            Some(until) if until.in_one_go > low => {
                // The place it leaves must not get to the hit during the fade either.
                let unheard = 0.9 * (until.hit - self.at) / pace.pitch;
                (until.in_one_go, usual.min(until.left / 2.0).min(unheard))
            }
            Some(until) => (until.latest, until.fade),
        };
        // Too short to be smooth, and without it the hit is hardly early.
        let early = until.map_or(0.0, |until| until.left - (until.hit - self.at) / pace.pitch);
        if fade < HIT_FADE * sample_rate && early < ON_TIME * sample_rate {
            return self;
        }
        // Not from one sample to the next, even when the hit has been passed.
        let fade = fade.max(shortest_fade(pace) * sample_rate);
        let search = Search {
            low,
            middle,
            high: high.min(middle + width),
            width,
            faded: fade * pace.pitch,
        };
        let rested = Self {
            rest: self.pause,
            ..self
        };
        search
            .best(tape, self.at)
            .map_or(rested, |to| rested.jump(to, fade))
    }
}

/// Seconds of a crossfade into a hit. Shorter at a high pitch, or it would swallow the start of the hit.
fn shortest_fade(pace: Pace) -> f64 {
    HIT_FADE / pace.pitch.clamp(1.0, 4.0)
}

/// The time until the next hit, and what can still be done in it.
#[derive(Clone, Copy, Debug)]
struct Until {
    hit: f64,
    /// Samples until it starts.
    left: f64,
    /// How long a crossfade can be that leaves room for another.
    fade: f64,
    /// The last place from which it can fade once more before the hit.
    latest: f64,
    /// From here it plays up to the hit without another jump.
    in_one_go: f64,
    /// Samples before the hit when it is time to go there: late enough that it is not too far back.
    call: f64,
}

impl Until {
    fn hit(hit: f64, wanted: f64, first: f64, pace: Pace, sample_rate: f64) -> Self {
        let left = (hit - wanted) / pace.tempo;
        // So long it takes to play from hit to hit.
        let between = (hit - first).max(0.0) / pace.pitch;
        let fade = (FADE * sample_rate)
            .min(left * FADE_SHARE)
            .min(between / 4.0);
        // How much faster the waves go by than the tempo.
        let ahead = (pace.pitch - pace.tempo).max(1e-9);
        let call = (2.0 * FADE * sample_rate).min(DRIFT * sample_rate / ahead);
        Self {
            hit,
            left,
            fade,
            latest: hit - left.min(2.0 * fade) * pace.pitch,
            in_one_go: hit - left * pace.pitch,
            call,
        }
    }
}

/// Where to look for a place to go on from.
#[derive(Clone, Copy, Debug)]
struct Search {
    low: f64,
    middle: f64,
    high: f64,
    width: f64,
    /// Frames of the file that the crossfade goes through.
    faded: f64,
}

/// Places at equal distances, and how much is compared from each of them on.
#[derive(Clone, Copy, Debug)]
struct Look {
    from: f64,
    apart: f64,
    places: usize,
    points: usize,
}

impl Search {
    /// The place that is most like the one it is `at`: first roughly, then closely around the best.
    fn best(self, tape: Tape, at: f64) -> Option<f64> {
        if self.high <= self.low {
            return None;
        }
        let room = self.high - self.low;
        let apart = (self.faded / f64::from(POINTS)).max(room / f64::from(TRIES));
        let count =
            |frames: f64, apart: f64, most: u32| whole(frames / apart).clamp(1, most) as usize;
        let rough = self.closest(
            tape,
            at,
            Look {
                from: self.low,
                apart,
                places: count(room, apart, TRIES) + 1,
                points: count(self.faded, apart, POINTS),
            },
        );
        let finer = (apart / f64::from(FINER)).max(1.0);
        let steps = count(apart.ceil(), finer, FINER);
        let found = self.closest(
            tape,
            at,
            Look {
                from: rough - exact(steps as u64) * finer,
                apart: finer,
                places: 2 * steps + 1,
                points: count(self.faded, finer, CLOSE_POINTS),
            },
        );
        // As far between two frames as before, or the fade would blur the high tones.
        Some(found.clamp(self.low, self.high).floor() + at - at.floor())
    }

    /// Both sounds are copied side by side first, which makes comparing them many times faster.
    fn closest(self, tape: Tape, at: f64, look: Look) -> f64 {
        let copy = |from: f64| {
            let mut sound = [0.0; COPIED];
            let places = sound.iter_mut().take(look.places + look.points);
            for (place, n) in places.zip(0_u32..) {
                *place = tape.mono(from + f64::from(n) * look.apart);
            }
            sound
        };
        let (heard, near) = (copy(at), copy(look.from));
        let heard = heard.get(..look.points).unwrap_or_default();
        near.windows(look.points.max(1))
            .take(look.places)
            .zip(0_u32..)
            .map(|(there, n)| {
                let to = look.from + f64::from(n) * look.apart;
                let far = (to - self.middle).abs() / self.width;
                (to, f64::from(alike(heard, there)) - NEAR_IS_BETTER * far)
            })
            .fold((look.from, f64::MIN), |best, one| {
                if one.1 > best.1 { one } else { best }
            })
            .0
    }
}

/// How alike two sounds are, from -1 to 1.
fn alike(one: &[f32], other: &[f32]) -> f32 {
    /// Added up side by side, which a processor does in one go.
    const LANES: usize = 8;
    let mut sums = [[0.0_f32; LANES]; 3];
    let [both, first, second] = &mut sums;
    for (one, other) in one.chunks(LANES).zip(other.chunks(LANES)) {
        let lanes = both.iter_mut().zip(first.iter_mut()).zip(second.iter_mut());
        for (((both, first), second), (x, y)) in lanes.zip(one.iter().zip(other)) {
            *both += x * y;
            *first += x * x;
            *second += y * y;
        }
    }
    let [both, first, second] = sums.map(|lanes| lanes.iter().sum::<f32>());
    both / ((first + 1e-9) * (second + 1e-9)).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::convert::approximate;

    const RATE: f64 = 48_000.0;

    fn play(tape: Tape, samples: usize, pace: impl Fn(usize) -> Pace) -> Vec<Frame> {
        (0..samples)
            .scan(Stretch::START, |stretch, n| {
                let (frame, next) = stretch.step(tape, pace(n), RATE);
                *stretch = next;
                Some(frame)
            })
            .collect()
    }

    fn at(tempo: f64, pitch: f64) -> impl Fn(usize) -> Pace {
        move |_| Pace { tempo, pitch }
    }

    fn tape(sound: Vec<Frame>, looped: bool) -> Tape {
        Tape {
            sound: Sound::new(sound),
            looped,
        }
    }

    /// 200 Hz, with a whole number of waves.
    fn tone() -> Vec<Frame> {
        (0..48_000_u32)
            .map(|n| [(approximate(n % 240) / 240.0 * std::f32::consts::TAU).sin(); 2])
            .collect()
    }

    /// Short knocks, 6000 frames apart.
    fn knocks() -> Vec<Frame> {
        (0..48_000_u32)
            .map(|n| {
                let since = approximate(n % 6_000);
                [(since * 0.13).cos() * (-since / 400.0).exp(); 2]
            })
            .collect()
    }

    /// Times a wave goes up through the middle.
    fn waves(sound: &[Frame]) -> usize {
        sound
            .windows(2)
            .filter(|w| w[0][0] <= 0.0 && w[1][0] > 0.0)
            .count()
    }

    /// Counting them one by one is what this is measured against.
    #[test]
    fn hits_are_counted_the_same_however_many_go_by_at_once() {
        for looped in [false, true] {
            let sound = tape(knocks(), looped);
            assert!(sound.sound.hits().len() > 4);
            for tempo in [1.0, 5_999.0, 6_000.0, 20_000.0, 48_000.0, 1_234_567.8] {
                let (mut found, mut counted, mut wanted) = (0, 0, 0.0);
                for _ in 0..50 {
                    while sound.hit(counted).is_some_and(|hit| hit <= wanted) {
                        counted += 1;
                    }
                    found = sound.started(found, wanted);
                    assert_eq!(found, counted, "at {wanted} with loop {looped}");
                    wanted += tempo;
                }
            }
        }
    }

    #[test]
    fn a_sound_that_goes_by_very_fast_is_searched_only_so_often() {
        let sound = tape(knocks(), true);
        for (tempo, pitch) in [(400.0, 1.0), (3_000.0, 0.5), (90_000.0, 1.0), (0.5, 4.0)] {
            let mut now = Stretch::START.with_pause(240);
            let (mut searches, mut since) = (0, 240);
            for _ in 0..9_600 {
                let (_, next) = now.step(sound, Pace { tempo, pitch }, RATE);
                since += 1;
                if next.rest == 239 {
                    assert!(since >= 240, "{since} samples apart at {tempo}");
                    (searches, since) = (searches + 1, 0);
                }
                now = next;
            }
            assert!((1..=40).contains(&searches), "{searches} at {tempo}");
            assert!((now.at - now.wanted).abs() < 48_000.0 + 2.0 * tempo);
        }
    }

    #[test]
    fn notes_with_a_part_each_do_not_all_search_at_once() {
        let sound = tape(knocks(), true);
        let most_at_once = |is_spread: bool| {
            let mut searches = [0_u32; 48_000 / 64];
            for n in 0..24_u32 {
                let part = if is_spread { f64::from(n) / 24.0 } else { 0.0 };
                let mut now = Stretch::START.with_pause(240).with_early(part);
                for sample in 0..48_000 {
                    let pace = Pace {
                        tempo: 0.8,
                        pitch: 1.0,
                    };
                    let (_, next) = now.step(sound, pace, RATE);
                    // A hit has to start on time, so what is left to do then stays.
                    let is_free = next.hits == now.hits;
                    searches[sample / 64] += u32::from(next.rest == 239 && is_free);
                    now = next;
                }
            }
            searches.into_iter().max().unwrap_or(0)
        };
        assert_eq!(most_at_once(false), 24);
        assert!(most_at_once(true) <= 8, "{}", most_at_once(true));
    }

    #[test]
    fn a_sound_without_hits_waits_too_before_it_goes_on_from_another_place() {
        for (rest, jumps) in [(0, true), (1, false), (100, false)] {
            let start = Stretch {
                at: 20_000.0,
                wanted: 25_000.0,
                rest,
                pause: 240,
                ..Stretch::START
            };
            let pace = Pace {
                tempo: 1.0,
                pitch: 1.0,
            };
            let (_, next) = start.step(tape(tone(), true), pace, RATE);
            assert_eq!(next.fade_left > 0, jumps, "after a rest of {rest}");
        }
    }

    #[test]
    fn at_its_own_tempo_and_pitch_it_is_the_file() {
        for looped in [false, true] {
            assert_eq!(play(tape(knocks(), looped), 48_000, at(1.0, 1.0)), knocks());
        }
    }

    #[test]
    fn a_tone_keeps_its_pitch_and_stays_clean_at_every_tempo() {
        for tempo in [0.25, 0.5, 0.8, 0.94, 1.03, 1.25, 2.0, 4.0] {
            let out = play(tape(tone(), true), 96_000, at(tempo, 1.0));
            assert!(
                (398..=402).contains(&waves(&out)),
                "{} at {tempo}",
                waves(&out)
            );
            let steepest = out
                .windows(2)
                .map(|w| (w[1][0] - w[0][0]).abs())
                .fold(0.0, f32::max);
            assert!(steepest < 0.028, "{steepest} at {tempo}");
            let quietest = out
                .chunks(480)
                .map(|piece| piece.iter().map(|[x, _]| x.abs()).fold(0.0, f32::max))
                .fold(1.0, f32::min);
            assert!(quietest > 0.97, "{quietest} at {tempo}");
        }
    }

    #[test]
    fn a_pitch_moves_without_the_tempo() {
        for (pitch, expected) in [(0.5, 200), (1.5, 600), (2.0, 800)] {
            let out = play(tape(tone(), true), 96_000, at(1.0, pitch));
            assert!(
                waves(&out).abs_diff(expected) <= 4,
                "{} at {pitch}",
                waves(&out)
            );
        }
    }

    /// The samples at which something starts after silence that lasted for `quiet` samples.
    fn starts(sound: &[Frame], quiet: usize) -> Vec<usize> {
        let loud = (0..).zip(sound).filter(|(_, [x, _])| x.abs() > 0.25);
        loud.scan(None, |last: &mut Option<usize>, (n, _)| {
            let is_start = last.is_none_or(|last| n > last + quiet);
            *last = Some(n);
            Some(is_start.then_some(n))
        })
        .flatten()
        .collect()
    }

    /// What is wrong with the hits of knocks `apart` frames from each other.
    fn wrong_hits(apart: u32, tempo: f64, pitch: f64) -> Option<String> {
        const COUNT: u32 = 8;
        // Over long before the next one, or its end would count as a hit when it is heard again.
        let fall = (approximate(apart) / 15.0).min(400.0);
        let sound = (0..COUNT * apart)
            .map(|n| {
                let since = approximate(n % apart);
                [(since * 0.13).cos() * (-since / fall).exp(); 2]
            })
            .collect();
        let length = whole(f64::from(COUNT * apart) / tempo) as usize;
        // Longer than one wave.
        let quiet = whole(120.0 / pitch.min(1.0)) as usize;
        let found = starts(&play(tape(sound, false), length, at(tempo, pitch)), quiet);
        let is_right = found.len() == COUNT as usize
            && found.iter().zip(0_u32..).all(|(found, n)| {
                let off = exact(*found as u64) - f64::from(n) * f64::from(apart) / tempo;
                // Three milliseconds, and the margin of a hit.
                off.abs() < 168.0
            });
        (!is_right).then(|| format!("{found:?}, {apart} apart at {tempo} and {pitch}"))
    }

    #[test]
    fn every_hit_is_on_time_and_heard_once_at_every_tempo() {
        // From 16ths at 170 BPM to 8ths at 90.
        let wrong: Vec<String> = [4_235, 6_000, 8_470, 12_000, 16_000]
            .into_iter()
            .flat_map(|apart| (50..=200_u32).map(move |tempo| (apart, f64::from(tempo) / 100.0)))
            .filter_map(|(apart, tempo)| wrong_hits(apart, tempo, 1.0))
            .collect();
        assert_eq!(wrong, Vec::<String>::new());
    }

    #[test]
    fn every_hit_is_on_time_and_heard_once_at_every_pitch() {
        // Up to three octaves above the tempo, which is what the documentation promises.
        let wrong: Vec<String> = [6_000, 12_000]
            .into_iter()
            .flat_map(|apart| [0.5, 0.77, 1.0, 1.15, 1.31, 2.0].map(|tempo| (apart, tempo)))
            .flat_map(|(apart, tempo)| (-4..=16).map(move |n| (apart, tempo, f64::from(n) / 4.0)))
            .map(|(apart, tempo, octaves)| (apart, tempo, octaves.exp2()))
            .filter(|(_, tempo, pitch)| pitch / tempo <= 8.0)
            .filter_map(|(apart, tempo, pitch)| wrong_hits(apart, tempo, pitch))
            .collect();
        assert_eq!(wrong, Vec::<String>::new());
    }

    #[test]
    fn close_hits_are_on_time_too() {
        for apart in [2_000, 3_000] {
            for tempo in [0.5, 0.75, 1.0, 1.25] {
                assert_eq!(wrong_hits(apart, tempo, 1.0), None);
            }
        }
    }

    #[test]
    fn the_tempo_can_change_at_any_sample() {
        // From half to one and a half times its tempo, in a straight line.
        let tempo = |n: usize| 0.5 + exact(n as u64) / 48_000.0;
        let out = play(tape(knocks(), false), 48_000, |n| Pace {
            tempo: tempo(n),
            pitch: 1.0,
        });
        let found = starts(&out, 120);
        assert_eq!(found.len(), 8, "{found:?}");
        for (found, n) in found.iter().zip(0_u32..) {
            let seconds = exact(*found as u64) / 48_000.0;
            let place = 48_000.0 * (0.5 * seconds + seconds * seconds / 2.0);
            assert!(
                (place - f64::from(n) * 6_000.0).abs() < 200.0,
                "hit {n} is at {place}"
            );
        }
    }

    #[test]
    fn a_loop_goes_round_on_time() {
        let found = starts(&play(tape(knocks(), true), 144_000, at(0.8, 1.0)), 120);
        assert_eq!(found.len(), 20, "{found:?}");
        assert!(found.last().is_some_and(|last| last.abs_diff(142_500) < 96));
    }

    #[test]
    fn extreme_paces_stay_within_the_file() {
        for (tempo, pitch) in [
            (1e-5, 1.0),
            (100.0, 1.0),
            (1.0, 1e6),
            (1.0, 1e-6),
            (1e4, 1e4),
        ] {
            for looped in [false, true] {
                let out = play(tape(knocks(), looped), 9_600, at(tempo, pitch));
                assert!(
                    out.iter().flatten().all(|x| x.abs() <= 1.3),
                    "{tempo} and {pitch}"
                );
            }
        }
        assert_eq!(play(tape(vec![], true), 10, at(0.5, 1.0)), [[0.0; 2]; 10]);
    }

    /// Where it leaves the file and where it goes on, each time it does not simply play on.
    fn jumps(tape: Tape, samples: usize, pace: Pace) -> Vec<(Stretch, Stretch)> {
        (0..samples)
            .scan(Stretch::START, |stretch, _| {
                let before = *stretch;
                *stretch = before.step(tape, pace, RATE).1;
                Some((before, *stretch))
            })
            .filter(|(before, after)| (after.at - before.at - pace.pitch).abs() > 1e-6)
            .collect()
    }

    /// Low tones that repeat after 1537 frames and are never alike in between.
    fn tones() -> Vec<Frame> {
        (0..15_370_u32)
            .map(|n| {
                let turn = approximate(n % 1_537) / 1_537.0 * std::f32::consts::TAU;
                [[7.0, 11.0, 16.0].map(|times| (turn * times).sin() / 3.0)]
                    .map(|all| all.iter().sum())
                    .repeat(2)
            })
            .map(|sides| [sides[0], sides[1]])
            .collect()
    }

    #[test]
    fn it_goes_on_at_the_very_frame_that_is_alike() {
        let search = Search {
            low: 4_900.0,
            middle: 5_300.0,
            high: 6_300.0,
            width: 720.0,
            faded: 960.0,
        };
        assert_eq!(search.best(tape(tones(), true), 4_000.0), Some(5_537.0));
    }

    #[test]
    fn of_two_places_that_are_as_good_it_takes_the_nearer_one() {
        let search = Search {
            low: 9_000.0,
            middle: 10_100.0,
            high: 11_200.0,
            width: 1_100.0,
            faded: 960.0,
        };
        assert_eq!(search.best(tape(tone(), true), 480.0), Some(10_080.0));
    }

    #[test]
    fn the_start_of_a_hit_is_played_whole_and_never_again() {
        let hits = knocks_and(|_| 0.0);
        for tempo in [0.5, 0.7, 1.4, 2.0] {
            let all = jumps(tape(hits.clone(), true), 90_000, Pace { tempo, pitch: 1.0 });
            assert!(all.len() > 8, "{} at {tempo}", all.len());
            for (before, after) in all
                .iter()
                .filter(|(before, after)| before.hits == after.hits)
            {
                let hit = tape(hits.clone(), true).hit(before.hits.saturating_sub(1));
                let hit = hit.unwrap_or(0.0);
                assert!(
                    before.at > hit + 959.0,
                    "left {} at {tempo}",
                    before.at - hit
                );
                assert!(
                    after.at > hit + 287.0,
                    "back to {} at {tempo}",
                    after.at - hit
                );
            }
        }
    }

    /// Knocks 12000 frames apart, with something under them.
    fn knocks_and(under: impl Fn(u32) -> f32) -> Vec<Frame> {
        (0..48_000_u32)
            .map(|n| {
                let since = approximate(n % 12_000);
                [0.2 * (since * 2.5).sin() * (-since / 400.0).exp() + under(n); 2]
            })
            .collect()
    }

    #[test]
    fn a_hit_starts_on_a_frame_where_the_sound_under_it_goes_on() {
        // 400 Hz.
        let under = |n: u32| 0.5 * (approximate(n % 120) / 120.0 * std::f32::consts::TAU).sin();
        let sound = tape(knocks_and(under), true);
        for tempo in [1.13, 1.37] {
            let all = jumps(sound, 200_000, Pace { tempo, pitch: 1.0 });
            let at_hits: Vec<_> = all
                .iter()
                .filter(|(before, after)| before.hits < after.hits)
                .collect();
            assert_ne!(at_hits.len(), 0, "none at {tempo}");
            for (before, after) in at_hits {
                assert!((after.at - after.at.round()).abs() < 1e-9, "{}", after.at);
                let apart = (after.at - 1.0 - before.at).rem_euclid(120.0);
                assert!(apart.min(120.0 - apart) < 8.0, "{apart} at {tempo}");
            }
        }
    }

    #[test]
    fn before_a_hit_it_never_cuts_from_one_sample_to_the_next() {
        // 75 Hz.
        let under = |n: u32| 0.5 * (approximate(n % 640) / 640.0 * std::f32::consts::TAU).sin();
        let sound = |apart: u32| {
            let frames = (0..96_000_u32).map(|n| {
                let since = approximate(n % apart);
                [0.2 * (since * 2.5).sin() * (-since / 400.0).exp() + under(n); 2]
            });
            tape(frames.collect(), true)
        };
        for apart in [6_000, 12_000] {
            let sound = sound(apart);
            for tempo in (66..=167_u32)
                .filter(|tempo| *tempo != 100)
                .map(|tempo| f64::from(tempo) / 100.0)
            {
                let all = jumps(sound, 96_000, Pace { tempo, pitch: 1.0 });
                let shortest = all.iter().map(|(_, after)| after.fade).min();
                assert!(shortest >= Some(72), "{shortest:?} at {tempo}");
            }
        }
    }

    #[test]
    fn it_goes_to_the_side_that_it_drifts_away_from() {
        for (tempo, side) in [(0.8, -1.0), (1.25, 1.0)] {
            let all = jumps(tape(tone(), true), 96_000, Pace { tempo, pitch: 1.0 });
            assert_ne!(all.len(), 0);
            for (_, after) in all {
                assert!((after.at - after.wanted) * side > 0.0, "{after:?}");
            }
        }
    }

    #[test]
    fn a_loop_slower_than_its_pitch_starts_with_a_bit_of_its_end() {
        // The first place that is alike is one round of the tones back, before the start.
        let pace = Pace {
            tempo: 0.5,
            pitch: 1.0,
        };
        let first = |looped| jumps(tape(tones(), looped), 4_800, pace)[0].1.at;
        assert!((-500.0..-300.0).contains(&first(true)), "{}", first(true));
        assert!(first(false) >= 0.0, "{}", first(false));
    }

    #[test]
    fn the_fade_into_a_hit_is_shorter_at_a_high_pitch() {
        let sound = tape(knocks_and(|_| 0.0), true);
        let due = Stretch {
            wanted: 12_000.0,
            at: 11_500.0,
            hits: 1,
            ..Stretch::START
        };
        let fade = |pitch| due.on_the_hit(sound, Pace { tempo: 1.0, pitch }, RATE).fade;
        assert_eq!([0.5, 1.0, 2.0, 8.0].map(fade), [72, 72, 36, 18]);
    }

    #[test]
    fn after_another_pitch_a_hit_still_starts_on_a_frame() {
        let sound = tape(knocks_and(|_| 0.0), true);
        let due = Stretch {
            wanted: 12_000.0,
            at: 11_500.3,
            hits: 1,
            ..Stretch::START
        };
        let now = due.on_the_hit(
            sound,
            Pace {
                tempo: 1.0,
                pitch: 1.0,
            },
            RATE,
        );
        assert_eq!((now.hits, now.at.fract()), (2, 0.0));
    }

    #[test]
    fn a_crossfade_starts_and_ends_gently() {
        let halves = (0..20_000_u32).map(|n| [if n < 10_000 { 0.0 } else { 1.0 }; 2]);
        let start = Stretch {
            at: 15_000.0,
            wanted: 15_000.0,
            from: 5_000.0,
            fade_left: 100,
            fade: 100,
            hits: 9,
            ..Stretch::START
        };
        let sound = tape(halves.collect(), false);
        let (levels, _) = (0..100).fold((Vec::new(), start), |(mut levels, now), _| {
            let (frame, next) = now.step(
                sound,
                Pace {
                    tempo: 1.0,
                    pitch: 1.0,
                },
                RATE,
            );
            levels.push(frame[0]);
            (levels, next)
        });
        assert!(levels[2] < 0.002 && levels[98] > 0.998, "{levels:?}");
        assert!((levels[50] - 0.5).abs() < 1e-3);
    }
}
