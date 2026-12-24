use crate::bar::{Bar, Event, MAX_SENDS, MAX_TRACKS, Mix, Send, Track, pan};
use crate::convert::{approximate, exact, narrow};
use crate::duck::Ducking;
use crate::effects::{self, Chain, Time};
use crate::motion::{Moment, Motion, Movement, Moving};
use crate::sound::Frame;
use crate::voices::{Instrument, Voice};

/// Twice the most tracks in a bar, so tracks an edit removed can ring out beside the new ones.
const SLOTS: usize = 2 * MAX_TRACKS;
const _: () = assert!(SLOTS <= u128::BITS as usize);
/// Voices per track. Half may sound freely, the rest are for ones being cut off.
const VOICES: usize = 8;
const MOST_SOUNDING: u32 = 4;
const _: () = assert!(MOST_SOUNDING as usize * 2 == VOICES);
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

/// One sounding note, and how far it has been cut off.
#[derive(Clone, Copy, Debug)]
struct Sounding {
    voice: Voice,
    /// Counts up with every note of the track.
    order: u32,
    level: f32,
    cut: bool,
}

impl Sounding {
    /// The next frame, and whether there is more to come. In place, as [`Slot::advance`].
    fn advance(&mut self, sample_rate: f32, motion: Motion) -> (Frame, bool) {
        let (frame, goes_on) = self.voice.advance(sample_rate, motion);
        let level = self.level;
        if self.cut {
            self.level -= 1.0 / (CUT_SECONDS * sample_rate);
        }
        (frame.map(|x| x * level), goes_on && self.level > 0.0)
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

#[derive(Clone, Copy, Debug)]
struct Sending {
    bus: Bus,
    amount: f32,
    /// On its way to `amount`, so an edit does not click.
    level: f32,
}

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
    is_bus: bool,
    /// The bus it plays into, instead of the output.
    out: Option<Bus>,
    sends: [Option<Sending>; MAX_SENDS],
    notes: u32,
    voices: [Option<Sounding>; VOICES],
}

impl Bus {
    fn find(id: u64, slots: &[Slot]) -> Option<Self> {
        let place = slots
            .iter()
            .position(|slot| slot.id == id && slot.is_bus && slot.track.is_some())?;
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
        is_bus: false,
        out: None,
        sends: [None; MAX_SENDS],
        notes: 0,
        voices: [None; VOICES],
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
            ..self
        }
    }

    fn enter_bar(self, place: usize, track: &Track, now: Now) -> Self {
        let same_track = self.id == track.id;
        let kept = if same_track { self } else { Self::EMPTY };
        Self {
            id: track.id,
            track: Some(place),
            mix: track.mix,
            motion: kept.motion.renewed(),
            choke_group: track.choke_group,
            is_bus: track.instrument == Instrument::Bus,
            ducking: kept
                .ducking
                .enter_bar(track.duck, same_track, now.sample, now.sample_rate),
            // A track takes its level with its first note, but a bus has none.
            gain: if track.instrument == Instrument::Bus && !same_track {
                track.mix.level.map(|level| level * track.mix.fade[0])
            } else {
                kept.gain
            },
            ..kept
        }
    }

