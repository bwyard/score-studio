//! The effects of a track, in the order the song lists them.

use crate::convert::{narrow, whole};
use crate::params::Params;
use crate::sound::Frame;

const LONGEST_DELAY: f32 = 5.0;
const MOST_FEEDBACK: f32 = 0.95;
/// Echoes below this level (-100 dB) have ended.
const SILENCE: f32 = 1e-5;
/// Seconds to smooth over the step an edit would cause.
const SMOOTHING: f32 = 0.005;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Settings {
    Distortion {
        curve: Curve,
        wet: f32,
    },
    Delay {
        samples: usize,
        feedback: f32,
        wet: f32,
    },
}

impl Settings {
    pub fn read(name: &str, params: Params, sample_rate: f32) -> Option<Self> {
        let wet = || params.number("mix", 0.0..=1.0).unwrap_or(0.5);
        match name {
            "distortion" => Some(Self::Distortion {
                curve: Curve::read(params),
                wet: wet(),
            }),
            "delay" => {
                let seconds = params.number("time", 0.0..=LONGEST_DELAY).unwrap_or(0.25);
                Some(Self::Delay {
                    samples: (whole(f64::from(seconds * sample_rate).round()) as usize).max(1),
                    feedback: params
                        .number("feedback", 0.0..=MOST_FEEDBACK)
                        .unwrap_or(0.3),
                    wet: wet(),
                })
            }
            _ => None,
        }
    }

    /// Samples it can stay silent before sounding again.
    fn longest_gap(&self) -> usize {
        match self {
            Self::Distortion { .. } => 0,
            Self::Delay { samples, .. } => *samples,
        }
    }
}

/// How distortion bends the wave.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Curve {
    Clean,
    /// `(1 + k) x / (1 + k |x|)`
    Soft(f64),
    /// Cut off at this level, then brought back up to 1.
    Hard(f64),
    /// Reflected back at this level.
    Fold(f64),
}

impl Curve {
    fn read(params: Params) -> Self {
        let amount = f64::from(params.number("amount", 0.0..=1.0).unwrap_or(0.5));
        let soft = Self::Soft(amount * 100.0);
        let curve = params
            .one_of(
                "mode",
                &[
                    ("soft", soft),
                    ("hard", Self::Hard(1.0 - amount * 0.9)),
                    ("foldback", Self::Fold(1.0 - amount * 0.8)),
                ],
            )
            .unwrap_or(soft);
        if amount < 1e-4 { Self::Clean } else { curve }
    }

    fn bend(self, x: f64) -> f64 {
        match self {
            Self::Clean => x,
            Self::Soft(k) => (1.0 + k) * x / (1.0 + k * x.abs()),
            Self::Hard(most) => x.clamp(-most, most) / most,
            Self::Fold(most) => {
                let place = (x + most).rem_euclid(4.0 * most) - most;
                if place <= most {
                    place
                } else {
                    2.0 * most - place
                }
            }
        }
    }

    /// The area under [`Curve::bend`] from 0 to `x`.
    fn area(self, x: f64) -> f64 {
        match self {
            Self::Clean => x * x / 2.0,
            Self::Soft(k) => (1.0 + k) / k * (x.abs() - (k * x.abs()).ln_1p() / k),
            Self::Hard(most) if x.abs() <= most => x * x / (2.0 * most),
            Self::Hard(most) => x.abs() - most / 2.0,
            Self::Fold(most) => {
                let place = (x + most).rem_euclid(4.0 * most) - most;
                if place <= most {
                    place * place / 2.0
                } else {
                    most * most - (place - 2.0 * most).powi(2) / 2.0
                }
            }
        }
    }

    /// The average of the curve between two samples. Bending each sample by itself would add
    /// false tones (antiderivative anti-aliasing).
    fn between(self, from: f64, to: f64) -> f64 {
        let step = to - from;
        if step.abs() < 1e-5 {
            self.bend(f64::midpoint(from, to))
        } else {
            (self.area(to) - self.area(from)) / step
        }
    }

    /// Most tracks are the same left and right, and then only one side has to be worked out.
    #[expect(clippy::float_cmp, reason = "only skips work when it cannot matter")]
    fn between_frames(self, from: [f64; 2], to: [f64; 2]) -> [f64; 2] {
        let left = self.between(from[0], to[0]);
        if from[0] == from[1] && to[0] == to[1] {
            [left; 2]
        } else {
            [left, self.between(from[1], to[1])]
        }
    }
}

/// The recent past of a signal. Values are only ever added, one per sample, and the oldest make room.
#[derive(Clone, Debug)]
struct Past {
    values: Box<[Frame]>,
    /// Samples since the start. A value lives at its time, modulo the length.
    now: usize,
}

