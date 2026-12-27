use crate::convert::{approximate, exact, lower_half, narrow, whole};
use crate::duck::Duck;
use crate::effects::{Settings, Wanted};
use crate::motion::{Movement, ratio};
use crate::params::{Asked, Params};
use prime_tempo::samples_per_beat;
use score_plan::{BarPlan, EffectPlan, MovementSetting, NotePlan, TrackPlan};
use score_voices::Sound;
use score_voices::engine::{Instrument, Missing, Note, Sounds};
use serde_json::{Map, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fmt;
use thiserror::Error;

/// The most tracks one bar can hold.
pub const MAX_TRACKS: usize = 128;
/// The most buses one track can send to.
pub(crate) const MAX_SENDS: usize = 4;

/// The tempos that the engine plays, in beats per minute.
pub const TEMPO: std::ops::RangeInclusive<f64> = 10.0..=1_000.0;
const MOST_SECONDS: f64 = 600.0;
/// The group of a part with layers can need this to bring a quiet instrument up to a loud volume.
const MOST_GAIN: f32 = 16.0;
/// From 20 Hz to 20 kHz.
const HEARD_OCTAVES: f32 = 10.0;
/// How long a held note outlasts the start of the note it glides into.
const SLIDE_OVERLAP: f64 = 0.01;

/// One note, ready to start at a sample.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Event {
    /// Samples from the start of the bar.
    pub at: f64,
    pub track: usize,
    pub note: Note,
    pub touch: Touch,
    /// Which of the manners of its track it has. None is the usual one.
    pub manner: Option<usize>,
}

/// An instrument with its settings.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Manner {
    pub instrument: Instrument,
    /// Seconds a note takes to slide from the pitch of the one before.
    pub glide: f32,
}

impl Manner {
    fn new(params: Params, instrument: Instrument) -> Self {
        Self {
            instrument,
            glide: glide(params, instrument),
        }
    }
}

/// What is different about one note of a track.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Touch {
    /// Left and right.
    pub level: [f32; 2],
    /// Multiplies the frequency of the filter.
    pub filter: f32,
}

impl Touch {
    pub const PLAIN: Self = Self {
        level: [1.0; 2],
        filter: 1.0,
    };

    fn read(note: &NotePlan) -> Self {
        let level = note
            .level
            .map_or(1.0, |level| narrow(level).clamp(0.0, MOST_GAIN));
        let place = note.pan.map_or(0.0, narrow);
        Self {
            level: pan(place).map(|side| side * level),
            filter: note.filter.map_or(1.0, |octaves| ratio(narrow(octaves))),
        }
    }

    /// One sample closer to another touch. `most` is the furthest it goes, as a share of all the way: from silent to
    /// full, or through everything that can be heard.
    pub fn towards(self, other: Self, most: f32) -> Self {
        let step = |now: f32, to: f32| now + (to - now).clamp(-most, most);
        let furthest = ratio(most * HEARD_OCTAVES);
        let [left, right] = self.level;
        let [to_left, to_right] = other.level;
        Self {
            level: [step(left, to_left), step(right, to_right)],
            // By as many octaves up as down, or closing would take much longer than opening.
            filter: other
                .filter
                .clamp(self.filter / furthest, self.filter * furthest),
        }
    }
}

/// Level of a track: its gain, its place, both of them as left and right, and a straight-line fade across the bar.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Mix {
    pub gain: f32,
    pub pan: f32,
    pub level: [f32; 2],
    pub fade: [f32; 2],
}

#[derive(Clone, Debug)]
pub(crate) struct Track {
    pub id: u64,
    /// How its notes sound, unless they say otherwise.
    pub usual: Manner,
    /// How some of its notes sound.
    pub manners: Box<[Manner]>,
    pub mix: Mix,
    pub choke_group: Option<u64>,
    pub duck: Option<Duck>,
    pub movements: Box<[Movement]>,
    pub effects: Wanted,
    pub out: Option<u64>,
    pub sends: Box<[Send]>,
}

