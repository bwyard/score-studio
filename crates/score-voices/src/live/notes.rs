//! Many notes that are played by hand, by their keys.

use super::{CUT, FULL, Key, Knobs, LiveNote, Reins, within};
use crate::convert::whole;
use crate::instrument::Instrument;
use crate::sound::Frame;

/// The most notes that anybody can ask for.
const MOST_NOTES: usize = 64;
/// Places for notes that are being cut off to make room.
const SPARE: usize = 8;
/// Keys that are remembered while one note is played at a time.
const MOST_KEYS: usize = 32;
/// Seconds in which a note may still be getting louder. How well it is heard says nothing yet.
const YOUNG: f32 = 0.5;
/// Seconds in which what was heard of a note counts about a third.
const FORGOTTEN: f32 = 0.05;
/// Nobody hears less than this.
const NOTHING: f32 = 1e-6;

#[derive(Clone, Debug)]
struct Sounding {
    id: u32,
    note: LiveNote,
    /// Counts up with every note.
    order: u64,
    is_down: bool,
    /// How loud it was lately.
    heard: f32,
    last: Frame,
}

impl Sounding {
    /// Samples that it still lasts, however short its key was down.
    fn owed(&self) -> u64 {
        self.note.least.saturating_sub(self.note.sounded)
    }

    /// How soon it makes room for a new note of a key, the lowest first: the old note of that key, those that were let go,
    /// the others, and last those whose level says nothing yet. The quietest of each go first, then the oldest.
    ///
    /// A tap counts as let go only after its shortest time, and one that is hit never, because that ends by itself.
    fn turn(&self, id: u32, is_hit: bool) -> (u8, f32, u64) {
        let young = whole(f64::from(YOUNG * self.note.sample_rate));
        let is_left = self.note.is_let_go && !is_hit && self.owed() == 0;
        let is_young = !is_left && self.note.sounded < u64::from(young);
        let group = match (self.id == id, is_left, is_young) {
            (true, ..) => 0,
            (_, true, _) => 1,
            (.., false) => 2,
            _ => 3,
        };
        (group, if is_young { 0.0 } else { self.heard }, self.order)
    }

    /// Add its next frames, until it is over.
    fn add_to(&mut self, frames: &mut [Frame], fades: f32) {
        for frame in frames {
            if self.note.is_over() {
                break;
            }
            let [left, right] = self.note.step();
            self.last = [left, right];
            self.heard = (self.heard * fades).max(left.abs()).max(right.abs());
            if self.heard < NOTHING {
                self.heard = 0.0;
            }
            *frame = [frame[0] + left, frame[1] + right];
        }
    }
}

/// Keys that are down, for a player who hears only one of them.
#[derive(Clone, Copy, Debug)]
struct Keys([Option<(u64, u32, Key)>; MOST_KEYS]);

impl Keys {
    const NONE: Self = Self([None; MOST_KEYS]);

    /// Of too many keys, the oldest is forgotten.
    fn press(&mut self, order: u64, id: u32, key: Key) {
        self.release(id);
        let oldest = self
            .0
            .iter_mut()
            .min_by_key(|down| down.as_ref().map(|(order, ..)| *order));
        if let Some(place) = oldest {
            *place = Some((order, id, key));
        }
    }

    fn release(&mut self, id: u32) {
        for down in &mut self.0 {
            if down.is_some_and(|(_, other, _)| other == id) {
                *down = None;
            }
        }
    }

    fn newest(&self) -> Option<(u32, Key)> {
        let newest = self.0.iter().flatten().max_by_key(|(order, ..)| *order);
        newest.map(|(_, id, key)| (*id, *key))
    }
}

/// The notes of one instrument, played by hand and added up.
///
/// A key has a number of your choice, such as that of a MIDI note, and holds one note. All memory is set aside at the start:
/// nothing but [`Self::many`], [`Self::one`] and a clone allocates, and no value or order of calls makes it panic. So all else
/// can run on an audio thread.
///
/// The sum gets no louder than a single note can. That is 2.2, and full level is 1: three keys of a bass-303 get to about
/// 2.2, and six of a supersaw to 1.9. So turn it down or limit it to 1 before it goes to the speakers, or it is clipped
/// there. Up to 1.85 it is the plain sum.
///
/// ```
/// use score_voices::{Instrument, Key, LiveNotes};
///
/// let mut notes = LiveNotes::many(&Instrument::named("piano", &[])?, 16, 48_000.0);
/// for (id, hz) in [(60, 261.6), (64, 329.6), (67, 392.0)] {
///     notes.press(id, Key { hz: Some(hz), seed: id, ..Key::default() });
/// }
/// let mut block = [[0.0; 2]; 256];
/// notes.play(&mut block);
/// assert_eq!(notes.sounding(), 3);
///
/// notes.release_all();
/// while !notes.is_silent() {
///     notes.play(&mut block);
/// }
/// # Ok::<(), score_voices::Unknown>(())
/// ```
#[derive(Clone, Debug)]
pub struct LiveNotes {
    instrument: Instrument,
    sample_rate: f32,
    knobs: Knobs,
    /// Notes that sound at once, without those being cut off.
    most: usize,
    slots: Box<[Option<Sounding>]>,
    /// Notes so far.
    count: u64,
    is_sustained: bool,
    /// Whether only the newest key is heard, and the key of the note that plays then.
    is_one: bool,
    playing: Option<u32>,
    keys: Keys,
    /// Samples before the key before a tap comes back.
    back_in: Option<usize>,
    /// The end of a note that had to give its place away before it had faded, and what is left of it.
    tail: Frame,
    left: f32,
    reins: Reins,
    /// What is left after a sample of how loud a note was.
    fades: f32,
}

