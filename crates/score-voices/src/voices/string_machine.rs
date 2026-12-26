//! A string machine as they were built in the 1970s: saws an octave apart, always in step because they are divided from
//! one clock, a slow swell, and an ensemble.
//!
//! The ensemble of such a machine sends the sound through delays that get longer and shorter, one swing slow and one fast.
//! A saw that is late is the same saw at another place in its wave, so here no sound is kept: each late copy is a saw of
//! its own that runs a little faster and slower. The swings follow the time in the song, so a whole chord moves as one.

use super::line::{EVERY, Line};
use super::strike::CURVED;
use super::synth::{Filter, Keep};
use super::{Note, has_ended, moved};
use crate::convert::{approximate, narrow};
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step, lfo_sine, saw_step};
use prime_random::prng_next;
use prime_signal::SvfState;
use std::f32::consts::TAU;

/// How often the ensemble swings in a second, and how far that bends the pitch, as a share of it.
const SWINGS: [(f64, f32); 2] = [(0.625, 0.0046), (6.0, 0.0029)];
/// Seconds after which both swings are where they were.
const AROUND: f64 = 8.0;
/// How far the second late copy is behind the first in its swings, as a share of a round, and how far each is from the
/// note itself. The second one is as far on the other side.
const APART: f32 = 1.0 / 3.0;
const AHEAD: f32 = 0.1;
/// How much of the late copy of one side is heard on the other.
const ACROSS: f32 = 0.4;
/// Cutoff of the filter with `brightness` at 0, in Hz, and how many octaves higher it is at 1.
const DARKEST: f32 = 700.0;
const BRIGHTER: f32 = 4.2;
/// How many times higher than the note the cutoff is at least.
const ABOVE: f32 = 1.5;
/// So that it is about as loud as the other instruments.
const LEVEL: f32 = 0.85;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StringMachineSettings {
    pub level: AdsrParams,
    /// Levels of the saws an octave below the note, at it and an octave above.
    registers: [f32; 3],
    ensemble: f32,
    brightness: f32,
}

impl StringMachineSettings {
    pub fn read(params: Params) -> Self {
        let share = |name: &str, usual: f32| params.number(name, 0.0..=1.0).unwrap_or(usual);
        Self {
            level: params.group("envelope").envelope(AdsrParams {
                attack: 0.25,
                decay: 0.3,
                sustain: 0.9,
                release: 0.6,
            }),
            registers: [
                share("cello", 0.0),
                share("viola", 1.0),
                share("violin", 0.6),
            ],
            ensemble: share("ensemble", 0.8),
            brightness: share("brightness", 0.5),
        }
    }
}

