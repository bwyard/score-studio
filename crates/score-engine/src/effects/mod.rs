//! The effects of a track, in the order the song lists them.

mod colour;
mod distortion;
mod dynamics;
mod filter;
mod space;
mod swirl;

use crate::convert::whole;
use crate::params::{Accepts, Listed, Params, Takes, Unit};
use colour::{Crusher, Width};
use dynamics::{Compressor, Gate, Opening};
use filter::{Band, Charge, Filter};
use score_effects::{
    Chorus, ChorusSettings, Distortion, DistortionSettings, Echo, EchoSettings, Flanger,
    FlangerSettings, Limiter, LimiterSettings, Past, Phaser, PhaserSettings, Reverb,
    ReverbSettings,
};
use score_voices::Frame;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use swirl::AutoPan;
pub use swirl::Time;

/// Every effect of the song language, in the order of the alphabet.
pub const EFFECTS: [&str; 15] = [
    "autopan",
    "bitcrusher",
    "chorus",
    "compressor",
    "delay",
    "distortion",
    "eq",
    "filter",
    "flanger",
    "gate",
    "limiter",
    "phaser",
    "reverb",
    "saturation",
    "stereo-widener",
];

/// Every setting of an effect, in the order of the alphabet: what it can be, and what it is when nobody sets it. `None`
/// for an effect there is none of.
///
/// Some only count with a certain word, such as the `gain` of a `filter` with the `type` `peaking`.
///
/// ```
/// use score_engine::effect_settings;
/// use score_voices::{Unit, Usual};
///
/// let delay = effect_settings("delay").expect("an effect");
/// let (_, time) = delay.iter().find(|(name, _)| name == "time").expect("a setting");
/// assert_eq!((&time.usual, time.unit), (&Some(Usual::Number(0.25)), Unit::Seconds));
/// ```
#[must_use]
pub fn effect_settings(name: &str) -> Option<Vec<(String, Listed)>> {
    let mut all = listed(name, &Map::new())?;
    let words = all
        .iter()
        .filter_map(|(setting, listed)| match &listed.accepts {
            Accepts::Words(words) => Some((setting.clone(), words.clone())),
            _ => None,
        });
    let others = words.flat_map(|(setting, words)| {
        words
            .into_iter()
            .map(move |word| Map::from_iter([(setting.clone(), Value::from(word))]))
    });
    for given in others.collect::<Vec<_>>() {
        for (setting, one) in listed(name, &given)? {
            all.entry(setting).or_insert(one);
        }
    }
    Some(all.into_iter().collect())
}

fn listed(name: &str, given: &Map<String, Value>) -> Option<BTreeMap<String, Listed>> {
    let takes = Takes::default();
    Settings::read(name, Params::listing(given, &takes), 48_000.0)?;
    let mut all = takes.into_inner();
    if let Some(rate) = all.get_mut("rate") {
        rate.unit = Unit::Hertz;
    }
    Some(all)
}

/// Echoes below this level (-100 dB) have ended.
const SILENCE: f32 = 1e-5;
/// Seconds to smooth over the step an edit would cause.
const SMOOTHING: f32 = 0.005;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Settings {
    Distortion(DistortionSettings),
    Delay {
        echo: EchoSettings,
        samples: usize,
    },
    Filter {
        band: Band,
        /// The band where the song put it.
        still: Filter,
        /// Goes where the movement of the track sends it.
        moves: bool,
    },
    Equaliser([Filter; 3]),
    Compressor(Compressor),
    Limiter(LimiterSettings),
    Gate(Gate),
    Crusher {
        crusher: Crusher,
        wet: f32,
    },
    Width {
        width: Width,
        samples: usize,
    },
    Chorus {
        chorus: ChorusSettings,
        samples: usize,
    },
    Flanger {
        flanger: FlangerSettings,
        samples: usize,
    },
    Phaser(PhaserSettings),
    AutoPan(AutoPan),
    Reverb {
        room: ReverbSettings,
        gap: usize,
    },
}

/// Samples to keep for looking back some seconds, and the one after that.
fn reach(seconds: f32, sample_rate: f32) -> usize {
    whole(f64::from(seconds * sample_rate).ceil()) as usize + 1
}