impl Track {
    pub fn manner(&self, event: &Event) -> &Manner {
        event
            .manner
            .and_then(|place| self.manners.get(place))
            .unwrap_or(&self.usual)
    }
}

/// Some of the sound of a track, for a bus with this id.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Send {
    pub to: u64,
    pub amount: f32,
}

/// One bar, ready to play.
#[derive(Clone, Debug)]
pub struct Bar {
    pub(crate) number: u64,
    /// Length in samples. Rarely a whole number.
    pub(crate) length: f64,
    pub(crate) tracks: Box<[Track]>,
    /// In playing order.
    pub(crate) events: Box<[Event]>,
    /// Set when the bar is sent to a player.
    pub(crate) revision: u64,
}

/// Something in a plan the engine cannot play yet.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Skipped {
    /// The whole track, because its instrument does not exist yet.
    Instrument {
        /// The track that asked for it.
        track: String,
        /// The instrument.
        name: String,
    },
    /// The whole track, because its sound file cannot be played.
    Sound {
        /// The track that asked for it.
        track: String,
        /// The file as the song writes it.
        path: String,
        /// Why it cannot be played.
        reason: String,
    },
    /// An effect that does not exist yet.
    Effect {
        /// The track that asked for it.
        track: String,
        /// The effect.
        name: String,
    },
    /// A setting its instrument does not have.
    Setting {
        /// The track that asked for it.
        track: String,
        /// The setting.
        name: String,
    },
    /// A setting its effect does not have.
    EffectSetting {
        /// The track that asked for it.
        track: String,
        /// The effect.
        effect: String,
        /// The setting.
        name: String,
    },
    /// A bus that cannot be played into: it does not exist, comes too early, or is one too many.
    Bus {
        /// The track that asked for it.
        track: String,
        /// The bus.
        name: String,
    },
    /// A setting that cannot move on its instrument.
    Movement {
        /// The track that asked for it.
        track: String,
        /// The setting.
        name: String,
    },
}

impl fmt::Display for Skipped {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (track, name, kind) = match self {
            Self::Instrument { track, name } => (track, name, "instrument"),
            Self::Effect { track, name } => (track, name, "effect"),
            Self::Sound {
                track,
                path,
                reason,
            } => return write!(f, "{track}: cannot play '{path}': {reason}"),
            Self::EffectSetting {
                track,
                effect,
                name,
            } => {
                return write!(
                    f,
                    "{track}: '{name}' does nothing on the '{effect}' effect yet"
                );
            }
            Self::Bus { track, name } => {
                return write!(f, "{track}: cannot play into '{name}'");
            }
            Self::Movement { track, name } => {
                return write!(f, "{track}: this instrument has no {name} to move yet");
            }
            Self::Setting { track, name } => {
                return write!(f, "{track}: '{name}' does nothing on this instrument yet");
            }
        };
        write!(f, "{track}: the engine has no '{name}' {kind} yet")
    }
}

/// A bar, and what had to be left out of it.
#[derive(Clone, Debug)]
pub struct Prepared {
    /// Everything that can be played.
    pub bar: Box<Bar>,
    /// Everything that cannot, for the person playing.
    pub skipped: Vec<Skipped>,
}

/// Why a plan cannot be played at all.
#[derive(Clone, Debug, PartialEq, Error)]
pub enum PrepareError {
    /// The tempo, in beats per minute, is out of range.
    #[error("tempo {0} is outside {low} to {high} BPM", low = TEMPO.start(), high = TEMPO.end())]
    Tempo(f64),
    /// More tracks than [`MAX_TRACKS`].
    #[error("{0} tracks, but a bar holds at most {MAX_TRACKS}")]
    TooManyTracks(usize),
    /// Two tracks have this id, so an edit could not tell them apart.
    #[error("two tracks are both called '{0}'")]
    DuplicateTrack(String),
}