/// How many seconds late a copy is at a time in the song. It runs faster while that gets less, and slower while it grows.
fn late(time: f64, place: f32) -> f32 {
    SWINGS
        .iter()
        .map(|(rate, bend)| {
            let turn = (narrow((time * rate).fract()) + place).fract();
            bend / (TAU * narrow(*rate)) * lfo_sine(turn)
        })
        .sum()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StringMachine {
    settings: StringMachineSettings,
    hz: f32,
    pub age: u32,
    /// Seconds into the round of the swings when the note starts.
    began: f64,
    /// Of the saw an octave below the note. The others are in step with it.
    phase: f32,
    /// How far each late copy is behind, in waves of that saw. It comes from the time alone, so the copies never drift away
    /// from the note.
    behind: [Line; 2],
    registers: [Line; 3],
    /// Levels of the note and of a late copy.
    dry: Line,
    late: Line,
    filters: [SvfState; 2],
    opening: Line,
    gain: Line,
    level: AdsrState,
    pub gate: u32,
}

impl StringMachine {
    pub fn start(settings: StringMachineSettings, note: Note) -> Self {
        let (phase, _) = prng_next(note.seed);
        Self {
            settings,
            hz: note.frequency.unwrap_or(220.0),
            age: 0,
            began: note.time.rem_euclid(AROUND),
            phase,
            behind: [Line::default(); 2],
            registers: [Line::default(); 3],
            dry: Line::default(),
            late: Line::default(),
            filters: [SvfState::REST; 2],
            opening: Line::default(),
            gain: Line::at(0.0),
            level: AdsrState::IDLE,
            gate: note.gate,
        }
    }

    /// Work out where everything that changes slowly will be after the next [`EVERY`] samples.
    fn look_ahead(&mut self, hz: f32, sample_rate: f32, motion: Motion) {
        let settings = self.settings;
        let is_first = self.age == 0;
        let to = |line: Line, target: f32| {
            if is_first {
                Line::at(target)
            } else {
                line.towards(target)
            }
        };
        let seconds = |age: u32| f64::from(age) / f64::from(sample_rate);
        let (now, then) = (seconds(self.age), seconds(self.age.saturating_add(EVERY)));
        let places = [(0.0, AHEAD), (APART, -AHEAD)];
        for (behind, (place, ahead)) in self.behind.iter_mut().zip(places) {
            let waves = |time: f64| hz / 2.0 * late(self.began + time, place) - ahead / 2.0;
            let from = if is_first {
                Line::at(waves(now))
            } else {
                *behind
            };
            *behind = from.towards(waves(then));
        }
        let all = settings
            .registers
            .iter()
            .map(|level| level * level)
            .sum::<f32>();
        let share = all.max(1.0).sqrt().recip();
        let mut pitch = hz / 2.0;
        for (register, level) in self.registers.iter_mut().zip(settings.registers) {
            // Towards the highest pitch there is room for, a register falls silent.
            let room = (5.0 * (1.0 - pitch / (0.5 * sample_rate).min(20_000.0))).clamp(0.0, 1.0);
            *register = to(*register, share * level * room);
            pitch *= 2.0;
        }
        let late = (settings.ensemble * motion.detune).clamp(0.0, 1.0);
        let dry = (1.0 + late * late * (1.0 + ACROSS * ACROSS)).sqrt().recip();
        self.dry = to(self.dry, dry);
        self.late = to(self.late, dry * late);
        let cutoff = DARKEST * (BRIGHTER * settings.brightness).exp2();
        let cutoff = moved(cutoff.max(ABOVE * hz), motion.filter);
        self.opening = to(self.opening, Filter::opening(cutoff, sample_rate));
        let seconds = approximate(EVERY) / sample_rate;
        let (gain, level) =
            adsr_curve_step(self.level, &settings.level, CURVED, self.gate > 0, seconds);
        self.level = level;
        self.gain = self.gain.towards(gain * LEVEL);
    }

    /// The next frame, or none once the note is over.
    #[inline]
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<Frame> {
        const FILTER: Filter = Filter {
            keep: Keep::Low,
            hz: DARKEST,
            q: std::f32::consts::FRAC_1_SQRT_2,
        };
        let hz = moved(self.hz, motion.pitch);
        if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return None;
            }
            self.look_ahead(hz, sample_rate, motion);
        }
        let registers = self.registers;
        let step = hz / 2.0 / sample_rate;
        let saws = |phase: f32, step: f32| {
            let (mut sum, mut times) = (0.0, 1.0);
            for register in registers {
                if register.now() > 0.0 {
                    let phase = phase * times;
                    let phase = phase - phase.floor();
                    sum +=
                        register.now() * saw_step(phase, step * times * sample_rate, sample_rate).0;
                }
                times *= 2.0;
            }
            sum
        };
        let itself = saws(self.phase, step);
        let [first, second] = self
            .behind
            .map(|behind| saws(self.phase - behind.now(), step - behind.step()));
        self.phase = (self.phase + step).fract();
        self.behind = self.behind.map(Line::next);
        let (dry, late, opening) = (self.dry.now(), self.late.now(), self.opening.now());
        let sides = [
            itself * dry + (first + ACROSS * second) * late,
            itself * dry + (second + ACROSS * first) * late,
        ];
        let gain = self.gain.now();
        let mut frame = [0.0; 2];
        for ((out, side), state) in frame.iter_mut().zip(sides).zip(&mut self.filters) {
            let (kept, next) = FILTER.step_open(*state, side, opening);
            *state = next;
            *out = kept * gain;
        }
        for line in self.registers.iter_mut().chain([
            &mut self.dry,
            &mut self.late,
            &mut self.opening,
            &mut self.gain,
        ]) {
            *line = line.next();
        }
        self.age = self.age.saturating_add(1);
        self.gate = self.gate.saturating_sub(1);
        Some(frame)
    }
}