impl Settings {
    pub fn read(name: &str, params: Params, sample_rate: f32) -> Option<Self> {
        let wet = |usual: f32| {
            let share = params.number_like("mix", 0.0..=1.0, usual);
            share.unwrap_or_else(|| params.number_also("wet", 0.0..=1.0).unwrap_or(usual))
        };
        Some(match name {
            "distortion" => Self::Distortion(distortion::distortion(params, wet(0.5))),
            "saturation" => Self::Distortion(distortion::saturation(params, wet(0.5))),
            "delay" => {
                let echo = space::echo(params, wet(0.5));
                Self::Delay {
                    echo,
                    samples: reach(echo.time, sample_rate),
                }
            }
            "filter" => {
                let band = Band::read(params);
                Self::Filter {
                    band,
                    still: band.at(sample_rate),
                    moves: params.is_marked("moves"),
                }
            }
            "eq" => Self::Equaliser(Band::equaliser(params).map(|band| band.at(sample_rate))),
            "compressor" => Self::Compressor(Compressor::read(params, sample_rate)),
            "limiter" => Self::Limiter(dynamics::limiter(params)),
            "gate" => Self::Gate(Gate::read(params, sample_rate)),
            "bitcrusher" => Self::Crusher {
                crusher: Crusher::read(params),
                wet: wet(1.0),
            },
            "stereo-widener" => Self::Width {
                width: Width::read(params),
                samples: reach(Width::REACH, sample_rate),
            },
            "chorus" => Self::Chorus {
                chorus: swirl::chorus(params, wet(0.5)),
                samples: reach(Chorus::REACH, sample_rate),
            },
            "flanger" => Self::Flanger {
                flanger: swirl::flanger(params, wet(0.5)),
                samples: reach(Flanger::REACH, sample_rate),
            },
            "phaser" => Self::Phaser(swirl::phaser(params, wet(0.5))),
            "autopan" => Self::AutoPan(AutoPan::read(params)),
            "reverb" => {
                let room = space::room(params, wet(0.3));
                Self::Reverb {
                    room,
                    gap: room.longest_silence(sample_rate),
                }
            }
            _ => return None,
        })
    }

    /// True for a filter that goes where the movement of the track sends it.
    pub fn has_moving_filter(&self) -> bool {
        matches!(self, Self::Filter { moves: true, .. })
    }

    /// Samples it can stay silent before sounding again.
    fn longest_gap(&self) -> usize {
        match self {
            Self::Delay { samples, .. }
            | Self::Width { samples, .. }
            | Self::Chorus { samples, .. }
            | Self::Flanger { samples, .. }
            | Self::Reverb { gap: samples, .. } => *samples,
            _ => 0,
        }
    }
}

/// What an effect needs to know of the past.
#[derive(Clone, Debug)]
enum Memory {
    Nothing,
    Distortion(Distortion),
    Width(Past<Frame>),
    Flanger(Flanger),
    Chorus(Chorus),
    Echo(Echo),
    Filter(Charge),
    Equaliser([Charge; 3]),
    /// Decibels a compressor is taking away.
    Taken(f32),
    Limiter(Limiter),
    Gate(Opening),
    Phaser(Box<Phaser>),
    Room(Box<Reverb>),
}

/// When a sample is, and where movement has taken the filter of the track: 1 is where the song put it.
#[derive(Clone, Copy, Debug)]
pub struct Moment {
    pub time: Time,
    pub filter: f32,
    /// Multiplies its resonance, in decibels.
    pub resonance: f32,
}

/// One effect.
#[derive(Clone, Debug)]
struct Effect {
    settings: Settings,
    memory: Memory,
}