impl Past {
    /// Silence, long enough to look back `samples`. The length is a power of two.
    fn silent(samples: usize) -> Self {
        Self {
            values: vec![[0.0; 2]; (samples + 1).next_power_of_two()].into(),
            now: 0,
        }
    }

    fn reaches(&self, samples: usize) -> bool {
        samples < self.values.len()
    }

    fn at(&self, time: usize) -> usize {
        time & (self.values.len() - 1)
    }

    /// The value `samples` before now.
    fn ago(&self, samples: usize) -> Frame {
        let place = self.at(self.now.wrapping_sub(samples));
        self.values.get(place).copied().unwrap_or_default()
    }

    fn append(mut self, value: Frame) -> Self {
        let place = self.at(self.now);
        if let Some(oldest) = self.values.get_mut(place) {
            *oldest = value;
        }
        Self {
            now: self.now.wrapping_add(1),
            ..self
        }
    }
}

/// What an effect needs to know of the past.
#[derive(Clone, Debug)]
enum Memory {
    Distortion { before: [f64; 2] },
    Delay(Past),
}

/// One effect. [`Effect::step`] takes it and returns the next one, as the voices do.
#[derive(Clone, Debug)]
struct Effect {
    settings: Settings,
    memory: Memory,
}

impl Default for Effect {
    /// Changes nothing. Never allocates.
    fn default() -> Self {
        Self {
            settings: Settings::Distortion {
                curve: Curve::Clean,
                wet: 0.0,
            },
            memory: Memory::Distortion { before: [0.0; 2] },
        }
    }
}

impl Effect {
    fn new(settings: Settings) -> Self {
        let memory = match settings {
            Settings::Distortion { .. } => Memory::Distortion { before: [0.0; 2] },
            Settings::Delay { samples, .. } => Memory::Delay(Past::silent(samples)),
        };
        Self { settings, memory }
    }

    fn can_become(&self, settings: &Settings) -> bool {
        match (&self.memory, settings) {
            (Memory::Distortion { .. }, Settings::Distortion { .. }) => true,
            (Memory::Delay(past), Settings::Delay { samples, .. }) => past.reaches(*samples),
            _ => false,
        }
    }

    fn step(self, input: Frame) -> (Frame, Self) {
        let settings = self.settings;
        let (output, memory) = match (settings, self.memory) {
            (Settings::Distortion { curve, wet }, Memory::Distortion { before }) => {
                let now = input.map(f64::from);
                let bent = curve.between_frames(before, now).map(narrow);
                (mix(input, bent, wet), Memory::Distortion { before: now })
            }
            (
                Settings::Delay {
                    samples,
                    feedback,
                    wet,
                },
                Memory::Delay(past),
            ) => {
                // y(t) = x(t) + feedback * y(t - d)
                let echo = past.ago(samples);
                let past = past.append(both(input, echo, |x, echo| x + echo * feedback));
                (mix(input, echo, wet), Memory::Delay(past))
            }
            (_, memory) => (input, memory),
        };
        (output, Self { settings, memory })
    }
}

fn mix(dry: Frame, wet: Frame, amount: f32) -> Frame {
    both(dry, wet, |dry, wet| dry * (1.0 - amount) + wet * amount)
}

/// The same sum for left and right.
fn both([a, b]: Frame, [c, d]: Frame, sum: impl Fn(f32, f32) -> f32) -> Frame {
    [sum(a, c), sum(b, d)]
}

/// The effects a bar asks for, with memory for them in case the track does not have it yet.
#[derive(Clone, Debug, Default)]
pub struct Wanted {
    settings: Box<[Settings]>,
    spare: Box<[Effect]>,
}

impl Wanted {
    pub fn new(settings: Vec<Settings>) -> Self {
        Self {
            spare: settings.iter().copied().map(Effect::new).collect(),
            settings: settings.into(),
        }
    }
}

/// The effects of a track while it plays. Outlives the bar they came from.
#[derive(Clone, Debug, Default)]
pub struct Chain {
    effects: Box<[Effect]>,
    last: Frame,
    /// Difference to the sound before an edit, on its way to 0.
    step_left: Frame,
    changed: bool,
    /// Samples that have to stay silent before the echoes count as over.
    patience: usize,
    waiting: usize,
}