#[cfg(test)]
mod tests {
    use super::super::Voice;
    use super::*;
    use serde_json::json;

    const RATE: f32 = 48_000.0;

    fn start(hz: f32, bend: f32, time: f64) -> StringMachine {
        let params = json!({ "ensemble": 1, "envelope": { "attack": 0, "sustain": 1 } });
        let settings =
            StringMachineSettings::read(Params::new(params.as_object().expect("settings")));
        StringMachine::start(
            settings,
            Note {
                frequency: Some(hz),
                bend,
                gate: u32::MAX,
                velocity: 1.0,
                accent: false,
                slide: false,
                seed: 7,
                time,
            },
        )
    }

    fn heard(voice: &mut StringMachine, motion: Motion, samples: u32) -> Vec<Frame> {
        (0..samples)
            .map(|_| voice.step(RATE, motion).expect("a held note"))
            .collect()
    }

    fn at(time: f64) -> Vec<Frame> {
        heard(&mut start(220.0, 1.0, time), Motion::STILL, 4_800)
    }

    #[test]
    fn the_ensemble_is_where_the_song_is_and_comes_around_after_8_seconds() {
        for time in [0.0, 1.25, 5.5] {
            assert_eq!(at(time), at(time + 8.0), "{time} s");
            for later in [1.0, 4.0, 7.0] {
                assert_ne!(at(time), at(time + later), "{time} s and {later} more");
            }
        }
    }

    #[test]
    fn a_moved_note_starts_as_the_one_it_is_moved_to() {
        let up = Motion {
            pitch: 2.0,
            ..Motion::STILL
        };
        assert_eq!(
            heard(&mut start(220.0, 2.0, 1.25), up, 4_800),
            heard(&mut start(440.0, 1.0, 1.25), Motion::STILL, 4_800)
        );
    }

    /// The place of a copy comes from the time alone, so nothing adds up while a key is held.
    #[test]
    fn the_copies_are_as_late_after_hours_as_at_first() {
        for (began, age) in [
            (0.0, 48_000 * 60),
            (3.3, u32::MAX - 15),
            (7.0, (1 << 31) + 160),
        ] {
            let mut voice = Voice::StringMachine(start(55.0, 1.0, began));
            if let Voice::StringMachine(voice) = &mut voice {
                heard(voice, Motion::STILL, 16);
                voice.age = age;
            }
            voice.hold(RATE);
            let Voice::StringMachine(mut voice) = voice else {
                panic!("another voice");
            };
            heard(&mut voice, Motion::STILL, 16);
            let time = began + f64::from(age / 16 + 1) * 16.0 / f64::from(RATE);
            for ((behind, place), ahead) in
                voice.behind.iter().zip([0.0, APART]).zip([AHEAD, -AHEAD])
            {
                let wanted = 27.5 * late(time, place) - ahead / 2.0;
                assert!(
                    (behind.now() - wanted).abs() < 1e-5,
                    "{age}: {behind:?}, not {wanted}"
                );
            }
        }
    }

    #[test]
    fn a_copy_bends_by_at_most_13_cents() {
        for place in [0.0, APART] {
            let most = (0..8_000_u32)
                .map(|n| f64::from(n) / 1_000.0)
                .map(|time| {
                    f64::from(late(time + 0.001, place) - late(time - 0.001, place)) / 0.002
                })
                .fold(0.0, |most: f64, bend| most.max(bend.abs()));
            assert!((0.007..0.0076).contains(&most), "{most}");
        }
    }
}