/// Turn a plan into a bar the engine can play.
///
/// Allocates, so call it before the bar reaches the audio thread. Instruments, effects and settings
/// the engine does not have are left out and listed in [`Prepared::skipped`], and so are tracks whose
/// sound file is not in `sounds`. [`sound_paths`] lists the ones a plan needs.
///
/// # Errors
/// When the tempo is out of range, or there are too many tracks or two with the same id.
pub fn prepare(
    plan: &BarPlan,
    sample_rate: u32,
    sounds: &Sounds,
) -> Result<Prepared, PrepareError> {
    if !TEMPO.contains(&plan.bpm) {
        return Err(PrepareError::Tempo(plan.bpm));
    }
    if plan.tracks.len() > MAX_TRACKS {
        return Err(PrepareError::TooManyTracks(plan.tracks.len()));
    }
    let repeated = plan
        .tracks
        .iter()
        .scan(HashSet::new(), |seen, track| {
            Some((!seen.insert(track.id.as_str())).then(|| track.id.to_string()))
        })
        .flatten()
        .next();
    if let Some(id) = repeated {
        return Err(PrepareError::DuplicateTrack(id));
    }

    let time = Time::of(plan, sample_rate);
    let playable: Vec<(&TrackPlan, Manners)> = plan
        .tracks
        .iter()
        .filter_map(|track| {
            let params = Params::new(&track.params);
            let instrument =
                Instrument::read(&track.instrument, params, |params| find(params, sounds));
            Some((track, Manners::read(track, instrument.ok()?, sounds)))
        })
        .collect();
    let events = playable
        .iter()
        .enumerate()
        .flat_map(|(index, (track, manners))| events(&time, index, track, manners));
    Ok(Prepared {
        bar: Box::new(Bar {
            number: time.number,
            length: time.length,
            tracks: playable
                .iter()
                .map(|(track, manners)| {
                    let sample_rate = approximate(sample_rate);
                    let ids = playable.iter().map(|(track, _)| track.id.as_str());
                    let duck = track.duck.as_ref();
                    let duck = duck.map(|duck| Duck::read(duck, ids, sample_rate));
                    let buses = buses_after(plan, &track.id);
                    Track {
                        out: out(track, &buses),
                        sends: sends(track, &buses).map(|send| send.1).collect(),
                        manners: manners.others.clone().into(),
                        ..read_track(track, manners.usual, duck, sample_rate)
                    }
                })
                .collect(),
            events: in_order(events.collect()).into(),
            revision: 0,
        }),
        skipped: plan
            .tracks
            .iter()
            .flat_map(|track| {
                let buses = skipped_buses(track, &buses_after(plan, &track.id));
                skipped(track, sounds).into_iter().chain(buses)
            })
            .collect(),
    })
}

/// The sound files a plan plays, for [`prepare`].
pub fn sound_paths(plan: &BarPlan) -> impl Iterator<Item = &str> {
    plan.tracks
        .iter()
        .filter(|track| &*track.instrument == "sample")
        .flat_map(|track| std::iter::once(&track.params).chain(Kinds::of(track).all))
        .filter_map(|params| Params::new(params).text("path"))
}

fn find(params: Params, sounds: &Sounds) -> Result<Sound, Missing> {
    let missing = |path: &str, reason: &str| Missing::Sound {
        path: path.to_string(),
        reason: reason.to_string(),
    };
    let path = params
        .text("path")
        .ok_or_else(|| missing("", "no path to a sound file"))?;
    match sounds.get(path) {
        Some(Ok(sound)) => Ok(*sound),
        Some(Err(reason)) => Err(missing(path, reason)),
        None => Err(missing(path, "it has not been loaded")),
    }
}

/// Every way the notes of a track sound.
struct Manners {
    usual: Manner,
    others: Vec<Manner>,
    /// Which of the others each note has.
    of_notes: Vec<Option<usize>>,
}

impl Manners {
    fn read(track: &TrackPlan, instrument: Instrument, sounds: &Sounds) -> Self {
        let Kinds { all, of_notes } = Kinds::of(track);
        let usual = Manner::new(Params::new(&track.params), instrument);
        let read = |own: &Map<String, Value>| {
            let all = with(&track.params, own);
            let params = Params::new(&all);
            Instrument::read(&track.instrument, params, |params| find(params, sounds))
                .map_or(usual, |instrument| Manner::new(params, instrument))
        };
        Self {
            usual,
            others: all.into_iter().map(read).collect(),
            of_notes,
        }
    }