impl Effect {
    fn new(settings: Settings, sample_rate: f32) -> Self {
        let memory = match settings {
            Settings::Distortion(settings) => {
                Memory::Distortion(Distortion::new(settings, sample_rate))
            }
            Settings::Delay { echo, .. } => Memory::Echo(Echo::new(echo, echo.time, sample_rate)),
            Settings::Width { samples, .. } => Memory::Width(Past::silent(samples)),
            Settings::Flanger { flanger, .. } => {
                Memory::Flanger(Flanger::new(flanger, sample_rate).at_full_level())
            }
            Settings::Chorus { chorus, .. } => Memory::Chorus(Chorus::new(chorus, sample_rate)),
            Settings::Filter { .. } => Memory::Filter(Charge::default()),
            Settings::Equaliser(_) => Memory::Equaliser(Default::default()),
            Settings::Compressor(_) => Memory::Taken(0.0),
            Settings::Limiter(settings) => Memory::Limiter(Limiter::new(settings, sample_rate)),
            Settings::Gate(_) => Memory::Gate(Opening::default()),
            Settings::Phaser(settings) => {
                Memory::Phaser(Box::new(Phaser::new(settings, sample_rate).at_full_level()))
            }
            Settings::Reverb { room, .. } => Memory::Room(Box::new(Reverb::new(room, sample_rate))),
            Settings::Crusher { .. } | Settings::AutoPan(_) => Memory::Nothing,
        };
        Self { settings, memory }
    }

    /// True when it is the same effect with other settings, and has memory enough for them.
    fn can_become(&self, settings: &Settings) -> bool {
        std::mem::discriminant(&self.settings) == std::mem::discriminant(settings)
            && match (&self.memory, settings) {
                (Memory::Echo(memory), Settings::Delay { echo, .. }) => memory.reaches(echo.time),
                _ => true,
            }
    }

    /// True when it goes to these settings without a click by itself.
    fn glides_to(&self, settings: &Settings) -> bool {
        matches!(
            self.memory,
            Memory::Chorus(_)
                | Memory::Distortion(_)
                | Memory::Echo(_)
                | Memory::Flanger(_)
                | Memory::Limiter(_)
                | Memory::Phaser(_)
                | Memory::Room(_)
        ) && self.can_become(settings)
    }

    /// Take its settings at once. Only for when nothing is heard.
    fn jump(&mut self) {
        match (&mut self.memory, &self.settings) {
            (Memory::Distortion(memory), Settings::Distortion(settings)) => {
                memory.jump_to(*settings);
            }
            (Memory::Chorus(memory), Settings::Chorus { chorus, .. }) => memory.jump_to(*chorus),
            (Memory::Echo(memory), Settings::Delay { echo, .. }) => memory.jump_to(*echo),
            (Memory::Flanger(memory), Settings::Flanger { flanger, .. }) => {
                memory.jump_to(*flanger);
            }
            (Memory::Limiter(memory), Settings::Limiter(settings)) => memory.jump_to(*settings),
            (Memory::Phaser(memory), Settings::Phaser(settings)) => memory.jump_to(*settings),
            (Memory::Room(memory), Settings::Reverb { room, .. }) => memory.jump_to(*room),
            _ => {}
        }
    }

    /// The next frame. Works in place: an effect is too large to be moved for every sample.
    fn step(&mut self, input: Frame, moment: Moment) -> Frame {
        let Self { settings, memory } = self;
        play(settings, memory, input, moment)
    }
}

/// Put the new state in its place, and pass the sound on.
fn keep<State>(place: &mut State, (output, next): (Frame, State)) -> Frame {
    *place = next;
    output
}

