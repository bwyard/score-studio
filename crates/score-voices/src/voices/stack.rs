//! Several oscillators a little out of tune with each other, through one filter. Pads, supersaws, basses and
//! stabs are all this, with other settings.

use super::line::{EVERY, Line};
use super::strike::{CURVED, fall};
use super::synth::{Filter, Keep, Wave};
use super::{Note, decibels, has_ended, moved, resonance};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step};
use prime_random::prng_next;
use prime_signal::SvfState;

const MOST: usize = 8;
const CENTS: f32 = 1_200.0;
/// Oscillators below the note are this much closer than those above, so that the pairs do not beat together.
const UNEVEN: f32 = 0.977;
/// Where each oscillator starts, in turns. With any number of them, the first six overtones are about as loud together
/// as the sum of their power, so a short note never loses its low end. Found with a numerical search.
const STARTS: [f32; MOST] = [0.0, 0.94, 0.63, 0.15, 0.91, 0.16, 0.62, 0.06];
/// How much that differs from note to note, in turns.
const LOOSE: f32 = 0.03;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StackSettings {
    pub level: AdsrParams,
    /// Bright ones need less to be as loud as the others.
    volume: f32,
    wave: Wave,
    hz: f32,
    count: u8,
    /// Cents from the note to the outermost oscillator.
    detune: f32,
    /// How far apart the oscillators are between left and right, from 0 to 1.
    spread: f32,
    /// Level of a wave one octave down.
    sub: f32,
    sub_wave: Wave,
    /// How many times higher the waves are when `opens` is all the way up, if they start again with every wave of the
    /// note, and 0 if they do not.
    sync: f32,
    /// Semitones above the note that it starts at, and the seconds it takes to get there.
    pitch_from: f32,
    pitch_fall: f32,
    pub filter: Filter,
    /// Octaves the filter opens, and when.
    opening: f32,
    opens: AdsrParams,
}

const fn envelope(attack: f32, decay: f32, sustain: f32, release: f32) -> AdsrParams {
    AdsrParams {
        attack,
        decay,
        sustain,
        release,
    }
}

const fn low(hz: f32, q: f32) -> Filter {
    Filter {
        keep: Keep::Low,
        hz,
        q,
    }
}

const PLAIN: StackSettings = StackSettings {
    level: envelope(0.01, 0.1, 0.8, 0.3),
    volume: 1.0,
    wave: Wave::Saw,
    hz: 220.0,
    count: 1,
    detune: 0.0,
    spread: 0.0,
    sub: 0.0,
    sub_wave: Wave::Sine,
    sync: 0.0,
    pitch_from: 0.0,
    pitch_fall: 0.05,
    filter: low(2_000.0, 0.8),
    opening: 0.0,
    opens: envelope(0.01, 0.3, 0.3, 0.3),
};

const SUPERSAW: StackSettings = StackSettings {
    count: 7,
    detune: 22.0,
    spread: 1.0,
    filter: low(15_000.0, 0.7),
    ..PLAIN
};
const PAD: StackSettings = StackSettings {
    level: envelope(0.3, 0.2, 0.8, 1.2),
    count: 6,
    detune: 12.0,
    spread: 0.9,
    filter: low(700.0, 0.8),
    opening: 1.5,
    opens: envelope(0.8, 1.0, 0.6, 1.2),
    ..PLAIN
};
const WOBBLE: StackSettings = StackSettings {
    count: 4,
    detune: 14.0,
    spread: 0.3,
    sub: 0.6,
    filter: low(500.0, 2.0),
    ..PLAIN
};
const STAB: StackSettings = StackSettings {
    level: envelope(0.002, 0.25, 0.0, 0.08),
    count: 5,
    detune: 10.0,
    spread: 0.5,
    filter: low(700.0, 1.5),
    opening: 2.5,
    opens: envelope(0.001, 0.15, 0.0, 0.1),
    ..PLAIN
};
/// Two saws that beat against each other, and a sine below them that keeps the low end while they cancel out.
const REESE: StackSettings = StackSettings {
    level: envelope(0.01, 0.2, 1.0, 0.12),
    hz: 55.0,
    count: 2,
    detune: 25.0,
    spread: 0.5,
    sub: 0.4,
    filter: low(1_400.0, 1.1),
    ..PLAIN
};
/// Saws with a gap that moves, and a square below them, that fall into their note.
const HOOVER: StackSettings = StackSettings {
    level: envelope(0.006, 0.2, 1.0, 0.18),
    volume: 0.36,
    wave: Wave::Gapped,
    hz: 110.0,
    count: 3,
    detune: 17.0,
    spread: 0.7,
    sub: 0.8,
    sub_wave: Wave::Square,
    pitch_from: 7.0,
    pitch_fall: 0.15,
    filter: low(8_000.0, 0.8),
    ..PLAIN
};
/// Two saws that start again with every wave of the note. How high they are sets which overtones stand out.
const SYNC_LEAD: StackSettings = StackSettings {
    level: envelope(0.003, 0.2, 0.85, 0.12),
    count: 2,
    detune: 7.0,
    spread: 0.4,
    sync: 6.0,
    filter: low(9_000.0, 0.8),
    opens: envelope(0.001, 0.9, 0.3, 0.2),
    ..PLAIN
};
/// A recipe, by the name of its instrument.
fn recipe(name: &str) -> Option<StackSettings> {
    Some(match name {
        "supersaw" => SUPERSAW,
        "pad" => PAD,
        "wobble" => WOBBLE,
        "reese" => REESE,
        "stab" => STAB,
        "hoover" => HOOVER,
        "synclead" => SYNC_LEAD,
        "wavetable" => StackSettings {
            wave: Wave::Morph,
            count: 3,
            detune: 6.0,
            spread: 0.4,
            filter: low(6_000.0, 0.7),
            ..PLAIN
        },
        _ => return None,
    })
}