impl LiveNotes {
    /// Room for `most` notes at once, from 1 to 64. One more ends another in 3 ms: the old note of the same key, else one that
    /// was let go, else one that is held by its key or the pedal. The least heard of them goes first. A note in its first half
    /// second goes last, because it may still be rising, and of those the oldest first. A drum, or a sound file without
    /// `loop`, counts as held to its end.
    ///
    /// The cost is at most that of `most` notes, and of 8 more while they are being cut off. The sample rate is that of
    /// [`LiveNote::start`].
    #[must_use]
    pub fn many(instrument: &Instrument, most: usize, sample_rate: f32) -> Self {
        let most = most.clamp(1, MOST_NOTES);
        let sample_rate = within(sample_rate, 1_000.0, 192_000.0, 1_000.0);
        Self {
            instrument: *instrument,
            sample_rate,
            knobs: Knobs::default(),
            most,
            slots: vec![None; most + SPARE].into(),
            count: 0,
            is_sustained: false,
            is_one: false,
            playing: None,
            keys: Keys::NONE,
            back_in: None,
            tail: [0.0; 2],
            left: 0.0,
            reins: Reins::LOOSE,
            fades: (-1.0 / (FORGOTTEN * sample_rate)).exp(),
        }
    }

    /// One note at a time: the newest key that is down. When it is let go, the one before it starts again if it is still down,
    /// but a tap is heard for 20 ms first. Drums and sound files without `loop` are only hit by pressing a key.
    ///
    /// ```
    /// use score_voices::{Instrument, Key, LiveNotes};
    ///
    /// let mut notes = LiveNotes::one(&Instrument::named("bass-303", &[])?, 48_000.0);
    /// notes.press(1, Key { hz: Some(55.0), ..Key::default() });
    /// notes.press(2, Key { hz: Some(82.5), ..Key::default() });
    /// notes.release(2); // Plays 55 Hz again.
    /// # Ok::<(), score_voices::Unknown>(())
    /// ```
    #[must_use]
    pub fn one(instrument: &Instrument, sample_rate: f32) -> Self {
        Self {
            is_one: true,
            ..Self::many(instrument, 1, sample_rate)
        }
    }

    /// Press a key. If it is already down, or held by the pedal, its note is let go and starts again.
    pub fn press(&mut self, id: u32, key: Key) {
        for sounding in self.slots.iter_mut().flatten().filter(|note| note.id == id) {
            sounding.is_down = false;
            sounding.note.release();
        }
        self.start(id, key);
        self.keys.press(self.count, id, key);
    }

    /// Let a key go. Its note goes on while the pedal is down. A key that is not down does nothing.
    pub fn release(&mut self, id: u32) {
        self.keys.release(id);
        for sounding in self.slots.iter_mut().flatten().filter(|note| note.id == id) {
            sounding.is_down = false;
        }
        self.settle();
    }

    /// Press the sustain pedal, or let it go. While it is down, notes go on after their keys are let go.
    pub fn sustain(&mut self, is_down: bool) {
        self.is_sustained = is_down;
        self.settle();
    }

    /// Turn the knobs of every note, and of those to come.
    pub fn turn(&mut self, knobs: Knobs) {
        self.knobs = knobs;
        for sounding in self.slots.iter_mut().flatten() {
            sounding.note.turn(knobs);
        }
    }

    /// Turn the knobs of the last note of one key, until the next [`Self::turn`]. They belong to that note: when the key is
    /// struck again, or [`Self::one`] goes back to it, its new note has the knobs of all.
    pub fn turn_one(&mut self, id: u32, knobs: Knobs) {
        let notes = self.slots.iter_mut().flatten().filter(|note| note.id == id);
        if let Some(sounding) = notes.max_by_key(|sounding| sounding.order) {
            sounding.note.turn(knobs);
        }
    }

    /// Let every key and the pedal go. Drums, and sound files without `loop`, play on to their end.
    pub fn release_all(&mut self) {
        self.keys = Keys::NONE;
        self.back_in = None;
        self.is_sustained = false;
        for sounding in self.slots.iter_mut().flatten() {
            sounding.is_down = false;
            sounding.note.release();
        }
    }

    /// End every note in 3 ms, whatever it plays, and let every key and the pedal go.
    pub fn cut_all(&mut self) {
        self.release_all();
        self.slots.iter_mut().for_each(cut_off);
    }

    /// How many notes are to be heard, without those that are being cut off. [`Self::is_silent`] knows when all has ended.
    #[must_use]
    pub fn sounding(&self) -> usize {
        let notes = self.slots.iter().flatten();
        notes.filter(|sounding| !sounding.note.is_cut).count()
    }

