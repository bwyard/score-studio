use crate::bar::{Bar, Event, MAX_SENDS, MAX_TRACKS, Manner, Mix, Send, Touch, Track, pan};
use crate::convert::{approximate, exact, narrow, whole};
use crate::duck::Ducking;
use crate::effects::{self, Chain, Time};
use crate::motion::{Moment, Motion, Movement, Moving};
use rayon::prelude::*;
use score_voices::Frame;
use score_voices::{Instrument, MOST_NOTES, Note, Voice};
use std::mem::{Discriminant, discriminant};

/// Twice the most tracks in a bar, so tracks an edit removed can ring out beside the new ones.
const SLOTS: usize = 2 * MAX_TRACKS;
/// Tracks times samples from which other cores are of use. Waking them costs more than less work than this.
const WORTH_SHARING: usize = 6 * BLOCK;
/// Samples worked out in one go. Each track does its own part of them before the next one starts, so the tracks can
/// share the work between cores.
pub const BLOCK: usize = 256;
/// Voices per track. Half may sound freely, the rest are for ones being cut off.
const VOICES: usize = 32;
const _: () = assert!(MOST_NOTES as usize * 2 == VOICES);
static NO_VOICES: [Option<Sounding>; VOICES] = [None; VOICES];
/// Seconds to cut a voice off without a click.
const CUT_SECONDS: f32 = 0.003;
/// Seconds for a track's level to move from silent to full.
const LEVEL_SECONDS: f32 = 0.005;
/// Samples by which anything may start early. Bar lengths are added up, and without this the rounding
/// can push a start that falls exactly on a sample to the one after it.
const ROUNDING: f64 = 1e-4;
const MASTER_LEVEL: f32 = 0.72;

/// The sample being worked out.
#[derive(Clone, Copy, Debug)]
struct Now {
    sample: u64,
    sample_rate: f32,
}

/// How many times higher a note sounds than its voice plays by itself, on its way from the pitch before it.
#[derive(Clone, Copy, Debug)]
struct Bend {
    now: f64,
    to: f32,
    /// Multiplies it for every sample, so it moves by equal intervals.
    step: f64,
    samples_left: u32,
}

impl Bend {
    /// `from` is how many times higher than `to` it starts.
    fn new(to: f32, from: f64, samples: u32) -> Self {
        Self {
            now: f64::from(to) * from,
            to,
            step: from.powf(-1.0 / f64::from(samples.max(1))),
            samples_left: samples,
        }
    }

    fn step(self) -> Self {
        match self.samples_left {
            0 => self,
            1 => Self {
                now: f64::from(self.to),
                samples_left: 0,
                ..self
            },
            left => Self {
                now: self.now * self.step,
                samples_left: left - 1,
                ..self
            },
        }
    }
}

/// The pitch of a note, and how many times higher it started.
#[derive(Clone, Copy, Debug)]
struct Height {
    hz: f32,
    from: f64,
}

impl Height {
    const NONE: Self = Self { hz: 0.0, from: 1.0 };

    /// The pitch a slide of `samples` has got to.
    fn after(self, passed: u64, samples: u32) -> f32 {
        let left = u64::from(samples).saturating_sub(passed);
        if left == 0 || samples == 0 {
            return self.hz;
        }
        self.hz * narrow(self.from.powf(exact(left) / f64::from(samples)))
    }
}

/// How high the last notes of a track are, for the ones that slide from them. Notes that start together are a chord,
/// and each note of the next one slides from its own.
#[derive(Clone, Copy, Debug)]
struct Heights {
    since: u64,
    /// How long the slides of the chord take.
    samples: u32,
    now: [Height; MOST_NOTES as usize],
    count: usize,
    /// Where the chord before had got to when this one started.
    before: [f32; MOST_NOTES as usize],
    counted: usize,
}

impl Heights {
    const NONE: Self = Self {
        since: 0,
        samples: 0,
        now: [Height::NONE; MOST_NOTES as usize],
        count: 0,
        before: [0.0; MOST_NOTES as usize],
        counted: 0,
    };

    /// With one more note, and how many times higher than its own pitch that starts.
    fn with(self, hz: f32, sample: u64, samples: u32) -> (Self, f64) {
        let chord = if self.since == sample {
            self
        } else {
            let passed = sample.saturating_sub(self.since);
            Self {
                since: sample,
                samples,
                count: 0,
                before: self.now.map(|height| height.after(passed, self.samples)),
                counted: self.count,
                ..self
            }
        };
        let last = chord.counted.checked_sub(1).filter(|_| samples > 0);
        let from = last
            .and_then(|last| chord.before.get(chord.count.min(last)))
            .map_or(1.0, |before| f64::from(*before) / f64::from(hz));
        let mut now = chord.now;
        let Some(place) = now.get_mut(chord.count) else {
            return (chord, from);
        };
        *place = Height { hz, from };
        let next = Self {
            now,
            count: chord.count + 1,
            ..chord
        };
        (next, from)
    }
}

