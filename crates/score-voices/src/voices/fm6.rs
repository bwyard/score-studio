//! Six operators, each a wave with its own pitch and envelope, that bend the phase of each other or are heard.
//! Electric pianos, bells, basses, brass and organs.

use super::fm::{HIGHEST, turned};
use super::line::{EVERY, Line};
use super::strike::{CURVED, fall};
use super::{Note, has_ended};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step, lfo_sine};
use std::f32::consts::{FRAC_1_PI, TAU};

const OPERATORS: usize = 6;

/// Which operators bend which. Sets of operators are bits, the lowest for operator 1.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Layout {
    /// Those that bend each operator. They always have a higher number.
    bent_by: [u8; OPERATORS],
    heard: u8,
    /// The loop: the last sound of one operator bends another, or itself.
    from: u8,
    to: u8,
}

const fn of(operators: &[u8]) -> u8 {
    match operators {
        [] => 0,
        [first, others @ ..] => (1 << (*first - 1)) | of(others),
    }
}

const fn layout(bent_by: [u8; OPERATORS], heard: u8, from: u8, to: u8) -> Layout {
    Layout {
        bent_by,
        heard,
        from: from - 1,
        to: to - 1,
    }
}

const fn has(operators: u8, one: u8) -> bool {
    operators & (1 << one) != 0
}

/// In the order that the synthesizers of the eighties number them, from 1.
#[rustfmt::skip]
const LAYOUTS: [Layout; 32] = [
    layout([of(&[2]), 0, of(&[4]), of(&[5]), of(&[6]), 0], of(&[1, 3]), 6, 6),
    layout([of(&[2]), 0, of(&[4]), of(&[5]), of(&[6]), 0], of(&[1, 3]), 2, 2),
    layout([of(&[2]), of(&[3]), 0, of(&[5]), of(&[6]), 0], of(&[1, 4]), 6, 6),
    layout([of(&[2]), of(&[3]), 0, of(&[5]), of(&[6]), 0], of(&[1, 4]), 4, 6),
    layout([of(&[2]), 0, of(&[4]), 0, of(&[6]), 0], of(&[1, 3, 5]), 6, 6),
    layout([of(&[2]), 0, of(&[4]), 0, of(&[6]), 0], of(&[1, 3, 5]), 5, 6),
    layout([of(&[2]), 0, of(&[4, 5]), 0, of(&[6]), 0], of(&[1, 3]), 6, 6),
    layout([of(&[2]), 0, of(&[4, 5]), 0, of(&[6]), 0], of(&[1, 3]), 4, 4),
    layout([of(&[2]), 0, of(&[4, 5]), 0, of(&[6]), 0], of(&[1, 3]), 2, 2),
    layout([of(&[2]), of(&[3]), 0, of(&[5, 6]), 0, 0], of(&[1, 4]), 3, 3),
    layout([of(&[2]), of(&[3]), 0, of(&[5, 6]), 0, 0], of(&[1, 4]), 6, 6),
    layout([of(&[2]), 0, of(&[4, 5, 6]), 0, 0, 0], of(&[1, 3]), 2, 2),
    layout([of(&[2]), 0, of(&[4, 5, 6]), 0, 0, 0], of(&[1, 3]), 6, 6),
    layout([of(&[2]), 0, of(&[4]), of(&[5, 6]), 0, 0], of(&[1, 3]), 6, 6),
    layout([of(&[2]), 0, of(&[4]), of(&[5, 6]), 0, 0], of(&[1, 3]), 2, 2),
    layout([of(&[2, 3, 5]), 0, of(&[4]), 0, of(&[6]), 0], of(&[1]), 6, 6),
    layout([of(&[2, 3, 5]), 0, of(&[4]), 0, of(&[6]), 0], of(&[1]), 2, 2),
    layout([of(&[2, 3, 4]), 0, 0, of(&[5]), of(&[6]), 0], of(&[1]), 3, 3),
    layout([of(&[2]), of(&[3]), 0, of(&[6]), of(&[6]), 0], of(&[1, 4, 5]), 6, 6),
    layout([of(&[3]), of(&[3]), 0, of(&[5, 6]), 0, 0], of(&[1, 2, 4]), 3, 3),
    layout([of(&[3]), of(&[3]), 0, of(&[6]), of(&[6]), 0], of(&[1, 2, 4, 5]), 3, 3),
    layout([of(&[2]), 0, of(&[6]), of(&[6]), of(&[6]), 0], of(&[1, 3, 4, 5]), 6, 6),
    layout([0, of(&[3]), 0, of(&[6]), of(&[6]), 0], of(&[1, 2, 4, 5]), 6, 6),
    layout([0, 0, of(&[6]), of(&[6]), of(&[6]), 0], of(&[1, 2, 3, 4, 5]), 6, 6),
    layout([0, 0, 0, of(&[6]), of(&[6]), 0], of(&[1, 2, 3, 4, 5]), 6, 6),
    layout([0, of(&[3]), 0, of(&[5, 6]), 0, 0], of(&[1, 2, 4]), 6, 6),
    layout([0, of(&[3]), 0, of(&[5, 6]), 0, 0], of(&[1, 2, 4]), 3, 3),
    layout([of(&[2]), 0, of(&[4]), of(&[5]), 0, 0], of(&[1, 3, 6]), 5, 5),
    layout([0, 0, of(&[4]), 0, of(&[6]), 0], of(&[1, 2, 3, 5]), 6, 6),
    layout([0, 0, of(&[4]), of(&[5]), 0, 0], of(&[1, 2, 3, 6]), 5, 5),
    layout([0, 0, 0, 0, of(&[6]), 0], of(&[1, 2, 3, 4, 5]), 6, 6),
    layout([0, 0, 0, 0, 0, 0], of(&[1, 2, 3, 4, 5, 6]), 6, 6),
];

