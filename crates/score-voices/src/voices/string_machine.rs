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

/// How much faster a late copy runs at a time in the song, and how many seconds late that has made it.
fn swing(time: f64, place: f32) -> (f32, f32) {
    SWINGS
        .iter()
        .fold((1.0, 0.0), |(ratio, late), (rate, bend)| {
            let turn = (narrow((time * rate).fract()) + place).fract();
            let round = std::f32::consts::TAU * narrow(*rate);
            (
                ratio - bend * lfo_sine((turn + 0.25).fract()),
                late + bend / round * lfo_sine(turn),
            )
        })
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Copied {
    /// Of the saw an octave below the note. The others are in step with it.
    phase: f32,
    ratio: Line,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StringMachine {
    settings: StringMachineSettings,
    hz: f32,
    pub age: u32,
    /// Seconds into the round of the swings when the note starts.
    began: f64,
    /// The note itself, and its two late copies.
    copies: [Copied; 3],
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
        let hz = note.frequency.unwrap_or(220.0);
        let began = note.time.rem_euclid(AROUND);
        let (draw, _) = prng_next(note.seed);
        let copy = |place: f32, ahead: f32| {
            let (ratio, late) = swing(began, place);
            Copied {
                phase: (draw + ahead - (hz * note.bend / 2.0 * late).fract()).rem_euclid(1.0),
                ratio: Line::at(ratio),
            }
        };
        let itself = Copied {
            phase: draw,
            ratio: Line::at(1.0),
        };
        Self {
            settings,
            hz,
            age: 0,
            began,
            copies: [
                itself,
                copy(0.0, AHEAD / 2.0),
                copy(APART, 1.0 - AHEAD / 2.0),
            ],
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
        let after = f64::from(self.age.saturating_add(EVERY)) / f64::from(sample_rate);
        for (copy, place) in self.copies.iter_mut().skip(1).zip([0.0, APART]) {
            copy.ratio = copy.ratio.towards(swing(self.began + after, place).0);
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
        let [itself, first, second] = self.copies.each_mut().map(|copy| {
            let low = hz / 2.0 * copy.ratio.now();
            let (mut sum, mut times) = (0.0, 1.0);
            for register in registers {
                if register.now() > 0.0 {
                    let phase = (copy.phase * times).fract();
                    sum += register.now() * saw_step(phase, low * times, sample_rate).0;
                }
                times *= 2.0;
            }
            copy.phase = (copy.phase + low / sample_rate).fract();
            copy.ratio = copy.ratio.next();
            sum
        });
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
    use super::*;

    #[test]
    fn a_late_copy_bends_as_fast_as_it_gets_later() {
        for place in [0.0, APART] {
            for n in 0..800_u32 {
                let time = f64::from(n) / 100.0;
                let late = |time: f64| f64::from(swing(time, place).1);
                let slope = (late(time + 0.001) - late(time - 0.001)) / 0.002;
                let ratio = f64::from(swing(time, place).0);
                assert!((ratio - (1.0 - slope)).abs() < 1e-4, "{time}: {ratio}");
            }
        }
    }

    #[test]
    fn the_ensemble_comes_around() {
        for time in [0.0, 0.3, 1.7, 7.9] {
            let [now, then] = [time, time + 96.0].map(|time| swing(time, 0.0));
            assert!((now.0 - then.0).abs() < 1e-6 && (now.1 - then.1).abs() < 1e-8);
        }
        // The copies are never bent the same way by as much.
        assert!((swing(0.0, 0.0).0 - swing(0.0, APART).0).abs() > 0.005);
    }
}