/// The pitch of a note. Unknown when an instrument plays its usual note.
fn height(note: Note, instrument: &Instrument) -> Option<f32> {
    let hz = instrument.own_pitch().or(note.frequency)?;
    Some(hz * note.bend)
}

/// One sounding note, and how far it has been cut off.
#[derive(Clone, Copy, Debug)]
struct Sounding {
    voice: Voice,
    /// Counts up with every note of the track.
    order: u32,
    /// The sample it started or glided at.
    since: u64,
    level: f32,
    cut: bool,
    touch: Touch,
    /// Where its touch goes, when it glided into another note.
    next_touch: Touch,
    bend: Bend,
}

impl Sounding {
    /// The next frame, and whether there is more to come. In place, as [`Slot::advance`].
    fn advance(&mut self, sample_rate: f32, motion: Motion) -> (Frame, bool) {
        if self.touch != self.next_touch {
            let most = 1.0 / (LEVEL_SECONDS * sample_rate);
            self.touch = self.touch.towards(self.next_touch, most);
        }
        let motion = Motion {
            filter: motion.filter * self.touch.filter,
            pitch: motion.pitch * narrow(self.bend.now),
            ..motion
        };
        self.bend = self.bend.step();
        let (frame, goes_on) = self.voice.advance(sample_rate, motion);
        let level = self.level;
        if self.cut {
            self.level -= 1.0 / (CUT_SECONDS * sample_rate);
        }
        (
            multiply(self.touch.level, frame).map(|x| x * level),
            goes_on && self.level > 0.0,
        )
    }

    fn cut(self) -> Self {
        Self { cut: true, ..self }
    }
}

/// Slot of a bus.
#[derive(Clone, Copy, Debug)]
struct Bus {
    id: u64,
    place: usize,
}

/// One way out of a track.
#[derive(Clone, Copy, Debug)]
struct Route {
    /// The output without one.
    to: Option<Bus>,
    /// Everything goes here, rather than a share for an effect.
    is_main: bool,
    amount: f32,
    /// On its way to `amount`, so an edit does not click.
    level: f32,
}

/// The ways out of a track in this bar, and as many from before that are fading.
const ROUTES: usize = 2 * (MAX_SENDS + 1);

/// What one track is playing. Outlives the bar it came from.
#[derive(Clone, Copy, Debug)]
struct Slot {
    id: u64,
    /// Its place in the bar, unless it only rings out.
    track: Option<usize>,
    mix: Mix,
    choke_group: Option<u64>,
    ducking: Ducking,
    /// Stays as it was when the track leaves the bar.
    motion: Moving,
    gain: [f32; 2],
    /// The touch of the last note, for a filter that all notes go through, and where it goes.
    touch: Touch,
    next_touch: Touch,
    is_bus: bool,
    /// Whether there is anything to work out. A bus finds out by itself.
    is_sounding: bool,
    /// The first `routed` are in use.
    routes: [Route; ROUTES],
    routed: usize,
    /// How much of the last block it sounded for.
    lasted: usize,
    notes: u32,
    /// Which instrument played the last bar.
    kind: Option<Discriminant<Instrument>>,
    heights: Heights,
    voices: [Option<Sounding>; VOICES],
}

impl Route {
    const NONE: Self = Self {
        to: None,
        is_main: false,
        amount: 0.0,
        level: 0.0,
    };

    fn is_like(&self, other: &Self) -> bool {
        let id = |route: &Self| route.to.map(|bus| bus.id);
        self.is_main == other.is_main && id(self) == id(other)
    }

    /// The same route to where its bus is now, unless that is gone.
    fn found(self, slots: &[Slot]) -> Option<Self> {
        let to = match self.to {
            Some(bus) => Some(Bus::find(bus.id, slots)?),
            None => None,
        };
        Some(Self { to, ..self })
    }
}

impl Bus {
    /// Also one that only rings out.
    fn find(id: u64, slots: &[Slot]) -> Option<Self> {
        let place = slots.iter().position(|slot| slot.id == id && slot.is_bus)?;
        Some(Self { id, place })
    }
}