#[derive(Clone, Copy, Debug, PartialEq)]
enum Wave {
    Sine,
    /// Only the upper half of a sine, with silence in between.
    Half,
    /// A sine with its lower half turned up.
    Full,
    Triangle,
}

const WAVES: [(&str, Wave); 4] = [
    ("sine", Wave::Sine),
    ("half", Wave::Half),
    ("full", Wave::Full),
    ("triangle", Wave::Triangle),
];

impl Wave {
    /// `shape` goes from a sine at 0 to all of the wave at 1. Centred, so none of them moves the pitch or the speaker.
    fn at(self, phase: f32, shape: f32) -> f32 {
        let sine = lfo_sine(turned(phase));
        let wave = match self {
            Self::Sine => return sine,
            Self::Half => sine.max(0.0) - FRAC_1_PI,
            Self::Full => sine.abs() - 2.0 * FRAC_1_PI,
            Self::Triangle => 1.0 - 4.0 * (turned(phase + 0.25) - 0.5).abs(),
        };
        sine + (wave - sine) * shape
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Operator {
    /// A multiple of the note, or Hz for one with a fixed pitch.
    pitch: f32,
    cents: f32,
    /// How loud, or how far it bends others as a share of the most.
    level: f32,
    envelope: AdsrParams,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fm6Settings {
    pub level: AdsrParams,
    /// Its place in [`LAYOUTS`].
    layout: u8,
    /// Those with a pitch in Hz that stays the same for every note.
    fixed: u8,
    /// How far an operator at level 1 bends another, in radians.
    index: f32,
    feedback: f32,
    touch: f32,
    /// Semitones above the note that it starts at, and the seconds it takes to get there.
    pitch_from: f32,
    pitch_fall: f32,
    operators: [Operator; OPERATORS],
    waves: [Wave; OPERATORS],
}

const fn envelope(attack: f32, decay: f32, sustain: f32, release: f32) -> AdsrParams {
    AdsrParams {
        attack,
        decay,
        sustain,
        release,
    }
}

const fn operator(pitch: f32, cents: f32, level: f32, envelope: AdsrParams) -> Operator {
    Operator {
        pitch,
        cents,
        level,
        envelope,
    }
}

/// Falls away by itself.
const fn struck(decay: f32) -> AdsrParams {
    envelope(0.001, decay, 0.0, 0.3)
}

const PIANO: Fm6Settings = Fm6Settings {
    level: envelope(0.002, 0.5, 1.0, 0.3),
    layout: 4,
    fixed: 0,
    index: 5.0,
    feedback: 0.0,
    touch: 0.5,
    pitch_from: 0.0,
    pitch_fall: 0.05,
    operators: [
        operator(1.0, 0.0, 1.0, struck(9.0)),
        operator(14.0, 0.0, 0.08, struck(0.6)),
        operator(1.0, 3.0, 0.8, struck(9.0)),
        operator(1.0, 0.0, 0.4, struck(12.0)),
        operator(1.0, -4.0, 0.6, struck(7.0)),
        operator(1.0, 4.0, 0.3, struck(8.0)),
    ],
    waves: [Wave::Sine; OPERATORS],
};

const BELL: Fm6Settings = Fm6Settings {
    level: envelope(0.001, 0.1, 1.0, 1.5),
    operators: [
        operator(1.0, 0.0, 1.0, struck(4.0)),
        operator(3.5, 0.0, 0.5, struck(3.0)),
        operator(1.0, 5.0, 0.7, struck(3.0)),
        operator(3.5, 0.0, 0.3, struck(2.0)),
        operator(2.76, 0.0, 0.5, struck(1.5)),
        operator(5.4, 0.0, 0.3, struck(0.8)),
    ],
    ..PIANO
};

const BASS: Fm6Settings = Fm6Settings {
    level: envelope(0.002, 0.3, 0.7, 0.08),
    layout: 15,
    index: 6.0,
    feedback: 0.6,
    operators: [
        operator(1.0, 0.0, 1.0, envelope(0.001, 0.4, 0.8, 0.1)),
        operator(1.0, 0.0, 0.45, envelope(0.001, 0.18, 0.15, 0.1)),
        operator(0.5, 0.0, 0.25, envelope(0.001, 0.3, 0.6, 0.1)),
        operator(1.0, 0.0, 0.0, struck(0.1)),
        operator(2.0, 0.0, 0.2, struck(0.12)),
        operator(5.0, 0.0, 0.2, struck(0.04)),
    ],
    ..PIANO
};

const HELD: AdsrParams = envelope(0.004, 0.1, 1.0, 0.1);

const ORGAN: Fm6Settings = Fm6Settings {
    level: envelope(0.004, 0.1, 1.0, 0.06),
    layout: 31,
    touch: 0.0,
    operators: [
        operator(0.5, 0.0, 0.8, HELD),
        operator(1.0, 0.0, 1.0, HELD),
        operator(1.5, 0.0, 0.6, HELD),
        operator(2.0, 1.0, 0.5, HELD),
        operator(3.0, 0.0, 0.3, HELD),
        operator(4.0, -1.0, 0.25, HELD),
    ],
    ..PIANO
};

const BRASS: Fm6Settings = Fm6Settings {
    level: envelope(0.03, 0.2, 0.9, 0.12),
    layout: 21,
    index: 4.0,
    feedback: 0.7,
    pitch_from: -0.6,
    operators: [
        operator(1.0, 0.0, 1.0, HELD),
        operator(1.0, 0.0, 0.5, envelope(0.07, 0.3, 0.7, 0.15)),
        operator(1.0, 6.0, 0.7, HELD),
        operator(1.0, -6.0, 0.7, HELD),
        operator(2.0, 0.0, 0.3, HELD),
        operator(1.0, 0.0, 0.5, envelope(0.09, 0.4, 0.6, 0.15)),
    ],
    ..PIANO
};

const PLUCK: Fm6Settings = Fm6Settings {
    level: envelope(0.001, 0.1, 1.0, 0.2),
    index: 6.0,
    feedback: 0.3,
    operators: [
        operator(1.0, 0.0, 1.0, struck(0.5)),
        operator(2.0, 0.0, 0.5, struck(0.12)),
        operator(1.0, 7.0, 0.7, struck(0.4)),
        operator(3.0, 0.0, 0.3, struck(0.08)),
        operator(2.0, -5.0, 0.3, struck(0.3)),
        operator(1.0, 0.0, 0.3, struck(0.15)),
    ],
    ..PIANO
};

/// A hollow knock, like a pipe that is hit. Bending at twice the pitch leaves only the odd overtones.
const DONK: Fm6Settings = Fm6Settings {
    level: envelope(0.001, 0.55, 0.0, 0.05),
    // The loop is on an operator that is heard.
    layout: 7,
    index: 9.0,
    feedback: 0.0,
    pitch_from: 12.0,
    pitch_fall: 0.02,
    operators: [
        operator(1.0, 0.0, 1.0, envelope(0.0005, 0.1, 1.0, 0.1)),
        operator(2.0, 0.0, 0.8, struck(0.5)),
        operator(3.0, 0.0, 0.35, struck(0.4)),
        operator(4.0, 0.0, 0.8, struck(0.35)),
        operator(1.0, 0.0, 0.0, struck(0.1)),
        operator(1.0, 0.0, 0.0, struck(0.1)),
    ],
    ..PIANO
};

const SOUNDS: [(&str, Fm6Settings); 6] = [
    ("epiano", PIANO),
    ("bell", BELL),
    ("bass", BASS),
    ("organ", ORGAN),
    ("brass", BRASS),
    ("pluck", PLUCK),
];

impl Operator {
    fn read(self, params: Params) -> Self {
        // Both are read, so that a ratio is not reported as unknown next to a fixed pitch.
        let ratio = params.number("ratio", 0.0..=32.0);
        Self {
            pitch: params
                .number("fixed", FIXED)
                .or(ratio)
                .unwrap_or(self.pitch),
            cents: params
                .number("detune", -1200.0..=1200.0)
                .unwrap_or(self.cents),
            level: params.number("level", 0.0..=1.0).unwrap_or(self.level),
            envelope: params.envelope(self.envelope),
        }
    }

    /// Its pitch in Hz for a note of `hz`, with `detune` times the cents.
    fn hz(&self, note: Option<f32>, detune: f32) -> f32 {
        let cents = self.cents * detune;
        match note {
            None => self.pitch,
            Some(hz) if cents.abs() > 0.0 => hz * self.pitch * (cents / 1200.0).exp2(),
            Some(hz) => hz * self.pitch,
        }
    }
}

const FIXED: std::ops::RangeInclusive<f32> = 0.1..=20_000.0;

impl Fm6Settings {
    pub fn donk(params: Params) -> Self {
        Self::read_or(params, DONK)
    }

    pub fn read(params: Params) -> Self {
        Self::read_or(params, params.one_of("sound", &SOUNDS).unwrap_or(PIANO))
    }

    fn read_or(params: Params, usual: Self) -> Self {
        let groups = [
            params.group("op1"),
            params.group("op2"),
            params.group("op3"),
            params.group("op4"),
            params.group("op5"),
            params.group("op6"),
        ];
        let mut operators = usual.operators;
        let mut waves = usual.waves;
        let mut fixed = 0;
        for (((operator, wave), own), place) in
            operators.iter_mut().zip(&mut waves).zip(groups).zip(0..)
        {
            if own.number("fixed", FIXED).is_some() {
                fixed |= 1 << place;
            }
            *operator = operator.read(own);
            *wave = own.one_of("wave", &WAVES).unwrap_or(*wave);
            // Where it stands still, the others are not centred.
            if operator.pitch <= 0.0 {
                *wave = Wave::Sine;
            }
        }
        Self {
            level: params.group("envelope").envelope(usual.level),
            layout: params
                .number("algorithm", 1.0..=32.0)
                .map_or(usual.layout, numbered),
            fixed,
            index: params.number("modIndex", 0.0..=40.0).unwrap_or(usual.index),
            feedback: params
                .number("feedback", 0.0..=7.0)
                .unwrap_or(usual.feedback),
            touch: params.number("touch", 0.0..=1.0).unwrap_or(usual.touch),
            pitch_from: params
                .number("pitchFrom", -48.0..=48.0)
                .unwrap_or(usual.pitch_from),
            pitch_fall: params.seconds("pitchFall").unwrap_or(usual.pitch_fall),
            operators,
            waves,
        }
    }
}

impl Fm6Settings {
    fn layout(&self) -> &'static Layout {
        LAYOUTS.get(usize::from(self.layout)).unwrap_or(&LAYOUTS[0])
    }

    /// The pitch in Hz of every operator for a note of `hz`, with `detune` times their cents.
    fn pitches(&self, hz: f32, detune: f32) -> Each {
        let mut pitches = [0.0; OPERATORS];
        for ((pitch, own), place) in pitches.iter_mut().zip(&self.operators).zip(0..) {
            *pitch = own.hz((!has(self.fixed, place)).then_some(hz), detune);
        }
        pitches
    }
}

/// The place of the layout with the nearest number.
fn numbered(number: f32) -> u8 {
    (0..31)
        .find(|place| f32::from(*place) + 1.5 > number)
        .unwrap_or(31)
}

/// One operator while it sounds.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Sounding {
    phase: f32,
    /// Turns in a sample, before the pitch of the note moves.
    turn: f32,
    envelope: AdsrState,
    /// How loud it is, or how far it bends others in turns.
    amount: Line,
}

/// A sound or a setting of every operator.
type Each = [f32; OPERATORS];

/// The sum over some of the operators.
fn sum(of: &Each, operators: u8) -> f32 {
    of.iter()
        .zip(0..)
        .filter(|(_, place)| has(operators, *place))
        .map(|(one, _)| one)
        .sum()
}

fn one(of: &Each, operator: u8) -> f32 {
    of.get(usize::from(operator)).copied().unwrap_or(0.0)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fm6 {
    settings: Fm6Settings,
    hz: f32,
    operators: [Sounding; OPERATORS],
    /// The last two sounds of the operator that starts the loop. Their mean keeps the loop from ringing.
    looped: [f32; 2],
    /// How far the loop bends, in turns.
    itself: Line,
    /// How much the waves differ from a sine.
    shape: f32,
    /// Pitch envelope, as a multiple.
    pitch: Line,
    level: AdsrState,
    gain: Line,
    pub age: u32,
    pub gate: u32,
}

impl Fm6 {
    pub fn start(settings: Fm6Settings, note: Note) -> Self {
        let rest = Sounding {
            phase: 0.0,
            turn: 0.0,
            envelope: AdsrState::IDLE,
            amount: Line::at(0.0),
        };
        // Softer notes have less of the bending.
        let index = settings.index * note.velocity.powf(settings.touch);
        Self {
            settings: Fm6Settings { index, ..settings },
            hz: note.frequency.unwrap_or(220.0),
            operators: [rest; OPERATORS],
            looped: [0.0; 2],
            itself: Line::at(0.0),
            shape: 1.0,
            pitch: Line::at((settings.pitch_from / 12.0).exp2()),
            level: AdsrState::IDLE,
            gain: Line::at(0.0),
            age: 0,
            gate: note.gate,
        }
    }

    /// Work out where the envelopes will be after the next [`EVERY`] samples.
    fn look_ahead(&mut self, sample_rate: f32, motion: Motion) {
        let settings = &self.settings;
        let layout = settings.layout();
        let Layout {
            heard, from, to, ..
        } = *layout;
        let highest = HIGHEST * sample_rate;
        let dt = approximate(EVERY) / sample_rate;
        let held = self.gate > 0;

        let seconds = approximate(self.age.saturating_add(EVERY)) / sample_rate;
        let above = fall(
            settings.pitch_from,
            0.0,
            settings.pitch_fall,
            CURVED,
            seconds,
        );
        self.pitch = self.pitch.towards((above / 12.0).exp2());

        // The turns are for the note where it was written, and the pitches for where it is now.
        let written = settings.pitches(self.hz, motion.detune);
        let above = motion.pitch * self.pitch.now();
        let mut pitches = written;
        for (pitch, place) in pitches.iter_mut().zip(0..) {
            *pitch *= if has(settings.fixed, place) {
                1.0
            } else {
                above
            };
        }
        let mut opened = [0.0; OPERATORS];
        for (((state, own), written), (open, pitch)) in self
            .operators
            .iter_mut()
            .zip(&settings.operators)
            .zip(&written)
            .zip(opened.iter_mut().zip(&pitches))
        {
            let (value, next) = adsr_curve_step(state.envelope, &own.envelope, CURVED, held, dt);
            state.envelope = next;
            state.turn = written / sample_rate;
            // One that is too high to be heard fades out before it comes back as a false lower one.
            *open = value * (5.0 * (1.0 - pitch / highest)).clamp(0.0, 1.0);
        }

        let index = settings.index * motion.index;
        let levels = settings.operators.map(|own| own.level);
        let mut depths = opened;
        for (depth, level) in depths.iter_mut().zip(&levels) {
            *depth *= level;
        }
        let itself = settings.feedback * one(&opened, from) * overtones(one(&pitches, to), highest);
        let bending = Bending {
            layout,
            pitches,
            waves: &settings.waves,
            depths,
            index,
            itself,
        };
        let part = bending.fitting(highest);
        let loudest = sum(&levels, heard).max(1.0);
        for ((state, depth), place) in self.operators.iter_mut().zip(&depths).zip(0..) {
            state.amount = state.amount.towards(if has(heard, place) {
                depth / loudest
            } else {
                depth * index * part / TAU
            });
        }
        self.itself = self.itself.towards(itself * part / TAU);
        self.shape = shape(bending.reach(part, highest).of_waves, highest);

        let (gain, level) = adsr_curve_step(self.level, &settings.level, CURVED, held, dt);
        self.level = level;
        self.gain = self.gain.towards(gain);
    }

    /// The next sample, or nothing when the note is over.
    #[inline]
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<f32> {
        if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return None;
            }
            self.look_ahead(sample_rate, motion);
        }
        let Layout {
            bent_by,
            heard,
            from,
            to,
        } = *self.settings.layout();
        let pitch = motion.pitch * self.pitch.now();
        let [last, before] = self.looped;
        let itself = last.midpoint(before) * self.itself.now();
        let mut sounds = [0.0; OPERATORS];
        let fixed = self.settings.fixed;
        for (place, ((state, wave), bent_by)) in (0_u8..6)
            .zip(
                self.operators
                    .iter_mut()
                    .zip(&self.settings.waves)
                    .zip(bent_by),
            )
            .rev()
        {
            let looped = if place == to { itself } else { 0.0 };
            let phase = state.phase + sum(&sounds, bent_by) + looped;
            let sound = wave.at(phase, self.shape);
            if place == from {
                self.looped = [sound, last];
            }
            if let Some(own) = sounds.get_mut(usize::from(place)) {
                *own = sound * state.amount.now();
            }
            state.amount = state.amount.next();
            let turn = if has(fixed, place) {
                state.turn
            } else {
                state.turn * pitch
            };
            state.phase = (state.phase + turn).fract();
        }
        let sound = sum(&sounds, heard);
        let gain = self.gain.now();
        self.pitch = self.pitch.next();
        self.itself = self.itself.next();
        self.gain = self.gain.next();
        self.age = self.age.saturating_add(1);
        self.gate = self.gate.saturating_sub(1);
        Some(sound * gain)
    }
}