impl StackSettings {
    pub fn read(name: &str, params: Params) -> Option<Self> {
        let usual = recipe(name)?;
        let only = |names: &[&str], usual: f32, read: &dyn Fn(f32) -> f32| {
            if names.contains(&name) {
                read(usual)
            } else {
                usual
            }
        };
        Some(Self {
            level: params.group("envelope").envelope(usual.level),
            // One oscillator has nothing to be out of tune with.
            detune: if usual.count > 1 {
                params.number_or("detune", 0.0..=CENTS, usual.detune)
            } else {
                usual.detune
            },
            sub: only(&["reese", "hoover"], usual.sub, &|usual| {
                params.number_or("sub", 0.0..=1.0, usual)
            }),
            sync: only(&["synclead"], usual.sync, &|usual| {
                params.number_or("sync", 1.0..=16.0, usual)
            }),
            opens: if name == "synclead" {
                params.group("syncAdsr").envelope(usual.opens)
            } else {
                usual.opens
            },
            pitch_from: only(&["hoover", "synclead"], usual.pitch_from, &|usual| {
                params.number_or("pitchFrom", -48.0..=48.0, usual)
            }),
            pitch_fall: only(&["hoover", "synclead"], usual.pitch_fall, &|usual| {
                params.seconds_or("pitchFall", usual)
            }),
            filter: moved_filter(params, usual.filter),
            ..usual
        })
    }

    /// `unison` counts pairs, and the filter opens by a number of Hz.
    pub fn subsynth(params: Params) -> Self {
        let filter = params.group("filter");
        let place = Filter::read_or(
            filter,
            Filter {
                hz: 800.0,
                ..Filter::PLAIN
            },
        );
        let depth = filter.number_or("envDepth", 0.0..=20_000.0, 800.0);
        let pairs = params.number_of("unison", &[1.0, 2.0, 4.0], 1.0);
        Self {
            level: params.group("envelope").envelope(PLAIN.level),
            wave: Wave::read(params),
            hz: params.number_or("frequency", 1.0..=20_000.0, PLAIN.hz),
            count: if pairs < 2.0 {
                2
            } else if pairs < 4.0 {
                4
            } else {
                8
            },
            // The setting is the distance between the outermost two.
            detune: params.number_or("detune", 0.0..=CENTS, 8.0) / 2.0,
            spread: 0.3,
            filter: place,
            opening: ((place.hz + depth) / place.hz).log2(),
            opens: filter.group("adsr").envelope(PLAIN.opens),
            ..PLAIN
        }
    }

    /// How far apart oscillators are tuned with `times` the detune, and where they stand from -1 (left) to 1.
    fn places(&self, times: f32) -> [(f32, f32); MOST] {
        let last = approximate(u32::from(self.count).max(2) - 1);
        let mut number = 0_u32;
        [(); MOST].map(|()| {
            let place = 2.0 * approximate(number) / last - 1.0;
            // Neighbours in pitch stand on opposite sides.
            let side = if number.is_multiple_of(2) { -1.0 } else { 1.0 };
            number += 1;
            let cents = times * self.detune * if place < 0.0 { place * UNEVEN } else { place };
            ((cents / CENTS).exp2(), side * self.spread * place.abs())
        })
    }
}