impl Slot {
    const EMPTY: Self = Self {
        id: 0,
        track: None,
        mix: Mix {
            gain: 0.0,
            pan: 0.0,
            level: [0.0; 2],
            fade: [1.0; 2],
        },
        choke_group: None,
        ducking: Ducking::NONE,
        motion: Moving::STILL,
        gain: [0.0; 2],
        touch: Touch::PLAIN,
        next_touch: Touch::PLAIN,
        is_bus: false,
        is_sounding: false,
        routes: [Route::NONE; ROUTES],
        routed: 0,
        lasted: 0,
        notes: 0,
        kind: None,
        heights: Heights::NONE,
        voices: NO_VOICES,
    };

    fn is_silent(&self) -> bool {
        self.voices.iter().all(Option::is_none)
    }

    /// Keep whatever is still sounding, at the level it has now.
    fn leave_bar(self) -> Self {
        let end = self.mix.fade[1];
        Self {
            track: None,
            mix: Mix {
                fade: [end; 2],
                ..self.mix
            },
            ducking: self.ducking.leave_bar(),
            // After a bar without the track, it has nothing to slide from.
            heights: if self.track.is_some() {
                self.heights
            } else {
                Heights::NONE
            },
            ..self
        }
    }

    fn enter_bar(self, place: usize, track: &Track, now: Now) -> Self {
        let same_track = self.id == track.id;
        let kept = if same_track { self } else { Self::EMPTY };
        let kind = Some(discriminant(&track.usual.instrument));
        Self {
            id: track.id,
            track: Some(place),
            mix: track.mix,
            motion: kept.motion.renewed(),
            choke_group: track.choke_group,
            is_bus: track.usual.instrument == Instrument::Bus,
            ducking: kept
                .ducking
                .enter_bar(track.duck, same_track, now.sample, now.sample_rate),
            // A track takes its level with its first note, but a bus has none.
            gain: if track.usual.instrument == Instrument::Bus && !same_track {
                track.mix.level.map(|level| level * track.mix.fade[0])
            } else {
                kept.gain
            },
            kind,
            // Another instrument has nothing to slide from.
            heights: if kept.kind == kind {
                kept.heights
            } else {
                Heights::NONE
            },
            ..kept
        }
    }

    fn routes(&self) -> impl Iterator<Item = &Route> + Clone {
        self.routes.iter().take(self.routed)
    }

    /// Point it at the buses its track plays into. The ways it no longer goes fade out, and new ones fade in unless the
    /// track is `idle`. Without a track, its last sound still goes where it went, as long as that is there.
    fn connect(self, track: Option<&Track>, idle: bool, slots: &[Self]) -> Self {
        let before = self.routes().filter_map(|route| route.found(slots));
        let Some(track) = track else {
            return self.with_routes(before);
        };
        let main = Route {
            to: track.out.and_then(|id| Bus::find(id, slots)),
            is_main: true,
            amount: 1.0,
            level: 0.0,
        };
        let sends = track.sends.iter().filter_map(|Send { to, amount }| {
            Some(Route {
                to: Some(Bus::find(*to, slots)?),
                amount: *amount,
                ..Route::NONE
            })
        });
        let wanted = std::iter::once(main).chain(sends);
        let old = before
            .clone()
            .filter(|route| route.level > 0.0 && !wanted.clone().any(|other| other.is_like(route)))
            .map(|route| Route {
                amount: 0.0,
                ..route
            });
        let new = wanted.clone().map(|route| Route {
            level: match self.routes().find(|known| known.is_like(&route)) {
                Some(known) if !idle => known.level,
                _ if idle => route.amount,
                _ => 0.0,
            },
            ..route
        });
        self.with_routes(new.chain(old))
    }

    fn with_routes(self, wanted: impl Iterator<Item = Route>) -> Self {
        let mut routes = [Route::NONE; ROUTES];
        let mut count = 0;
        for (place, route) in routes.iter_mut().zip(wanted) {
            *place = route;
            count += 1;
        }
        Self {
            routes,
            routed: count,
            ..self
        }
    }

    fn target(&self, moment: Moment) -> [f32; 2] {
        let [from, to] = self.mix.fade;
        let fade = from + (to - from) * moment.once();
        let motion = self.motion.now;
        let level = if motion.pan == 0.0 {
            self.mix.level
        } else {
            pan(self.mix.pan + motion.pan).map(|side| self.mix.gain * side)
        };
        level.map(|level| level * fade * motion.level)
    }