    fn get(&self, place: Option<usize>) -> &Manner {
        place
            .and_then(|place| self.others.get(place))
            .unwrap_or(&self.usual)
    }
}

/// The settings that notes have of their own. Many have the same, so each kind is there once.
struct Kinds<'a> {
    all: Vec<&'a Map<String, Value>>,
    /// Which of them each note has.
    of_notes: Vec<Option<usize>>,
}

impl<'a> Kinds<'a> {
    fn of(track: &'a TrackPlan) -> Self {
        let mut known = HashMap::new();
        let mut all = Vec::new();
        let of_notes = track
            .notes
            .iter()
            .map(|NotePlan { params, .. }| {
                (!params.is_empty()).then(|| {
                    *known.entry(written(params)).or_insert_with(|| {
                        all.push(params);
                        all.len() - 1
                    })
                })
            })
            .collect();
        Self { all, of_notes }
    }
}

fn written(params: &Map<String, Value>) -> String {
    serde_json::to_string(params).unwrap_or_default()
}

/// The settings of a track, as one of its notes has them: the last value of a name counts.
fn with(params: &Map<String, Value>, own: &Map<String, Value>) -> Map<String, Value> {
    params
        .iter()
        .chain(own)
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect()
}

struct Time {
    number: u64,
    seed: u64,
    sample_rate: f64,
    beat: f64,
    length: f64,
}

impl Time {
    fn of(plan: &BarPlan, sample_rate: u32) -> Self {
        let sample_rate = f64::from(sample_rate);
        let beat = samples_per_beat(plan.bpm, sample_rate);
        Self {
            number: plan.bar,
            seed: hash(0, &plan.seed.to_le_bytes()),
            sample_rate,
            beat,
            length: beat * exact(plan.beats_per_bar.get()),
        }
    }

    /// Start of a note. One written past the end of the bar plays just before the bar line.
    fn start(&self, beat: f64) -> f64 {
        (beat * self.beat).clamp(0.0, self.length - 1.0)
    }
}

fn in_order(events: Vec<Event>) -> Vec<Event> {
    let mut sorted = events;
    sorted.sort_by(|a, b| a.at.total_cmp(&b.at).then(a.track.cmp(&b.track)));
    sorted
}

fn events(time: &Time, index: usize, track: &TrackPlan, manners: &Manners) -> Vec<Event> {
    if track.muted {
        return Vec::new();
    }
    let id = hash(time.seed, track.id.as_bytes());
    let bar = hash(id, &time.number.to_le_bytes());
    let notes = track.notes.iter().zip(&manners.of_notes).zip(0_u64..);
    let events = notes.map(|((note, manner), position)| {
        let instrument = &manners.get(*manner).instrument;
        let seconds = note
            .seconds
            .unwrap_or_else(|| f64::from(instrument.default_seconds()));
        // Without a length a sound file plays to its end, and one of 0 is not that.
        let shortest =
            u32::from(matches!(instrument, Instrument::Sample(_)) && note.seconds.is_some());
        let (frequency, bend) = pitch(note, instrument);
        Event {
            at: time.start(note.beat),
            track: index,
            touch: Touch::read(note),
            manner: *manner,
            note: Note {
                frequency,
                bend,
                gate: gate(seconds * time.sample_rate, time).max(shortest),
                velocity: note.velocity.map_or(1.0, narrow).clamp(0.0, 4.0),
                accent: note.accent.unwrap_or(false),
                slide: note.slide.unwrap_or(false),
                seed: lower_half(hash(bar, &position.to_le_bytes())),
                time: (exact(time.number) * time.length + time.start(note.beat)) / time.sample_rate,
            },
        }
    });
    let is_endless =
        |event: &Event| event.note.gate == 0 && manners.get(event.manner).instrument.never_stops();
    hold(time, &in_order(events.collect()), is_endless)
}