    /// True when nothing more is to be heard, not even the end of a note that was cut off. Go on playing until then, or it
    /// clicks.
    #[must_use]
    pub fn is_silent(&self) -> bool {
        self.slots.iter().all(Option::is_none) && self.left <= 0.0 && self.back_in.is_none()
    }

    /// The next frame. With room for many notes, [`Self::play`] takes about half the time.
    pub fn step(&mut self) -> Frame {
        let mut frames = [[0.0; 2]];
        self.play(&mut frames);
        let [frame] = frames;
        frame
    }

    /// Fill `frames` with what comes next. The sound is the same however many are asked for at a time.
    pub fn play(&mut self, frames: &mut [Frame]) {
        let mut rest = frames;
        while let Some(left) = self.back_in.filter(|left| *left < rest.len()) {
            let (now, later) = std::mem::take(&mut rest).split_at_mut(left);
            self.add_up(now);
            self.go_back();
            rest = later;
        }
        self.back_in = self.back_in.map(|left| left - rest.len());
        self.add_up(rest);
    }

    /// Fill `frames`, in which no note starts.
    fn add_up(&mut self, frames: &mut [Frame]) {
        frames.fill([0.0; 2]);
        for slot in &mut self.slots {
            if let Some(sounding) = slot {
                sounding.add_to(frames, self.fades);
                if sounding.note.is_over() {
                    *slot = None;
                }
            }
        }
        for frame in frames {
            if self.left > 0.0 {
                let [left, right] = self.tail.map(|side| side * self.left);
                *frame = [frame[0] + left, frame[1] + right];
                self.left -= 1.0 / (CUT * self.sample_rate);
            }
            let peak = frame[0].abs().max(frame[1].abs());
            let held = self.reins.held_back(peak, FULL, self.sample_rate);
            *frame = frame.map(|side| side * held);
        }
    }

    /// Let go of what neither a key nor the pedal holds.
    fn settle(&mut self) {
        if self.is_sustained {
            return;
        }
        if self.is_one {
            self.back_in = None;
            let newest = self.keys.newest().map(|(id, _)| id);
            if self.playing == newest {
                return;
            }
            if newest.is_some() && !self.is_hit() {
                let playing = self.slots.iter().flatten().find(|note| !note.note.is_cut);
                match playing.map_or(0, Sounding::owed) {
                    0 => self.go_back(),
                    owed => self.back_in = usize::try_from(owed).ok(),
                }
                return;
            }
        }
        for sounding in self.slots.iter_mut().flatten().filter(|note| !note.is_down) {
            sounding.note.release();
        }
    }

    /// Start the newest key that is down again.
    fn go_back(&mut self) {
        self.back_in = None;
        if let Some((id, key)) = self.keys.newest() {
            self.start(id, key);
        }
    }

    /// Whether it plays to its end whatever its key does. Lifting a finger does not hit such a drum again.
    fn is_hit(&self) -> bool {
        let kind = &self.instrument.kind;
        kind.own_pitch().is_some() && !kind.never_stops()
    }

    fn start(&mut self, id: u32, key: Key) {
        if self.sounding() >= self.most {
            self.make_room(id);
        }
        self.back_in = None;
        self.count += 1;
        self.playing = Some(id);
        let sounding = Sounding {
            id,
            note: LiveNote::start(&self.instrument, key, self.knobs, self.sample_rate),
            order: self.count,
            is_down: true,
            heard: 0.0,
            last: [0.0; 2],
        };
        let weight = |slot: &Option<Sounding>| match slot {
            None => -1.0,
            Some(old) if old.note.is_cut => old.heard * old.note.left,
            Some(_) => f32::INFINITY,
        };
        let lightest = self
            .slots
            .iter_mut()
            .min_by(|a, b| weight(a).total_cmp(&weight(b)));
        if let Some(old) = lightest.and_then(|slot| slot.replace(sounding)) {
            let [left, right] = self.tail.map(|side| side * self.left.max(0.0));
            self.tail = [left + old.last[0], right + old.last[1]];
            self.left = 1.0;
        }
    }

    /// Cut off the note that is missed least when a key is struck.
    fn make_room(&mut self, id: u32) {
        let is_hit = self.is_hit();
        let notes = self.slots.iter_mut().filter_map(|slot| {
            let sounding = slot.as_ref().filter(|sounding| !sounding.note.is_cut)?;
            Some((sounding.turn(id, is_hit), slot))
        });
        let first = notes.min_by(|((group, heard, order), _), ((other, louder, later), _)| {
            let same_group = heard.total_cmp(louder).then(order.cmp(later));
            group.cmp(other).then(same_group)
        });
        if let Some((_, slot)) = first {
            cut_off(slot);
        }
    }
}

/// End a note in 3 ms, or at once when nothing of it was heard yet.
fn cut_off(slot: &mut Option<Sounding>) {
    match slot {
        Some(sounding) if sounding.note.sounded > 0 => sounding.note.cut(),
        _ => *slot = None,
    }
}

#[cfg(test)]
mod tests;