    /// Tracks of a choke group that hit together sound together.
    fn cut_before(self, sample: u64) -> Self {
        let cut = |voice: Sounding| {
            if voice.since < sample {
                voice.cut()
            } else {
                voice
            }
        };
        Self {
            voices: self.voices.map(|voice| voice.map(cut)),
            ..self
        }
    }

    fn cut_from(self, order: u32) -> Self {
        let cut = |voice: Sounding| {
            if voice.order <= order {
                voice.cut()
            } else {
                voice
            }
        };
        Self {
            voices: self.voices.map(|voice| voice.map(cut)),
            ..self
        }
    }

    /// Glide the held note into this one, if there is one.
    fn slide(self, event: &Event, instrument: &Instrument, now: Now) -> Option<Self> {
        let (place, glided) = self.voices.iter().enumerate().find_map(|(place, voice)| {
            let held = voice.filter(|voice| !voice.cut)?;
            let voice = held
                .voice
                .slide_to(event.note, instrument, now.sample_rate)?;
            let glided = Sounding {
                voice,
                since: now.sample,
                next_touch: event.touch,
                ..held
            };
            Some((place, glided))
        })?;
        Some(self.with_voice(place, &glided))
    }

    fn with_voice(self, place: usize, voice: &Sounding) -> Self {
        let mut voices = self.voices;
        if let Some(old) = voices.get_mut(place) {
            *old = Some(*voice);
        }
        Self { voices, ..self }
    }

    /// `idle` when nothing of the track can be heard, echoes included.
    fn start(self, event: &Event, track: &Track, moment: Moment, now: Now, idle: bool) -> Self {
        let Manner { instrument, glide } = track.manner(event);
        let Some(voice) = instrument.start(event.note) else {
            return self;
        };
        let samples = whole(f64::from(glide * now.sample_rate));
        let (heights, from) = height(event.note, instrument).map_or((self.heights, 1.0), |hz| {
            self.heights.with(hz, now.sample, samples)
        });
        let bend = Bend::new(event.note.bend, from, samples);
        let order = self.notes.wrapping_add(1);
        // A silent track takes its level at once, so the front of the note is not softened.
        let gain = if idle { self.target(moment) } else { self.gain };
        let slot = self.cut_from(order.saturating_sub(instrument.most_notes()));
        let place = slot
            .voices
            .iter()
            .enumerate()
            .min_by_key(|(_, voice)| voice.map_or(0, |voice| voice.order))
            .map_or(0, |(place, _)| place);
        let new = Sounding {
            voice,
            order,
            since: now.sample,
            level: 1.0,
            cut: false,
            touch: event.touch,
            next_touch: event.touch,
            bend,
        };
        Self {
            gain,
            heights,
            notes: order,
            ..slot.with_voice(place, &new)
        }
    }

    /// Work out a block. What is in it already goes in: on a bus that is the sound of others.
    fn fill(
        &mut self,
        chain: &mut Chain,
        movements: &[Movement],
        moments: &[Moment],
        now: Now,
        block: &mut [Frame],
    ) {
        self.lasted = 0;
        for ((place, moment), number) in block.iter_mut().zip(moments).zip(0..) {
            let now = Now {
                sample: now.sample + number,
                ..now
            };
            *place = self.advance(chain, movements, *moment, now, *place);
            self.lasted += 1;
            if !self.is_bus && self.is_silent() && !chain.is_ringing() {
                break;
            }
        }
    }

    /// Hand what a track or bus just did to its buses, and to `output`.
    fn give(
        &mut self,
        sound: &[Frame],
        blocks: &mut [Box<[Frame]>],
        output: &mut [Frame],
        rate: f32,
    ) {
        let most = 1.0 / (LEVEL_SECONDS * rate);
        for route in self.routes.iter_mut().take(self.routed) {
            let target = match route.to {
                None => Some(&mut *output),
                Some(bus) => blocks.get_mut(bus.place).map(|block| &mut **block),
            };
            for (sound, place) in sound
                .iter()
                .take(self.lasted)
                .zip(target.into_iter().flatten())
            {
                route.level += (route.amount - route.level).clamp(-most, most);
                *place = add(*place, sound.map(|x| x * route.level));
            }
        }
    }