/// The frequency of a note, and how many times higher it plays. A drum has only the second.
fn pitch(note: &NotePlan, instrument: &Instrument) -> (Option<f32>, f32) {
    let hz = note.frequency.map(|hz| narrow(hz).clamp(1.0, 20_000.0));
    let bend = ratio(note.pitch.map_or(0.0, narrow) / 12.0);
    match instrument.own_pitch() {
        Some(own) => (None, bend * hz.map_or(1.0, |hz| hz / own)),
        None => (hz, bend),
    }
}

/// `.glide()` for all instruments that do not slide in a way of their own.
fn glide(params: Params, instrument: Instrument) -> f32 {
    if instrument.can_bend() && !instrument.slides_by_itself() {
        params.seconds_or("glide", 0.0)
    } else {
        0.0
    }
}

fn gate(samples: f64, time: &Time) -> u32 {
    whole(samples.clamp(0.0, MOST_SECONDS * time.sample_rate))
}

/// Hold each sliding note, and each one that is endless, until the next one starts. After the last note of the bar that is taken
/// to be the first note of the same bar again, so a note cannot be left hanging.
fn hold(time: &Time, events: &[Event], is_endless: impl Fn(&Event) -> bool) -> Vec<Event> {
    let first = events.first().map_or(0.0, |event| event.at) + time.length;
    let next_starts = events
        .iter()
        .skip(1)
        .map(|event| event.at)
        .chain(std::iter::once(first));
    events
        .iter()
        .zip(next_starts)
        .map(|(event, next)| {
            let held = next - event.at + SLIDE_OVERLAP * time.sample_rate;
            let gate = if is_endless(event) || event.note.slide {
                event.note.gate.max(gate(held, time))
            } else {
                event.note.gate
            };
            Event {
                note: Note { gate, ..event.note },
                ..*event
            }
        })
        .collect()
}

/// Ids of the buses a track can play into. They come after it, so the sound reaches them in the same sample, and
/// can never go round in a circle.
fn buses_after<'a>(plan: &'a BarPlan, track: &str) -> Vec<&'a str> {
    plan.tracks
        .iter()
        .skip_while(|other| other.id.as_str() != track)
        .skip(1)
        .filter(|other| &*other.instrument == "bus")
        .map(|other| other.id.as_str())
        .collect()
}

fn out(track: &TrackPlan, buses: &[&str]) -> Option<u64> {
    let out = track.out.as_ref()?.as_str();
    buses.contains(&out).then(|| hash(0, out.as_bytes()))
}

/// Each send that works, with its place in the plan.
fn sends<'a>(track: &'a TrackPlan, buses: &'a [&str]) -> impl Iterator<Item = (usize, Send)> + 'a {
    track
        .sends
        .iter()
        .enumerate()
        .filter(|(_, send)| buses.contains(&send.to.as_str()))
        .take(MAX_SENDS)
        .map(|(place, send)| {
            let to = hash(0, send.to.as_bytes());
            let amount = narrow(send.amount).clamp(0.0, MOST_GAIN);
            (place, Send { to, amount })
        })
}

fn skipped_buses(track: &TrackPlan, buses: &[&str]) -> Vec<Skipped> {
    let used: Vec<usize> = sends(track, buses).map(|(place, _)| place).collect();
    let sends = track.sends.iter().enumerate();
    let unused = sends.filter(|(place, _)| !used.contains(place));
    let out = track.out.iter().filter(|_| out(track, buses).is_none());
    out.map(|out| out.to_string())
        .chain(unused.map(|(_, send)| send.to.to_string()))
        .map(|name| Skipped::Bus {
            track: track.id.to_string(),
            name,
        })
        .collect()
}