/// How much of the overtones of a wave there is room for: all while the 16th still fits, and less above that.
fn overtones(hz: f32, highest: f32) -> f32 {
    (highest / (16.0 * hz.max(1.0))).min(1.0)
}

/// How much of a wave there is room for when it reaches up to `hz` as a sine.
///
/// Its overtones fall with the square of their number: from the tenth they are more than 40 dB down.
fn shape(hz: f32, highest: f32) -> f32 {
    (highest / (10.0 * hz.max(1.0))).powi(2).min(1.0)
}

/// How much further the overtones of a wave reach that bends itself by `itself` radians.
fn steeper(itself: f32) -> f32 {
    if itself <= 1.0 {
        1.0 / (1.0 - 0.8 * itself)
    } else {
        // From here on it goes on as steep as it was at 1.
        5.0 + 20.0 * (itself - 1.0)
    }
}

/// Whether something this loud, or bending by this many radians, counts. All of it from the lowest hundredths on, so
/// that nothing jumps when it fades.
fn counts(amount: f32) -> f32 {
    (50.0 * amount).min(1.0)
}

/// What the operators do to each other at one moment.
struct Bending<'a> {
    layout: &'a Layout,
    pitches: Each,
    waves: &'a [Wave; OPERATORS],
    /// How loud each is, or how far it bends others as a share of `index`.
    depths: Each,
    index: f32,
    /// How far the loop bends.
    itself: f32,
}