    /// Updated in place because copying every track for every sample costs more than the sound does.
    /// Only [`Slot::fill`] calls this, for an engine that [`Engine::render`] owns.
    fn advance(
        &mut self,
        chain: &mut Chain,
        movements: &[Movement],
        moment: Moment,
        now: Now,
        input: Frame,
    ) -> Frame {
        let Now {
            sample,
            sample_rate,
        } = now;
        let most = 1.0 / (LEVEL_SECONDS * sample_rate);
        if self.track.is_some() {
            self.motion = self.motion.step(movements, moment, most);
        }
        let motion = Motion {
            tempo: moment.sample,
            ..self.motion.now
        };
        let target = self.target(moment);
        for (gain, target) in self.gain.iter_mut().zip(target) {
            *gain += (target - *gain).clamp(-most, most);
        }
        let mut frame = input;
        for place in &mut self.voices {
            if let Some(voice) = place {
                let (heard, goes_on) = voice.advance(sample_rate, motion);
                frame = add(frame, heard);
                if !goes_on {
                    *place = None;
                }
            }
        }
        if self
            .gain
            .iter()
            .chain(&self.mix.level)
            .all(|level| *level == 0.0)
        {
            self.voices.fill(None);
        }
        if self.touch != self.next_touch {
            self.touch = self.touch.towards(self.next_touch, most);
        }
        let (frame, next) = std::mem::take(chain).step(
            frame,
            effects::Moment {
                time: Time {
                    sample,
                    sample_rate,
                },
                filter: motion.filter * self.touch.filter,
                resonance: motion.resonance,
            },
        );
        *chain = next;
        let level = self.ducking.level(sample);
        multiply(self.gain.map(|gain| gain * level), frame)
    }
}

/// A slot, its effects and what it makes of a block.
type Part<'a> = ((&'a mut Slot, &'a mut Chain), &'a mut Box<[Frame]>);

/// Everything needed to work out the next sample.
///
/// [`Engine::step`] takes the engine and returns the next one. A clone is a saved state: playing on
/// from it gives exactly the samples the original would have given.
#[derive(Clone, Debug)]
pub struct Engine {
    sample_rate: f32,
    bar: Box<Bar>,
    /// Bar of the song that is due now. Differs from the bar's own number when a bar repeats.
    number: u64,
    /// How often the bar has been played before, because the next one was late.
    repeats: u32,
    sample: u64,
    /// Exact start of the bar in samples, which is rarely a whole number.
    bar_start: f64,
    next_event: usize,
    slots: Box<[Slot]>,
    /// Effects of each slot.
    chains: Box<[Chain]>,
    /// Slot of each track in the bar.
    places: Box<[Option<usize>]>,
    /// What each slot made of this block. A bus finds there what it was sent.
    blocks: Box<[Box<[Frame]>]>,
    /// Slots of the buses, each after the ones that play into it.
    buses: Box<[Option<usize>]>,
}

impl Engine {
    /// An engine at the first sample of `bar`. Allocates everything the engine will ever need.
    #[must_use]
    pub fn new(bar: Box<Bar>, sample_rate: u32) -> Self {
        Self {
            sample_rate: approximate(sample_rate),
            number: bar.number,
            bar,
            repeats: 0,
            sample: 0,
            bar_start: 0.0,
            next_event: 0,
            slots: vec![Slot::EMPTY; SLOTS].into(),
            chains: vec![Chain::default(); SLOTS].into(),
            places: vec![None; MAX_TRACKS].into(),
            blocks: vec![vec![[0.0; 2]; BLOCK].into(); SLOTS].into(),
            buses: vec![None; SLOTS].into(),
        }
        .enter_bar()
    }

    /// True when the bar has been played and the next one is due.
    #[must_use]
    pub fn at_bar_line(&self) -> bool {
        exact(self.sample) + ROUNDING >= self.bar_start + self.bar.length
    }

    /// Number of the bar that is playing, counted from the start of the song.
    #[must_use]
    pub fn bar_number(&self) -> u64 {
        self.number
    }

    pub(crate) fn revision(&self) -> u64 {
        self.bar.revision
    }

    /// Samples played so far.
    #[must_use]
    pub fn sample(&self) -> u64 {
        self.sample
    }

    /// Move to the next bar, or play this one again when there is none.
    ///
    /// Notes that are still sounding carry on. Returns the bar that is finished with, so the caller
    /// can free it away from the audio thread.
    #[must_use]
    pub fn next_bar(self, next: Option<Box<Bar>>) -> (Self, Option<Box<Bar>>) {
        let bar_start = self.bar_start + self.bar.length;
        let (bar, repeats, finished) = match next {
            Some(next) => (next, 0, Some(self.bar)),
            None => (self.bar, self.repeats.saturating_add(1), None),
        };
        let engine = Self {
            bar,
            number: self.number + 1,
            repeats,
            bar_start,
            next_event: 0,
            ..self
        };
        (engine.enter_bar(), finished)
    }

    fn now(&self) -> Now {
        Now {
            sample: self.sample,
            sample_rate: self.sample_rate,
        }
    }