fn read_track(track: &TrackPlan, usual: Manner, duck: Option<Duck>, sample_rate: f32) -> Track {
    let params = Params::new(&track.params);
    let gain = match track.gain {
        Some(gain) => narrow(gain).clamp(0.0, MOST_GAIN),
        None => params.number_or("gain", 0.0..=4.0, usual.instrument.default_gain()),
    };
    let gain = if track.muted { 0.0 } else { gain };
    let place = narrow(track.pan.unwrap_or(0.0));
    let effects = read_effects(track, sample_rate);
    Track {
        out: None,
        sends: Box::default(),
        id: hash(0, track.id.as_bytes()),
        usual,
        manners: Box::default(),
        mix: Mix {
            gain,
            pan: place,
            level: pan(place).map(|side| gain * side),
            fade: track.fade.as_ref().map_or([1.0, 1.0], |fade| {
                [fade.from, fade.to].map(|level| narrow(level).clamp(0.0, 1.0))
            }),
        },
        choke_group: track
            .choke_group
            .as_ref()
            .map(|group| hash(0, group.as_bytes())),
        duck,
        movements: track
            .movement
            .iter()
            .filter(|movement| can_move(movement.setting, usual.instrument, &effects))
            .map(Movement::read)
            .collect(),
        effects: Wanted::new(effects, sample_rate),
    }
}

/// Equal power, so a sound keeps its loudness as it moves. The centre leaves the level unchanged.
pub(crate) fn pan(position: f32) -> [f32; 2] {
    if position == 0.0 {
        return [1.0, 1.0];
    }
    let angle = (position.clamp(-1.0, 1.0) + 1.0) * std::f32::consts::FRAC_PI_4;
    [angle.cos(), angle.sin()].map(|side| side * std::f32::consts::SQRT_2)
}

fn skipped(track: &TrackPlan, sounds: &Sounds) -> Vec<Skipped> {
    let name = track.instrument.to_string();
    let id = track.id.to_string();
    let asked = Asked::default();
    let params = Params::noting(&track.params, &asked);
    let instrument = match Instrument::read(&name, params, |params| find(params, sounds)) {
        Err(Missing::Instrument) => return vec![Skipped::Instrument { track: id, name }],
        Err(Missing::Sound { path, reason }) => {
            return vec![Skipped::Sound {
                track: id,
                path,
                reason,
            }];
        }
        Ok(instrument) => instrument,
    };
    // `read_track` uses these.
    let _ = (params.number("gain", 0.0..=4.0), glide(params, instrument));
    // What only some notes have counts as well.
    let kinds = Kinds::of(track).all;
    let silent = kinds.iter().filter_map(|own| {
        let all = with(&track.params, own);
        let params = Params::noting(&all, &asked);
        let _ = glide(params, instrument);
        match Instrument::read(&track.instrument, params, |params| find(params, sounds)) {
            Err(Missing::Sound { path, reason }) => Some(Skipped::Sound {
                track: id.clone(),
                path,
                reason,
            }),
            _ => None,
        }
    });
    let silent: Vec<Skipped> = silent.collect();
    let asked = asked.into_inner();
    let settings = track
        .params
        .iter()
        .chain(kinds.into_iter().flatten())
        .flat_map(|(name, value)| unused(name, value, &asked))
        .collect::<BTreeSet<String>>()
        .into_iter()
        .map(|name| Skipped::Setting {
            track: id.clone(),
            name,
        });
    let effects = track
        .effects
        .iter()
        .flat_map(|effect| skipped_in_effect(&id, effect));
    let movements = track
        .movement
        .iter()
        .filter(|movement| !can_move(movement.setting, instrument, &read_effects(track, 1.0)))
        .map(|movement| Skipped::Movement {
            track: id.clone(),
            name: movement.setting.to_string(),
        });
    silent
        .into_iter()
        .chain(settings)
        .chain(effects)
        .chain(movements)
        .collect()
}

fn read_effects(track: &TrackPlan, sample_rate: f32) -> Vec<Settings> {
    track
        .effects
        .iter()
        .filter_map(|effect| {
            Settings::read(&effect.effect, Params::new(&effect.params), sample_rate)
        })
        .collect()
}