impl Chain {
    /// These effects as the next bar wants them, and the bar's part with whatever is no longer needed.
    /// Never allocates or frees: the bar is freed away from the audio thread.
    ///
    /// With `same_track`, echoes that are still sounding carry on.
    pub fn enter_bar(self, wanted: Wanted, same_track: bool) -> (Self, Wanted) {
        let Wanted { settings, spare } = wanted;
        let same_length = self.effects.len() == settings.len();
        let every = |test: fn(&Effect, &Settings) -> bool| {
            same_length && self.effects.iter().zip(&settings).all(|(a, b)| test(a, b))
        };
        if same_track && every(|effect, settings| effect.settings == *settings) {
            return (self, Wanted { settings, spare });
        }
        let patience = settings.iter().map(Settings::longest_gap).sum();
        if same_track && every(Effect::can_become) {
            let mut effects = self.effects;
            for (effect, settings) in effects.iter_mut().zip(&settings) {
                effect.settings = *settings;
            }
            let chain = Self {
                effects,
                changed: true,
                patience,
                ..self
            };
            return (chain, Wanted { settings, spare });
        }
        let chain = if same_track {
            Self {
                effects: spare,
                changed: true,
                patience,
                ..self
            }
        } else {
            Self {
                effects: spare,
                patience,
                ..Self::default()
            }
        };
        // The bar keeps its settings, because it may have to play again.
        let wanted = Wanted {
            settings,
            spare: self.effects,
        };
        (chain, wanted)
    }

    /// True while there may be echoes to come.
    pub fn is_ringing(&self) -> bool {
        self.waiting > 0
    }