    /// Give each track of the bar a slot: the one it already has, else a silent one.
    fn enter_bar(mut self) -> Self {
        let now = self.now();
        for slot in &mut self.slots {
            *slot = slot.leave_bar();
        }
        // The last bar may have had more tracks.
        for place in &mut self.places {
            *place = None;
        }
        for (index, (place, track)) in self.places.iter_mut().zip(&mut self.bar.tracks).enumerate()
        {
            *place = self.slots.iter().position(|slot| slot.id == track.id);
            if let Some(place) = *place {
                enter(
                    &mut self.slots,
                    &mut self.chains,
                    place,
                    (index, track),
                    true,
                    now,
                );
            }
        }
        for (index, (place, track)) in self.places.iter_mut().zip(&mut self.bar.tracks).enumerate()
        {
            if place.is_some() {
                continue;
            }
            // There are more slots than tracks, so one is always free. It may still be ringing out.
            *place = self
                .slots
                .iter()
                .zip(&self.chains)
                .enumerate()
                .filter(|(_, (slot, _))| slot.track.is_none())
                .min_by_key(|(_, (slot, chain))| !slot.is_silent() || chain.is_ringing())
                .map(|(place, _)| place);
            if let Some(place) = *place {
                enter(
                    &mut self.slots,
                    &mut self.chains,
                    place,
                    (index, track),
                    false,
                    now,
                );
            }
        }
        self.connect()
    }

    /// Find the slots of the buses, and point every track at the ones it plays into.
    fn connect(mut self) -> Self {
        for place in 0..SLOTS {
            let (Some(slot), Some(chain)) =
                (self.slots.get(place).copied(), self.chains.get(place))
            else {
                continue;
            };
            let is_quiet = slot.is_silent() && !chain.is_ringing();
            let idle = slot.routed == 0 || (is_quiet && !slot.is_bus);
            let track = slot.track.and_then(|track| self.bar.tracks.get(track));
            let connected = slot.connect(track, idle, &self.slots);
            // One that was a bus before may still echo.
            let is_sounding = slot.is_sounding || (!slot.is_bus && !is_quiet);
            if let Some(slot) = self.slots.get_mut(place) {
                *slot = Slot {
                    is_sounding,
                    ..connected
                };
            }
        }
        // Those that ring out come first, in the order they had, because they may play into one that stays.
        let mut before = [None; SLOTS];
        for (place, bus) in before.iter_mut().zip(&self.buses) {
            *place = *bus;
        }
        let playing = self.places.iter().copied().flatten();
        let mut buses = before
            .iter()
            .copied()
            .flatten()
            .filter(|place| self.rings_out(*place))
            .chain(playing)
            .filter(|place| self.slots.get(*place).is_some_and(|slot| slot.is_bus));
        let waiting = [(); SLOTS].map(|()| buses.next());
        let order = in_order(&waiting, &self.slots);
        for (place, bus) in self.buses.iter_mut().zip(order) {
            *place = bus;
        }
        self
    }

    /// True for a slot without a track that still has something to say, or is still played into.
    fn rings_out(&self, place: usize) -> bool {
        let has_no_track = self
            .slots
            .get(place)
            .is_some_and(|slot| slot.track.is_none());
        let rings = |place: usize| self.chains.get(place).is_some_and(Chain::is_ringing);
        let is_fed = || {
            self.slots.iter().any(|slot| {
                (slot.is_bus || slot.is_sounding)
                    && slot
                        .routes()
                        .any(|route| route.to.is_some_and(|bus| bus.place == place))
            })
        };
        has_no_track && (rings(place) || is_fed())
    }

    fn play(mut self, event: &Event, moment: Moment) -> Self {
        let place = self.places.get(event.track).copied().flatten();
        let (Some(place), Some(track)) = (place, self.bar.tracks.get(event.track)) else {
            return self;
        };
        let (Some(slot), Some(chain)) = (self.slots.get(place).copied(), self.chains.get(place))
        else {
            return self;
        };
        let now = self.now();
        if slot.choke_group.is_some() {
            self.slots
                .iter_mut()
                .filter(|other| other.id != slot.id && other.choke_group == slot.choke_group)
                .for_each(|other| *other = other.cut_before(now.sample));
        }
        for other in &mut self.slots {
            if other.ducking.follows(event.track) {
                other.ducking = other.ducking.hit(self.sample);
            }
        }
        let Some(slot) = self.slots.get(place).copied() else {
            return self;
        };
        let slot = Slot {
            motion: Moving::starting(&track.movements, moment),
            ..slot
        };
        let idle = slot.is_silent() && !chain.is_ringing();
        let next_touch = if track.usual.instrument.has_filter() {
            Touch::PLAIN
        } else {
            event.touch
        };
        let slot = Slot {
            touch: if idle { next_touch } else { slot.touch },
            next_touch,
            ..slot
        };
        let playing = slot
            .slide(event, &track.manner(event).instrument, now)
            .unwrap_or_else(|| slot.start(event, track, moment, now, idle));
        if let Some(old) = self.slots.get_mut(place) {
            *old = Slot {
                is_sounding: true,
                ..playing
            };
        }
        self
    }