/// The next frame of an effect with these settings.
fn play(
    settings: &Settings,
    memory: &mut Memory,
    input: Frame,
    Moment {
        time,
        filter,
        resonance,
    }: Moment,
) -> Frame {
    match (settings, memory) {
        (Settings::Distortion(settings), Memory::Distortion(memory)) => {
            memory.step(input, *settings)
        }
        (Settings::Filter { band, still, moves }, Memory::Filter(charge)) => {
            let now = if *moves {
                band.moved(filter, resonance).at(time.sample_rate)
            } else {
                *still
            };
            keep(charge, now.step(*charge, input))
        }
        (Settings::Equaliser(bands), Memory::Equaliser(charges)) => bands
            .iter()
            .zip(charges)
            .fold(input, |frame, (band, charge)| {
                keep(charge, band.step(*charge, frame))
            }),
        (Settings::Compressor(compressor), Memory::Taken(taken)) => {
            keep(taken, compressor.step(*taken, input))
        }
        (Settings::Limiter(settings), Memory::Limiter(memory)) => memory.step(input, *settings),
        (Settings::Gate(gate), Memory::Gate(opening)) => keep(opening, gate.step(*opening, input)),
        (Settings::Phaser(settings), Memory::Phaser(memory)) => {
            memory.step_at(input, *settings, time.seconds())
        }
        (Settings::Chorus { chorus, .. }, Memory::Chorus(memory)) => {
            memory.step_at(input, *chorus, time.seconds())
        }
        (Settings::Flanger { flanger, .. }, Memory::Flanger(memory)) => {
            memory.step_at(input, *flanger, time.seconds())
        }
        (Settings::Width { width, samples }, Memory::Width(past)) => {
            let output = width.at(input, past.ago(samples - 1));
            past.append(input);
            output
        }
        (Settings::Delay { echo, .. }, Memory::Echo(memory)) => memory.step(input, *echo),
        (Settings::Reverb { room, .. }, Memory::Room(memory)) => memory.step(input, *room),
        (Settings::Crusher { crusher, wet }, _) => mix(input, crusher.at(input), *wet),
        (Settings::AutoPan(pan), _) => pan.at(input, time),
        _ => input,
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
    pub fn new(settings: Vec<Settings>, sample_rate: f32) -> Self {
        Self {
            spare: settings
                .iter()
                .map(|settings| Effect::new(*settings, sample_rate))
                .collect(),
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
        let Wanted {
            settings,
            mut spare,
        } = wanted;
        let all = |fits: fn(&Effect, &Settings) -> bool| {
            self.effects.len() == settings.len()
                && self
                    .effects
                    .iter()
                    .zip(&settings)
                    .all(|(effect, settings)| fits(effect, settings))
        };
        let is_smooth =
            all(|effect, settings| effect.settings == *settings || effect.glides_to(settings));
        if same_track && all(|effect, settings| effect.settings == *settings) {
            return (self, Wanted { settings, spare });
        }
        let mut before = self.effects;
        if same_track {
            // One that stays keeps its memory, whatever comes or goes around it.
            let mut used = 0;
            for (place, settings) in spare.iter_mut().zip(&settings) {
                let mut left = before.iter_mut().enumerate().skip(used);
                if let Some((n, known)) = left.find(|(_, effect)| effect.can_become(settings)) {
                    std::mem::swap(place, known);
                    place.settings = *settings;
                    if self.waiting == 0 {
                        place.jump();
                    }
                    used = n + 1;
                }
            }
        }
        let chain = Self {
            effects: spare,
            patience: settings.iter().map(Settings::longest_gap).sum(),
            ..if same_track {
                Self {
                    changed: !is_smooth,
                    effects: Box::default(),
                    ..self
                }
            } else {
                Self::default()
            }
        };
        // The bar keeps its settings, because it may have to play again.
        (
            chain,
            Wanted {
                settings,
                spare: before,
            },
        )
    }

    /// True while there may be echoes to come.
    pub fn is_ringing(&self) -> bool {
        self.waiting > 0
    }

    /// The next frame, and the effects after it.
    pub fn step(self, input: Frame, moment: Moment) -> (Frame, Self) {
        // A bus with nothing to do costs nothing, and numbers too small for the processor to be quick with never build up.
        if self.waiting == 0 && input.iter().all(|x| *x == 0.0) {
            return (input, self);
        }
        let sample_rate = moment.time.sample_rate;
        let mut effects = self.effects;
        let bent = effects
            .iter_mut()
            .fold(input, |frame, effect| effect.step(frame, moment));
        let step_left = if self.changed {
            both(self.last, bent, |last, bent| last - bent)
        } else {
            self.step_left
        };
        let output = both(bent, step_left, |bent, left| bent + left);
        let is_heard = |frame: Frame| frame.iter().any(|x| x.abs() > SILENCE);
        let waiting = if is_heard(input) || is_heard(output) {
            self.patience + 1
        } else {
            self.waiting.saturating_sub(1)
        };
        if waiting == 0 {
            // From here on nothing moves until the next sound, which begins with the settings as they are.
            effects.iter_mut().for_each(Effect::jump);
        }
        let next = Self {
            effects,
            last: output,
            step_left: step_left.map(|left| left * (1.0 - 1.0 / (SMOOTHING * sample_rate))),
            changed: false,
            patience: self.patience,
            waiting,
        };
        (output, next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use score_voices::Usual;
    use serde_json::json;

    /// The list is what others draw their knobs from, so a knob nobody touched has to change nothing.
    #[test]
    fn a_setting_at_its_usual_value_changes_nothing() {
        for name in EFFECTS {
            let read =
                |given: &Map<String, Value>| Settings::read(name, Params::new(given), 48_000.0);
            let untouched = read(&Map::new());
            assert!(untouched.is_some(), "{name}");
            for (setting, listed) in effect_settings(name).expect("an effect") {
                let usual = match listed.usual {
                    // Without it there is no boost, which no number stands for.
                    None if (name, setting.as_str()) == ("filter", "Q") => continue,
                    Some(Usual::Number(number)) => json!(number),
                    Some(Usual::Word(word)) => json!(word),
                    Some(Usual::Switch(is_on)) => json!(is_on),
                    other => panic!("{name} {setting}: {other:?}"),
                };
                let set = read(&Map::from_iter([(setting.clone(), usual)]));
                assert_eq!(set, untouched, "{name} {setting}");
            }
        }
    }

    fn assert_close(a: f64, b: f64, what: &str) {
        assert!((a - b).abs() < 1e-6, "{what}: {a} is not {b}");
    }

    /// 1,000 samples a second, so smoothing takes 5.
    const RATE: f32 = 1_000.0;
    const NOW: Moment = Moment {
        time: Time {
            sample: 0,
            sample_rate: RATE,
        },
        filter: 1.0,
        resonance: 1.0,
    };

    fn delay(samples: u16) -> Settings {
        let echo = EchoSettings {
            amount: 1.0,
            time: f32::from(samples) / RATE,
            repeats: 0.5,
        };
        Settings::Delay {
            echo,
            samples: usize::from(samples),
        }
    }

    /// Makes a sound that is opposite left and right this many times as loud, from the first sample on.
    fn times(width: f32) -> Settings {
        let params = serde_json::json!({ "width": width });
        Settings::Width {
            width: Width::read(Params::new(params.as_object().expect("settings"))),
            samples: 1,
        }
    }

    fn edit(chain: Chain, settings: &[Settings]) -> Chain {
        chain
            .enter_bar(Wanted::new(settings.to_vec(), RATE), true)
            .0
    }

    fn chain(settings: &[Settings]) -> Chain {
        Chain::default()
            .enter_bar(Wanted::new(settings.to_vec(), RATE), false)
            .0
    }

    fn listen(chain: Chain, input: &[f32]) -> (Vec<f32>, Chain) {
        input
            .iter()
            .fold((Vec::new(), chain), |(heard, chain), sample| {
                let ([left, right], next) = chain.step([*sample, -*sample], NOW);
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
    fn echoes_already_on_their_way_fade_to_a_new_time() {
        let (_, played) = listen(chain(&[delay(6)]), &[1.0, 0.0]);
        let (heard, _) = listen(edit(played, &[delay(5)]), &[0.0; 5]);
        // The fade takes 50 samples. The new time is 4 samples into it, and the old one 5.
        for (heard, expected) in heard.iter().zip([0.0, 0.0, 0.0, 0.08, 0.9]) {
            assert_close(f64::from(*heard), expected, "the echo");
        }
    }

    /// Full level only comes from an echo that is there at once, with nothing left of the sound itself.
    #[test]
    fn a_setting_turned_in_silence_is_there_for_the_next_sound() {
        let soft = |samples| match delay(samples) {
            Settings::Delay { echo, samples } => Settings::Delay {
                echo: EchoSettings {
                    amount: 0.1,
                    ..echo
                },
                samples,
            },
            other => other,
        };
        let silent = |chain, frames: usize| listen(chain, &vec![0.0; frames]).1;
        let struck = || listen(chain(&[soft(6)]), &[1.0]).1;
        // In the first the edit comes when all is quiet, and in the second it is quiet before the glide has ended.
        let quiet = silent(struck(), 300);
        assert!(!quiet.is_ringing());
        let late = edit(quiet, &[delay(5)]);
        let early = silent(edit(listen(chain(&[soft(6)]), &[1e-4]).1, &[delay(5)]), 40);
        assert!(!early.is_ringing());
        for chain in [late, early] {
            let (heard, _) = listen(chain, &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0]);
            for (heard, expected) in heard.iter().zip([0.0, 0.0, 0.0, 0.0, 0.0, 1.0]) {
                // The first click may still be there, far too soft to hear.
                assert!(
                    (f64::from(*heard) - expected).abs() < 1e-3,
                    "{heard} is not {expected}"
                );
            }
        }
    }

    #[test]
    fn two_of_the_same_effect_each_keep_their_own_past() {
        let (_, played) = listen(
            chain(&[delay(5), delay(7)]),
            &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        );
        // The click has left the first and is on its way through the second, which now takes 6.
        let (heard, _) = listen(edit(played, &[delay(5), delay(6)]), &[0.0; 7]);
        for (heard, expected) in heard.iter().zip([0.0, 0.0, 0.0, 0.0, 0.0, 0.12, 0.86]) {
            assert_close(f64::from(*heard), expected, "the echo");
        }
    }

    #[test]
    fn a_wide_sound_has_its_copy_13_milliseconds_later() {
        let params = serde_json::json!({ "width": 2 });
        let params = Params::new(params.as_object().expect("settings"));
        let wide = Settings::read("stereo-widener", params, RATE).expect("an effect");
        let (copies, _) = (0..20).fold((Vec::new(), chain(&[wide])), |(copies, chain), n| {
            let ([left, right], next) = chain.step([if n == 0 { 1.0 } else { 0.0 }; 2], NOW);
            let is_copy = left > 0.1 && right < -0.1;
            (
                [copies, is_copy.then_some(n).into_iter().collect()].concat(),
                next,
            )
        });
        assert_eq!(copies, [13]);
    }

    #[test]
    fn an_edit_carries_on_from_the_last_sample_and_fades_into_the_new_sound() {
        let edits = [vec![times(1.0)], vec![], vec![delay(4)]];
        for settings in edits {
            let (_, played) = listen(chain(&[times(2.0)]), &[0.4; 9]);
            let steady = settings.first().map_or(0.4, |first| match first {
                Settings::Delay { .. } => 0.0,
                _ => 0.4,
            });
            let (heard, _) = listen(edit(played, &settings), &[0.4; 4]);
            let expected = [1.0, 0.8, 0.64, 0.512].map(|left| steady + (0.8 - steady) * left);
            for (heard, expected) in heard.iter().zip(expected) {
                assert_close(f64::from(*heard), expected, &format!("{settings:?}"));
            }
        }
    }

    #[test]
    fn an_effect_keeps_every_sample_it_may_look_back_to() {
        assert_eq!(
            [0.0, 0.01, 0.0101].map(|seconds| reach(seconds, RATE)),
            [1, 11, 12]
        );
    }

    #[test]
    fn a_quiet_chain_stays_as_it_is_until_something_comes_in() {
        let (_, played) = listen(chain(&[delay(3)]), &[0.5]);
        let (_, quiet) = listen(played, &[0.0; 200]);
        assert!(!quiet.is_ringing());
        let before = format!("{quiet:?}");
        let (heard, quiet) = listen(quiet, &[0.0; 5]);
        assert_eq!((heard, format!("{quiet:?}")), (vec![0.0; 5], before));
        let (heard, _) = listen(quiet, &[1.0, 0.0, 0.0, 0.0]);
        assert_close(f64::from(heard[3]), 1.0, "the echo");
    }

    #[test]
    fn a_chain_rings_until_its_last_echo() {
        let echoes_still_to_come = |chain: Chain, wait: usize| {
            (0..wait).fold(chain, |chain, n| {
                assert!(chain.is_ringing(), "after {n} silent samples");
                chain.step([0.0; 2], NOW).1
            })
        };
        let (_, struck) = listen(chain(&[delay(5)]), &[1.0]);
        echoes_still_to_come(struck, 5);

        let (_, played) = listen(chain(&[delay(4)]), &[0.0]);
        let (_, struck) = listen(edit(played, &[delay(7)]), &[1.0]);
        echoes_still_to_come(struck, 7);

        let (_, struck) = listen(
            chain(&[Settings::Distortion(DistortionSettings::default())]),
            &[1.0],
        );
        let quiet = echoes_still_to_come(struck, 1);
        let (_, quiet) = listen(quiet, &[0.0; 3]);
        assert!(!quiet.is_ringing());
    }
}