    /// The next frame, and the effects after it.
    pub fn step(self, input: Frame, sample_rate: f32) -> (Frame, Self) {
        let mut effects = self.effects;
        let bent = effects.iter_mut().fold(input, |frame, place| {
            let (frame, next) = std::mem::take(place).step(frame);
            *place = next;
            frame
        });
        let step_left = if self.changed {
            both(self.last, bent, |last, bent| last - bent)
        } else {
            self.step_left
        };
        let output = both(bent, step_left, |bent, left| bent + left);
        let is_heard = |frame: Frame| frame.iter().any(|x| x.abs() > SILENCE);
        let next = Self {
            effects,
            last: output,
            step_left: step_left.map(|left| left * (1.0 - 1.0 / (SMOOTHING * sample_rate))),
            changed: false,
            patience: self.patience,
            waiting: if is_heard(input) || is_heard(output) {
                self.patience + 1
            } else {
                self.waiting.saturating_sub(1)
            },
        };
        (output, next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CURVES: [Curve; 6] = [
        Curve::Clean,
        Curve::Soft(3.0),
        Curve::Soft(50.0),
        Curve::Hard(0.4),
        Curve::Fold(0.3),
        Curve::Fold(0.8),
    ];

    /// Between and beyond the places where a curve turns.
    fn inputs() -> impl Iterator<Item = f64> {
        (-37..=37).map(|n| f64::from(n) * 0.0613)
    }

    fn assert_close(a: f64, b: f64, what: &str) {
        assert!((a - b).abs() < 1e-6, "{what}: {a} is not {b}");
    }

    #[test]
    fn curves_bend_as_described() {
        let cases = [
            (Curve::Clean, 0.7, 0.7),
            (Curve::Soft(3.0), 1.0, 1.0),
            (Curve::Soft(3.0), 0.5, 0.8),
            (Curve::Soft(3.0), -0.5, -0.8),
            (Curve::Hard(0.4), 0.1, 0.25),
            (Curve::Hard(0.4), 0.4, 1.0),
            (Curve::Hard(0.4), 0.9, 1.0),
            (Curve::Hard(0.4), -0.9, -1.0),
            (Curve::Fold(0.3), 0.2, 0.2),
            (Curve::Fold(0.3), 0.5, 0.1),
            (Curve::Fold(0.3), -0.5, -0.1),
            (Curve::Fold(0.3), 1.0, -0.2),
            (Curve::Fold(0.3), 1.3, 0.1),
        ];
        for (curve, x, bent) in cases {
            assert_close(curve.bend(x), bent, &format!("{curve:?} at {x}"));
        }
    }

    #[test]
    fn the_area_is_the_sum_of_thin_slices_under_the_curve() {
        const SLICES: i32 = 20_000;
        for curve in CURVES {
            for x in inputs() {
                let width = x / f64::from(SLICES);
                let sum: f64 = (0..SLICES)
                    .map(|n| curve.bend((f64::from(n) + 0.5) * width) * width)
                    .sum();
                assert_close(curve.area(x), sum, &format!("{curve:?} up to {x}"));
            }
        }
    }

    #[test]
    fn a_held_input_gives_the_curve_itself() {
        for curve in CURVES {
            for x in inputs() {
                let what = format!("{curve:?} at {x}");
                assert_close(curve.between(x, x), curve.bend(x), &what);
                assert!(
                    (curve.between(x, x + 2e-5) - curve.bend(x)).abs() < 2e-3,
                    "{what}"
                );
            }
        }
    }

    #[test]
    fn each_side_is_bent_by_itself() {
        let frames = [[0.1, 0.1], [0.1, 0.5], [0.3, 0.3], [0.3, -0.2]];
        for curve in CURVES {
            for from in frames {
                for to in frames {
                    let sides = [0, 1].map(|side| curve.between(from[side], to[side]));
                    assert_eq!(
                        curve.between_frames(from, to),
                        sides,
                        "{curve:?} {from:?} {to:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn the_amount_and_mode_choose_the_curve() {
        let read = |params: serde_json::Value| {
            Curve::read(Params::new(params.as_object().expect("settings")))
        };
        let cases = [
            (json!({}), Curve::Soft(50.0)),
            (json!({ "amount": 0 }), Curve::Clean),
            (json!({ "amount": 0, "mode": "hard" }), Curve::Clean),
            (json!({ "amount": 0.25 }), Curve::Soft(25.0)),
            (json!({ "amount": 0.5, "mode": "hard" }), Curve::Hard(0.55)),
            (
                json!({ "amount": 0.5, "mode": "foldback" }),
                Curve::Fold(0.6),
            ),
            (json!({ "amount": 0.5, "mode": "fuzz" }), Curve::Soft(50.0)),
        ];
        for (params, curve) in cases {
            assert_eq!(read(params.clone()), curve, "{params}");
        }
    }

    /// 1,000 samples a second, so smoothing takes 5.
    const RATE: f32 = 1_000.0;

    fn delay(samples: usize) -> Settings {
        Settings::Delay {
            samples,
            feedback: 0.5,
            wet: 1.0,
        }
    }

    fn clip(level: f64) -> Settings {
        Settings::Distortion {
            curve: Curve::Hard(level),
            wet: 1.0,
        }
    }

    fn edit(chain: Chain, settings: &[Settings]) -> Chain {
        chain.enter_bar(Wanted::new(settings.to_vec()), true).0
    }

    fn chain(settings: &[Settings]) -> Chain {
        Chain::default()
            .enter_bar(Wanted::new(settings.to_vec()), false)
            .0
    }

    fn listen(chain: Chain, input: &[f32]) -> (Vec<f32>, Chain) {
        input
            .iter()
            .fold((Vec::new(), chain), |(heard, chain), sample| {
                let ([left, right], next) = chain.step([*sample, -*sample], RATE);
                assert_close(f64::from(left), f64::from(-right), "the other side");
                ([heard, vec![left]].concat(), next)
            })
    }

    #[test]
    fn a_delay_made_longer_than_its_memory_keeps_the_new_time() {
        let (_, played) = listen(chain(&[delay(3)]), &[0.0; 3]);
        let (heard, _) = listen(edit(played, &[delay(5)]), &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0]);
        assert_eq!(heard, [0.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
    }

    #[test]
    fn echoes_already_on_their_way_survive_a_change_of_time() {
        let (_, played) = listen(chain(&[delay(6)]), &[1.0, 0.0]);
        let (heard, _) = listen(edit(played, &[delay(5)]), &[0.0; 5]);
        assert_eq!(heard, [0.0, 0.0, 0.0, 1.0, 0.0]);
    }

    #[test]
    fn an_edit_carries_on_from_the_last_sample_and_fades_into_the_new_sound() {
        let edits = [vec![clip(1.0)], vec![], vec![delay(4)]];
        for settings in edits {
            let (_, played) = listen(chain(&[clip(0.5)]), &[0.4; 9]);
            let steady = settings.first().map_or(0.4, |first| match first {
                Settings::Distortion { .. } => 0.4,
                Settings::Delay { .. } => 0.0,
            });
            let (heard, _) = listen(edit(played, &settings), &[0.4; 4]);
            let expected = [1.0, 0.8, 0.64, 0.512].map(|left| steady + (0.8 - steady) * left);
            for (heard, expected) in heard.iter().zip(expected) {
                assert_close(f64::from(*heard), expected, &format!("{settings:?}"));
            }
        }
    }

    #[test]
    fn a_chain_rings_until_its_last_echo() {
        let echoes_still_to_come = |chain: Chain, wait: usize| {
            (0..wait).fold(chain, |chain, n| {
                assert!(chain.is_ringing(), "after {n} silent samples");
                chain.step([0.0; 2], RATE).1
            })
        };
        let (_, struck) = listen(chain(&[delay(5)]), &[1.0]);
        echoes_still_to_come(struck, 5);

        let (_, played) = listen(chain(&[delay(4)]), &[0.0]);
        let (_, struck) = listen(edit(played, &[delay(7)]), &[1.0]);
        echoes_still_to_come(struck, 7);

        let (_, struck) = listen(chain(&[clip(0.5)]), &[1.0]);
        let quiet = echoes_still_to_come(struck, 1);
        let (_, quiet) = listen(quiet, &[0.0; 3]);
        assert!(!quiet.is_ringing());
    }
}