    /// The next stereo frame, and the engine after it. Never allocates.
    ///
    /// At a bar line with no [`Engine::next_bar`], the bar repeats.
    #[must_use]
    pub fn step(self) -> (Frame, Self) {
        let mut frame = [[0.0; 2]];
        let engine = self.render(&mut frame);
        let [frame] = frame;
        (frame, engine)
    }

    /// Fill `output` with the next frames, and return the engine after them. Never allocates.
    ///
    /// The frames are the same however many are asked for at a time.
    #[must_use]
    pub fn render(self, output: &mut [Frame]) -> Self {
        self.render_with(output, false)
    }

    /// The same as [`Engine::render`], with the tracks shared between all cores. Waits for them, so it is not for an
    /// audio thread.
    #[must_use]
    pub fn render_on_all_cores(self, output: &mut [Frame]) -> Self {
        self.render_with(output, true)
    }

    fn render_with(self, output: &mut [Frame], all_cores: bool) -> Self {
        let mut engine = self;
        let mut rest = output;
        while !rest.is_empty() {
            if engine.at_bar_line() {
                engine = engine.next_bar(None).0;
            }
            engine = engine.start_notes();
            let count = engine.until_something_happens(rest.len().min(BLOCK));
            let (now, later) = rest.split_at_mut(count);
            engine.fill(now, all_cores);
            rest = later;
        }
        engine
    }

    /// Frames until the bar line, from 1 to `most`. Rendering that many leaves the engine at the line.
    #[must_use]
    pub fn until_bar_line(&self, most: usize) -> usize {
        self.until(self.bar.length, most)
    }

    fn until(&self, next: f64, most: usize) -> usize {
        (1..most)
            .zip(1..)
            .find(|(_, samples)| self.position(*samples) + ROUNDING >= next)
            .map_or(most, |(count, _)| count)
    }

    fn position(&self, samples: u64) -> f64 {
        exact(self.sample + samples) - self.bar_start
    }

    fn moment(&self, samples: u64) -> Moment {
        Moment {
            progress: narrow(self.position(samples) / self.bar.length),
            repeats: self.repeats,
            sample: 1.0 / self.bar.length,
        }
    }

    /// Samples until the next note or bar line, from 1 to `most`.
    fn until_something_happens(&self, most: usize) -> usize {
        let event = self.bar.events.get(self.next_event);
        let next = event.map_or(self.bar.length, |event| event.at.min(self.bar.length));
        self.until(next, most)
    }