fn moved_filter(params: Params, usual: Filter) -> Filter {
    let filter = params.group("filter");
    Filter {
        hz: filter.number_or("frequency", 1.0..=20_000.0, usual.hz),
        q: filter
            .number_like("Q", -30.0..=30.0, decibels(usual.q))
            .map_or(usual.q, resonance),
        ..usual
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Oscillator {
    /// Its pitch as a share of the note.
    ratio: f32,
    phase: f32,
    sides: Frame,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stack {
    settings: StackSettings,
    hz: f32,
    pub age: u32,
    /// Where in its way a morphing wave is when the note starts, in seconds. The others start over with every note.
    began: f32,
    oscillators: [Oscillator; MOST],
    /// How far a movement has their detune, as a share of the setting.
    apart: f32,
    sub: f32,
    filters: [SvfState; 2],
    level: AdsrState,
    open: AdsrState,
    /// Where the wave, the level and the filter are, and where they go before the next look.
    wave: Wave,
    /// How many times higher a wave is that starts again.
    multiple: Line,
    /// Pitch envelope, as a multiple.
    pitch: Line,
    gain: Line,
    opening: Line,
    q: Line,
    pub gate: u32,
}

impl Stack {
    pub fn start(settings: StackSettings, note: Note) -> Self {
        // As loud together as one alone.
        let share = approximate(u32::from(settings.count)).sqrt().recip();
        let mut seed = note.seed;
        let places = settings.places(1.0);
        Self {
            settings,
            hz: note.frequency.unwrap_or(settings.hz),
            age: 0,
            began: if settings.wave == Wave::Gapped {
                0.0
            } else {
                Wave::place(note.time)
            },
            oscillators: std::array::from_fn(|n| {
                let (ratio, side) = places.get(n).copied().unwrap_or_default();
                let start = STARTS.get(n).copied().unwrap_or_default();
                let (draw, next) = prng_next(seed);
                seed = next;
                Oscillator {
                    ratio,
                    phase: (start + LOOSE * draw).fract(),
                    sides: [share * (1.0 - side), share * (1.0 + side)],
                }
            }),
            apart: 1.0,
            sub: 0.0,
            filters: [SvfState::REST; 2],
            level: AdsrState::IDLE,
            open: AdsrState::IDLE,
            wave: settings.wave,
            multiple: Line::at(1.0),
            pitch: Line::at((settings.pitch_from / 12.0).exp2()),
            gain: Line::at(0.0),
            opening: Line::at(0.0),
            q: Line::at(settings.filter.q),
            gate: note.gate,
        }
    }

    /// Work out where everything that changes slowly will be after the next [`EVERY`] samples.
    fn look_ahead(self, sample_rate: f32, motion: Motion) -> Self {
        let settings = &self.settings;
        let dt = approximate(EVERY) / sample_rate;
        let held = self.gate > 0;
        let (open, opened) = adsr_curve_step(self.open, &settings.opens, CURVED, held, dt);
        let (gain, level) = adsr_curve_step(self.level, &settings.level, CURVED, held, dt);
        let opening = |open: f32| {
            let octaves = (settings.opening * open).exp2();
            let hz = moved(settings.filter.hz, motion.filter * octaves);
            Filter::opening(hz, sample_rate)
        };
        let q = settings.filter.resonating(motion.resonance).q;
        let (before, q_before) = if self.age == 0 {
            (Line::at(opening(0.0)), Line::at(q))
        } else {
            (self.opening, self.q)
        };
        let seconds = approximate(self.age.saturating_add(EVERY)) / sample_rate;
        let above = fall(
            settings.pitch_from,
            0.0,
            settings.pitch_fall,
            CURVED,
            seconds,
        );
        Self {
            multiple: self.multiple.towards(1.0 + (settings.sync - 1.0) * open),
            pitch: self.pitch.towards((above / 12.0).exp2()),
            wave: settings
                .wave
                .at(self.began + approximate(self.age) / sample_rate),
            gain: self.gain.towards(gain * settings.volume),
            opening: before.towards(opening(open)),
            q: q_before.towards(q),
            level,
            open: opened,
            ..self
        }
    }

    fn detuned(self, times: f32) -> Self {
        if (times - self.apart).abs() < f32::EPSILON {
            return self;
        }
        let mut oscillators = self.oscillators;
        for (oscillator, (ratio, _)) in oscillators.iter_mut().zip(self.settings.places(times)) {
            oscillator.ratio = ratio;
        }
        Self {
            oscillators,
            apart: times,
            ..self
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (Frame, Option<Self>) {
        let now = if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return ([0.0; 2], None);
            }
            self.look_ahead(sample_rate, motion).detuned(motion.detune)
        } else {
            self
        };
        let settings = &now.settings;
        let hz = moved(now.hz, motion.pitch * now.pitch.now());
        let wave = if settings.sync > 0.0 {
            Wave::Synced(now.multiple.now())
        } else {
            now.wave
        };
        let mut oscillators = now.oscillators;
        let [left, right] = oscillators
            .iter_mut()
            .take(usize::from(settings.count))
            .fold([0.0; 2], |[left, right], oscillator| {
                let (tone, phase) = wave.step(oscillator.phase, hz * oscillator.ratio, sample_rate);
                oscillator.phase = phase;
                let [a, b] = oscillator.sides;
                [left + tone * a, right + tone * b]
            });
        let (low, sub) = if settings.sub > 0.0 {
            let (low, sub) = settings.sub_wave.step(now.sub, hz / 2.0, sample_rate);
            (low * settings.sub, sub)
        } else {
            (0.0, now.sub)
        };
        let [a, b] = now.filters;
        let opening = now.opening.now();
        let filter = Filter {
            q: now.q.now(),
            ..settings.filter
        };
        let (left, a) = filter.step_open(a, left, opening);
        let (right, b) = if settings.spread > 0.0 {
            filter.step_open(b, right, opening)
        } else {
            (left, b)
        };
        let gain = now.gain.now();
        let next = Self {
            age: now.age.saturating_add(1),
            oscillators,
            sub,
            filters: [a, b],
            multiple: now.multiple.next(),
            pitch: now.pitch.next(),
            gain: now.gain.next(),
            opening: now.opening.next(),
            q: now.q.next(),
            gate: now.gate.saturating_sub(1),
            ..now
        };
        (
            [left + low, right + low].map(|side| side * gain),
            Some(next),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn read(name: &str, params: &Value) -> StackSettings {
        StackSettings::read(name, Params::new(params.as_object().expect("settings")))
            .expect("a recipe")
    }

    #[test]
    fn oscillators_reach_the_detune_on_both_sides_of_the_note_and_stand_left_and_right() {
        let settings = read("supersaw", &json!({ "detune": 100 }));
        let places = settings.places(1.0);
        let [first, .., last, _] = places;
        assert!((last.0 - (1.0_f32 / 12.0).exp2()).abs() < 1e-5);
        assert!((first.0 - (-0.0977_f32 / 1.2).exp2()).abs() < 1e-5);
        let middle: Vec<_> = places
            .iter()
            .filter(|(ratio, _)| (ratio - 1.0).abs() < 1e-6)
            .collect();
        assert_eq!(middle, [&(1.0, 0.0)]);
        let sides: f32 = places.iter().take(7).map(|(_, side)| side).sum();
        assert!(sides.abs() < 1.7, "{sides}");
        assert!(places.iter().take(7).any(|(_, side)| *side < -0.5));
        assert!(places.iter().take(7).any(|(_, side)| *side > 0.5));
    }

    #[test]
    fn a_setting_of_the_filter_leaves_the_others_alone() {
        let filter = |params: Value| {
            StackSettings::subsynth(Params::new(params.as_object().expect("settings"))).filter
        };
        let usual = filter(json!({}));
        assert_eq!(filter(json!({ "filter": { "envDepth": 800 } })), usual);
        assert_eq!(filter(json!({ "filter": { "Q": 5 } })).hz, usual.hz);
        assert_eq!(filter(json!({ "filter": { "frequency": 300 } })).q, usual.q);
    }

    #[test]
    fn a_note_starts_where_it_falls_from() {
        let note = Note {
            frequency: Some(220.0),
            bend: 1.0,
            gate: 4_800,
            velocity: 1.0,
            accent: false,
            slide: false,
            seed: 1,
            time: 0.0,
        };
        for (semitones, times) in [(12.0, 2.0), (-12.0, 0.5), (0.0, 1.0)] {
            let settings = read("hoover", &json!({ "pitchFrom": semitones }));
            assert_eq!(Stack::start(settings, note).pitch.now(), times);
        }
    }

    #[test]
    fn unison_counts_pairs() {
        for (pairs, count) in [(1, 2), (2, 4), (4, 8)] {
            let params = json!({ "unison": pairs });
            let settings =
                StackSettings::subsynth(Params::new(params.as_object().expect("settings")));
            assert_eq!(settings.count, count);
        }
    }
}