fn can_move(setting: MovementSetting, instrument: Instrument, effects: &[Settings]) -> bool {
    match setting {
        MovementSetting::Level | MovementSetting::Pan => true,
        MovementSetting::Pitch => instrument.can_bend(),
        MovementSetting::Index => matches!(instrument, Instrument::Fm(_) | Instrument::Fm6(_)),
        MovementSetting::Detune => matches!(
            instrument,
            Instrument::Stack(_)
                | Instrument::Fm6(_)
                | Instrument::Rain(_)
                | Instrument::StringMachine(_)
        ),
        MovementSetting::Drive => {
            matches!(
                instrument,
                Instrument::Kick808(_)
                    | Instrument::Bass808(_)
                    | Instrument::Bowed(_)
                    | Instrument::Blown(_)
                    | Instrument::Rain(_)
            )
        }
        MovementSetting::Filter | MovementSetting::Resonance => {
            instrument.has_filter() || effects.iter().any(Settings::has_moving_filter)
        }
    }
}

fn skipped_in_effect(track: &str, effect: &EffectPlan) -> Vec<Skipped> {
    let name = effect.effect.to_string();
    let track = track.to_string();
    let asked = Asked::default();
    // Which settings are used does not depend on the sample rate.
    if Settings::read(&name, Params::noting(&effect.params, &asked), 1.0).is_none() {
        return vec![Skipped::Effect { track, name }];
    }
    let asked = asked.into_inner();
    effect
        .params
        .iter()
        .flat_map(|(name, value)| unused(name, value, &asked))
        .map(|setting| Skipped::EffectSetting {
            track: track.clone(),
            effect: name.clone(),
            name: setting,
        })
        .collect()
}

/// The name of a setting nothing asked for, or of the ones inside it when it is a group.
fn unused(name: &str, value: &Value, asked: &BTreeSet<String>) -> Vec<String> {
    let is_unused = |name: &String, value: &Value| !value.is_null() && !asked.contains(name);
    let name = name.to_string();
    match value {
        Value::Object(group) if asked.contains(&name) => group
            .iter()
            .map(|(inner, value)| (format!("{name}.{inner}"), value))
            .filter(|(name, value)| is_unused(name, value))
            .map(|(name, _)| name)
            .collect(),
        _ => Vec::from_iter(is_unused(&name, value).then_some(name)),
    }
}

/// FNV-1a. Gives the same value on every platform and in every build.
fn hash(start: u64, bytes: &[u8]) -> u64 {
    bytes
        .iter()
        .fold(start ^ 0xcbf2_9ce4_8422_2325, |hash, byte| {
            (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_that_many_notes_share_are_read_once() {
        let note = |index: f64| json!({ "beat": 0, "params": { "modIndex": index } });
        let track: TrackPlan = serde_json::from_value(json!({
            "id": "one", "instrument": "fmsynth", "params": {}, "effects": [], "muted": false,
            "notes": [note(1.0), note(2.0), note(1.0), { "beat": 1 }]
        }))
        .unwrap();
        let sounds = Sounds::new();
        let instrument = Instrument::read("fmsynth", Params::new(&track.params), |params| {
            find(params, &sounds)
        })
        .unwrap();
        let manners = Manners::read(&track, instrument, &sounds);
        assert_eq!(manners.others.len(), 2);
        assert_eq!(manners.of_notes, [Some(0), Some(1), Some(0), None]);
    }

    #[test]
    fn a_filter_moves_by_the_same_number_of_octaves_up_and_down_and_stops_where_it_should() {
        let at = |filter: f32| Touch {
            filter,
            ..Touch::PLAIN
        };
        let octaves = |from: f32, to: f32| at(from).towards(at(to), 0.01).filter.log2();
        for (from, to, moved) in [(1.0, 32.0, 0.1), (1.0, 0.03, -0.1), (4.0, 0.03, 1.9)] {
            assert!((octaves(from, to) - moved).abs() < 1e-5, "{from} to {to}");
        }
        assert_eq!(at(1.0).towards(at(1.05), 0.01), at(1.05));
        assert_eq!(at(1.0).towards(at(0.95), 0.01), at(0.95));
    }
}