    /// Work out a block in which no note starts. Updated in place, as [`Slot::advance`] is.
    fn fill(&mut self, output: &mut [Frame], all_cores: bool) {
        let count = output.len();
        let now = self.now();
        let mut moments = [self.moment(0); BLOCK];
        for (moment, samples) in moments.iter_mut().take(count).zip(0..) {
            *moment = self.moment(samples);
        }
        let moments = moments.get(..count).unwrap_or_default();
        for place in self.buses.iter().map_while(|place| *place) {
            if let Some(block) = self.blocks.get_mut(place) {
                block.fill([0.0; 2]);
            }
        }

        let bar = &self.bar;
        let play = |slot: &mut Slot, chain: &mut Chain, block: &mut [Frame]| {
            let track = slot.track.and_then(|track| bar.tracks.get(track));
            let movements = track.map_or(&[][..], |track| &track.movements);
            slot.fill(chain, movements, moments, now, block);
        };
        let is_track = |slot: &Slot| slot.is_sounding && !slot.is_bus;
        let play_track = |((slot, chain), block): Part| {
            if is_track(slot) {
                block
                    .iter_mut()
                    .take(count)
                    .for_each(|frame| *frame = [0.0; 2]);
                play(slot, chain, block);
            }
        };
        let work = count * self.slots.iter().filter(|slot| is_track(slot)).count();
        if all_cores && work >= WORTH_SHARING {
            self.slots
                .par_iter_mut()
                .zip(self.chains.par_iter_mut())
                .zip(self.blocks.par_iter_mut())
                .with_max_len(1)
                .for_each(play_track);
        } else {
            self.slots
                .iter_mut()
                .zip(&mut self.chains)
                .zip(&mut self.blocks)
                .for_each(play_track);
        }

        output.fill([0.0; 2]);
        for (place, (slot, chain)) in self.slots.iter_mut().zip(&self.chains).enumerate() {
            if !is_track(slot) {
                continue;
            }
            let sound = self.blocks.get_mut(place).map_or_default(std::mem::take);
            slot.give(&sound, &mut self.blocks, output, self.sample_rate);
            if let Some(block) = self.blocks.get_mut(place) {
                *block = sound;
            }
            if slot.is_silent() && !chain.is_ringing() {
                slot.is_sounding = false;
            }
        }
        for place in self.buses.iter().map_while(|place| *place) {
            let (Some(slot), Some(chain)) = (self.slots.get_mut(place), self.chains.get_mut(place))
            else {
                continue;
            };
            let mut sound = self.blocks.get_mut(place).map_or_default(std::mem::take);
            play(slot, chain, &mut sound);
            slot.give(&sound, &mut self.blocks, output, self.sample_rate);
            if let Some(block) = self.blocks.get_mut(place) {
                *block = sound;
            }
        }
        for frame in output {
            *frame = frame.map(|sample| limit(sample * MASTER_LEVEL));
        }
        self.sample += count as u64;
    }

    fn start_notes(self) -> Self {
        let position = self.position(0);
        let moment = self.moment(0);
        let mut engine = self;
        while let Some(event) = engine.bar.events.get(engine.next_event).copied() {
            if event.at > position + ROUNDING {
                break;
            }
            engine.next_event += 1;
            engine = engine.play(&event, moment);
        }
        engine
    }
}

/// Buses, each after the ones that play into it, and otherwise as they were.
fn in_order(buses: &[Option<usize>; SLOTS], slots: &[Slot]) -> [Option<usize>; SLOTS] {
    let mut waiting = *buses;
    [(); SLOTS].map(|()| {
        let is_fed = |place: usize| {
            waiting.iter().flatten().any(|from| {
                *from != place
                    && slots.get(*from).is_some_and(|slot| {
                        slot.routes()
                            .any(|route| route.to.is_some_and(|bus| bus.place == place))
                    })
            })
        };
        let free = waiting
            .iter()
            .position(|bus| bus.is_some_and(|place| !is_fed(place)));
        let next = free.or_else(|| waiting.iter().position(Option::is_some))?;
        waiting.get_mut(next).and_then(Option::take)
    })
}

fn enter(
    slots: &mut [Slot],
    chains: &mut [Chain],
    place: usize,
    (index, track): (usize, &mut Track),
    same_track: bool,
    now: Now,
) {
    if let (Some(slot), Some(chain)) = (slots.get_mut(place), chains.get_mut(place)) {
        *slot = slot.enter_bar(index, track, now);
        let wanted = std::mem::take(&mut track.effects);
        (*chain, track.effects) = std::mem::take(chain).enter_bar(wanted, same_track);
    }
}

fn add([a, b]: Frame, [c, d]: Frame) -> Frame {
    [a + c, b + d]
}

fn multiply([a, b]: [f32; 2], [c, d]: Frame) -> Frame {
    [a * c, b * d]
}

/// Leaves quiet sound alone and bends loud peaks so the output never passes 1.
fn limit(sample: f32) -> f32 {
    const KNEE: f32 = 0.8;
    let over = sample.abs() - KNEE;
    if over <= 0.0 {
        sample
    } else {
        (KNEE + (1.0 - KNEE) * (over / (1.0 - KNEE)).tanh()).copysign(sample)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_slide_stays_in_tune_and_lands_on_its_note() {
        const SAMPLES: u32 = 60 * 48_000;
        let cents = |a: f64, b: f64| 1_200.0 * (a / b).log2().abs();
        for semitones in [-1.0_f64, 1.0, 12.0] {
            let from = (semitones / 12.0).exp2();
            let mut bend = Bend::new(2.0, from, SAMPLES);
            for sample in 0..SAMPLES {
                let left = f64::from(SAMPLES - sample) / f64::from(SAMPLES);
                assert!(cents(bend.now, 2.0 * from.powf(left)) < 0.01, "at {sample}");
                bend = bend.step();
            }
            assert_eq!((bend.now, bend.step().now), (2.0, 2.0));
        }
    }
}