    /// Point it at the buses its track plays into. Without a track, its last sound still goes where it went, as long as
    /// that is there.
    fn connect(self, track: Option<&Track>, slots: &[Self]) -> Self {
        let Some(track) = track else {
            return Self {
                out: self.out.and_then(|bus| Bus::find(bus.id, slots)),
                sends: self.sends.map(|sending| {
                    let sending = sending?;
                    let bus = Bus::find(sending.bus.id, slots)?;
                    Some(Sending { bus, ..sending })
                }),
                ..self
            };
        };
        let mut wanted = track.sends.iter();
        Self {
            out: track.out.and_then(|id| Bus::find(id, slots)),
            sends: [(); MAX_SENDS].map(|()| {
                let Send { to, amount } = *wanted.next()?;
                let bus = Bus::find(to, slots)?;
                let before = self.sends.iter().flatten().find(|sent| sent.bus.id == to);
                let start = if self.is_silent() { amount } else { 0.0 };
                Some(Sending {
                    bus,
                    amount,
                    level: before.map_or(start, |sent| sent.level),
                })
            }),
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

    fn cut(self) -> Self {
        Self {
            voices: self.voices.map(|voice| voice.map(Sounding::cut)),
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
    fn slide(self, event: &Event, instrument: &Instrument, sample_rate: f32) -> Option<Self> {
        let (place, glided) = self.voices.iter().enumerate().find_map(|(place, voice)| {
            let held = voice.filter(|voice| !voice.cut)?;
            let voice = held.voice.slide_to(event.note, instrument, sample_rate)?;
            Some((place, Sounding { voice, ..held }))
        })?;
        Some(self.with_voice(place, glided))
    }

    fn with_voice(self, place: usize, voice: Sounding) -> Self {
        let mut voices = self.voices;
        if let Some(old) = voices.get_mut(place) {
            *old = Some(voice);
        }
        Self { voices, ..self }
    }

    /// `idle` when nothing of the track can be heard, echoes included.
    fn start(self, event: &Event, instrument: &Instrument, moment: Moment, idle: bool) -> Self {
        let Some(voice) = instrument.start(event.note) else {
            return self;
        };
        let order = self.notes.wrapping_add(1);
        let keep = if instrument.one_note_at_a_time() {
            1
        } else {
            MOST_SOUNDING
        };
        // A silent track takes its level at once, so the front of the note is not softened.
        let gain = if idle { self.target(moment) } else { self.gain };
        let slot = self.cut_from(order.saturating_sub(keep));
        let place = slot
            .voices
            .iter()
            .enumerate()
            .min_by_key(|(_, voice)| voice.map_or(0, |voice| voice.order))
            .map_or(0, |(place, _)| place);
        let new = Sounding {
            voice,
            order,
            level: 1.0,
            cut: false,
        };
        Self {
            gain,
            notes: order,
            ..slot.with_voice(place, new)
        }
    }

    /// Updated in place because copying every track for every sample costs more than the sound does.
    /// Only [`Engine::step`] calls this, on an engine it owns.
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
            self.motion = self.motion.step(movements, moment);
        }
        let motion = self.motion.now;
        let target = self.target(moment);
        for (gain, target) in self.gain.iter_mut().zip(target) {
            *gain += (target - *gain).clamp(-most, most);
        }
        for sending in self.sends.iter_mut().flatten() {
            sending.level += (sending.amount - sending.level).clamp(-most, most);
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
            self.voices = [None; VOICES];
        }
        let (frame, next) = std::mem::take(chain).step(
            frame,
            effects::Moment {
                time: Time {
                    sample,
                    sample_rate,
                },
                filter: motion.filter,
            },
        );
        *chain = next;
        let level = self.ducking.level(sample);
        multiply(self.gain.map(|gain| gain * level), frame)
    }
}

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
    /// One bit per slot, set while it sounds.
    sounding: u128,
    /// Slot of each track in the bar.
    places: Box<[Option<usize>]>,
    /// What each bus has been sent in this sample.
    inputs: Box<[Frame]>,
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
            sounding: 0,
            places: vec![None; MAX_TRACKS].into(),
            inputs: vec![[0.0; 2]; SLOTS].into(),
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
        let playing = self.places.iter().copied().flatten();
        let ringing = (0..SLOTS).filter(|place| {
            let slot = self.slots.get(*place);
            slot.is_some_and(|slot| slot.track.is_none())
        });
        let is_bus = |place: &usize| self.slots.get(*place).is_some_and(|slot| slot.is_bus);
        let mut buses = playing.chain(ringing).filter(is_bus);
        for place in &mut self.buses {
            *place = buses.next();
        }
        drop(buses);
        for place in 0..SLOTS {
            let Some(slot) = self.slots.get(place).copied() else {
                continue;
            };
            let track = slot.track.and_then(|track| self.bar.tracks.get(track));
            let connected = slot.connect(track, &self.slots);
            if let Some(slot) = self.slots.get_mut(place) {
                *slot = connected;
            }
        }
        self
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
        if slot.choke_group.is_some() {
            self.slots
                .iter_mut()
                .filter(|other| other.id != slot.id && other.choke_group == slot.choke_group)
                .for_each(|other| *other = other.cut());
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
        let playing = slot
            .slide(event, &track.instrument, self.sample_rate)
            .unwrap_or_else(|| slot.start(event, &track.instrument, moment, idle));
        if let Some(old) = self.slots.get_mut(place) {
            *old = playing;
        }
        self.sounding |= 1 << place;
        self
    }

    /// The next stereo frame, and the engine after it. Never allocates.
    ///
    /// At a bar line with no [`Engine::next_bar`], the bar repeats.
    #[must_use]
    pub fn step(self) -> (Frame, Self) {
        let engine = if self.at_bar_line() {
            self.next_bar(None).0
        } else {
            self
        };
        let position = exact(engine.sample) - engine.bar_start;
        let moment = Moment {
            progress: narrow(position / engine.bar.length),
            repeats: engine.repeats,
            sample: narrow(1.0 / engine.bar.length),
        };
        let mut engine = engine.start_notes(position, moment);

        let now = engine.now();
        let mut mixed = [0.0; 2];
        let mut waiting = engine.sounding;
        while waiting != 0 {
            let place = waiting.trailing_zeros() as usize;
            waiting &= waiting - 1;
            let (Some(slot), Some(chain)) =
                (engine.slots.get_mut(place), engine.chains.get_mut(place))
            else {
                continue;
            };
            if slot.is_bus {
                continue;
            }
            let track = slot.track.and_then(|track| engine.bar.tracks.get(track));
            let movements = track.map_or(&[][..], |track| &track.movements);
            let heard = slot.advance(chain, movements, moment, now, [0.0; 2]);
            mixed = add(mixed, give(&mut engine.inputs, slot, heard));
            if slot.is_silent() && !chain.is_ringing() {
                engine.sounding &= !(1 << place);
            }
        }
        for place in engine.buses.iter().copied().map_while(|place| place) {
            let (Some(slot), Some(chain), Some(input)) = (
                engine.slots.get_mut(place),
                engine.chains.get_mut(place),
                engine.inputs.get_mut(place),
            ) else {
                continue;
            };
            let input = std::mem::take(input);
            let track = slot.track.and_then(|track| engine.bar.tracks.get(track));
            let movements = track.map_or(&[][..], |track| &track.movements);
            let heard = slot.advance(chain, movements, moment, now, input);
            mixed = add(mixed, give(&mut engine.inputs, slot, heard));
        }
        engine.sample += 1;
        (mixed.map(|sample| limit(sample * MASTER_LEVEL)), engine)
    }

    fn start_notes(self, position: f64, moment: Moment) -> Self {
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

/// Hand the sound of a track to its buses, and return what goes straight to the output.
fn give(inputs: &mut [Frame], slot: &Slot, sound: Frame) -> Frame {
    for Sending { bus, level, .. } in slot.sends.iter().flatten() {
        if let Some(input) = inputs.get_mut(bus.place) {
            *input = add(*input, sound.map(|x| x * level));
        }
    }
    match slot.out.and_then(|bus| inputs.get_mut(bus.place)) {
        Some(input) => {
            *input = add(*input, sound);
            [0.0; 2]
        }
        None => sound,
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