/// The highest pitches in a sound.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Reach {
    of_all: f32,
    /// Only of what has an operator in it that is not a sine.
    of_waves: f32,
}

impl Bending<'_> {
    /// About the highest pitches in the sound, when `part` of the bending is left.
    ///
    /// Bending by `index` with a sine spreads a sound over about `index + 1` multiples of its pitch. One that is
    /// bent itself does the same with the highest pitch it has.
    /// An operator that is heard but silent does not count, and one that nothing bends fades out by itself when it is
    /// too high.
    fn reach(&self, part: f32, highest: f32) -> Reach {
        // How much wider each operator makes one that it bends.
        let mut spreads = [0.0; OPERATORS];
        let mut waved = 0_u8;
        let mut found = Reach {
            of_all: 0.0,
            of_waves: 0.0,
        };
        let all = (0_u8..6).zip(
            self.pitches
                .iter()
                .zip(&self.depths)
                .zip(self.waves)
                .zip(&self.layout.bent_by),
        );
        for (place, (((pitch, depth), wave), bent_by)) in all.rev() {
            let steeper = if place == self.layout.to {
                steeper(self.itself * part)
            } else {
                1.0
            };
            let reach = pitch * steeper + sum(&spreads, *bent_by);
            let has_wave = *wave != Wave::Sine || waved & bent_by != 0;
            if has(self.layout.heard, place) {
                let alone = pitch.min(highest);
                let reach = alone + counts(*depth) * (reach - alone).max(0.0);
                found.of_all = found.of_all.max(reach);
                if has_wave && *depth > 0.0 {
                    found.of_waves = found.of_waves.max(reach);
                }
                continue;
            }
            // The first pair of side bands is there at once, but too quiet to hear in the lowest hundredths.
            let bend = depth * self.index * part;
            if let Some(spread) = spreads.get_mut(usize::from(place)) {
                *spread = (bend + counts(bend)) * reach;
            }
            if has_wave && bend > 0.0 {
                waved |= 1 << place;
            }
        }
        found
    }

    /// How much of the bending there is room for below `highest`.
    fn fitting(&self, highest: f32) -> f32 {
        let fits = |part| self.reach(part, highest).of_all <= highest;
        if fits(1.0) {
            return 1.0;
        }
        let halved = (0..12).fold((0.0_f32, 1.0), |(fitting, too_much), _| {
            let middle = fitting.midpoint(too_much);
            if fits(middle) {
                (middle, too_much)
            } else {
                (fitting, middle)
            }
        });
        halved.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn members(operators: u8) -> Vec<usize> {
        (0..6)
            .filter(|place| has(operators, *place))
            .map(|place| usize::from(place) + 1)
            .collect()
    }

    #[test]
    fn every_layout_uses_all_six_and_none_is_both_heard_and_bending() {
        for (layout, number) in LAYOUTS.iter().zip(1..) {
            let bending = layout.bent_by.iter().fold(0, |all, some| all | some);
            assert_eq!(bending | layout.heard, 0b11_1111, "{number}");
            assert_eq!(bending & layout.heard, 0, "{number}");
            assert!(layout.from <= layout.to, "{number}");
            for (place, others) in layout.bent_by.iter().enumerate() {
                assert_eq!(
                    others & ((2 << place) - 1),
                    0,
                    "{number}: only higher ones bend"
                );
            }
        }
    }

    #[test]
    fn well_known_layouts() {
        // Two stacks, three pairs, one that three bend, one that bends three, and all side by side.
        let bent = |number: usize, place: usize| members(LAYOUTS[number - 1].bent_by[place - 1]);
        let heard = |number: usize| members(LAYOUTS[number - 1].heard);
        assert_eq!(heard(1), [1, 3]);
        assert_eq!(
            (bent(1, 3), bent(1, 4), bent(1, 5)),
            (vec![4], vec![5], vec![6])
        );
        assert_eq!(heard(5), [1, 3, 5]);
        assert_eq!(bent(8, 3), [4, 5]);
        assert_eq!((heard(16), bent(16, 1)), (vec![1], vec![2, 3, 5]));
        assert_eq!(
            (bent(22, 3), bent(22, 4), bent(22, 5)),
            (vec![6], vec![6], vec![6])
        );
        assert_eq!(heard(32), [1, 2, 3, 4, 5, 6]);
        assert_eq!((LAYOUTS[3].from, LAYOUTS[3].to), (3, 5));
        assert_eq!((LAYOUTS[5].from, LAYOUTS[5].to), (4, 5));
    }

    #[test]
    fn waves_have_their_shape_and_no_constant_part() {
        for (wave, quarter, three_quarters) in [
            (Wave::Sine, 1.0, -1.0),
            (Wave::Half, 1.0 - FRAC_1_PI, -FRAC_1_PI),
            (Wave::Full, 1.0 - 2.0 * FRAC_1_PI, 1.0 - 2.0 * FRAC_1_PI),
            (Wave::Triangle, 1.0, -1.0),
        ] {
            assert!((wave.at(0.25, 1.0) - quarter).abs() < 1e-3, "{wave:?}");
            assert!(
                (wave.at(0.75, 1.0) - three_quarters).abs() < 1e-3,
                "{wave:?}"
            );
            assert!((wave.at(0.1, 0.0) - (0.1 * TAU).sin()).abs() < 1e-3);
            let mean = (0..1000_u16)
                .map(|i| wave.at(f32::from(i) / 1000.0, 1.0))
                .sum::<f32>()
                / 1000.0;
            assert!(mean.abs() < 1e-3, "{wave:?}: {mean}");
        }
        assert!((Wave::Triangle.at(0.125, 1.0) - 0.5).abs() < 1e-3);
    }

    fn bending(layout: &Layout, pitches: Each, bends: Each) -> Bending<'_> {
        Bending {
            layout,
            pitches,
            waves: &[Wave::Sine; 6],
            depths: bends,
            index: 1.0,
            itself: 0.0,
        }
    }

    const TOP: f32 = 21_600.0;

    #[test]
    fn bending_that_fits_stays_and_more_is_taken_back_until_it_does() {
        let widest = |of: &Bending<'_>| of.reach(1.0, TOP).of_all;
        let pairs = bending(&LAYOUTS[4], [440.0; 6], [1.0, 3.0, 1.0, 3.0, 1.0, 3.0]);
        assert!((widest(&pairs) - 440.0 * 5.0).abs() < 0.1);
        assert_eq!(pairs.fitting(TOP), 1.0);
        let part = pairs.fitting(1_320.0);
        assert!((part * 3.0 - 1.0).abs() < 0.01, "{part}");
        // In a stack, one that is bent itself reaches further.
        let stack = bending(&LAYOUTS[2], [100.0; 6], [1.0, 1.0, 1.0, 0.0, 0.0, 0.0]);
        assert!((widest(&stack) - (100.0 + 2.0 * (100.0 + 2.0 * 100.0))).abs() < 0.1);
        // And so does one that bends itself.
        let looped = Bending {
            itself: 1.0,
            ..pairs
        };
        assert!((widest(&looped) - 440.0 * (1.0 + 4.0 * 5.0)).abs() < 0.1);
        // With half of the bending, the loop bends half as far too: 1 / (1 - 0.4) as wide.
        let half = looped.reach(0.5, TOP).of_all;
        assert!((half - 440.0 * (1.0 + 2.5 / 0.6)).abs() < 0.1, "{half}");
    }

    #[test]
    fn one_that_is_too_high_or_silent_leaves_the_bending_of_the_others() {
        let mut pitches = [440.0; 6];
        pitches[2] = 23_000.0;
        pitches[3] = 2_000.0;
        let bends = [1.0, 3.0, 0.0, 3.0, 1.0, 3.0];
        assert_eq!(bending(&LAYOUTS[4], pitches, bends).fitting(TOP), 1.0);
        // While it fades in there is no jump.
        let parts = [0.0, 0.001, 0.01, 0.02, 1.0].map(|depth| {
            pitches[2] = 20_000.0;
            let mut bends = bends;
            bends[2] = depth;
            bending(&LAYOUTS[4], pitches, bends).fitting(TOP)
        });
        assert_eq!(parts[0], 1.0);
        assert!(parts.is_sorted_by(|a, b| a >= b), "{parts:?}");
        assert!(parts[1] > 0.3 && parts[4] < 0.05, "{parts:?}");
    }

    #[test]
    fn a_loop_reaches_further_the_more_it_bends_without_a_jump() {
        assert_eq!(steeper(0.0), 1.0);
        assert!((steeper(1.0) - 5.0).abs() < 1e-3);
        let all = (0..=700_u16).map(|n| steeper(f32::from(n) / 100.0));
        let all: Vec<f32> = all.collect();
        assert!(
            all.windows(2)
                .all(|two| (0.0..0.3).contains(&(two[1] - two[0])))
        );
    }

    #[test]
    fn only_what_has_a_wave_in_it_decides_how_much_of_the_wave_is_left() {
        let mut waves = [Wave::Sine; 6];
        let pitches = [100.0, 200.0, 5_000.0, 300.0, 100.0, 400.0];
        let depths = [1.0; 6];
        let of = |waves: &[Wave; 6]| {
            let all = Bending {
                waves,
                ..bending(&LAYOUTS[4], pitches, depths)
            };
            all.reach(1.0, TOP).of_waves
        };
        assert_eq!(of(&waves), 0.0);
        waves[0] = Wave::Half;
        assert!((of(&waves) - 500.0).abs() < 0.1);
        waves[5] = Wave::Half;
        assert!((of(&waves) - 900.0).abs() < 0.1);
        waves[3] = Wave::Half;
        assert!((of(&waves) - 5_600.0).abs() < 0.1);
        assert_eq!(shape(2_160.0, TOP), 1.0);
        assert!((shape(4_320.0, TOP) - 0.25).abs() < 1e-3);
    }

    #[test]
    fn overtones_of_a_loop_have_room_until_the_sixteenth_is_too_high() {
        assert_eq!(overtones(0.0, TOP), 1.0);
        assert_eq!(overtones(1_350.0, TOP), 1.0);
        assert!((overtones(2_700.0, TOP) - 0.5).abs() < 1e-6);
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
        for (pitch_from, times) in [(12.0, 2.0), (-12.0, 0.5), (0.0, 1.0)] {
            let settings = Fm6Settings {
                pitch_from,
                ..PIANO
            };
            assert_eq!(Fm6::start(settings, note).pitch.now(), times);
        }
    }

    #[test]
    fn a_layout_is_found_by_the_nearest_number() {
        for (number, place) in [
            (1.0, 0),
            (1.4, 0),
            (1.6, 1),
            (5.0, 4),
            (31.6, 31),
            (32.0, 31),
        ] {
            assert_eq!(numbered(number), place, "{number}");
        }
    }
}
