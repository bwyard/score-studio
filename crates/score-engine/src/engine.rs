use crate::bar::{Bar, Event, Mix, Track, MAX_TRACKS};
use crate::effects::Chain;
use crate::voices::{Instrument, Voice};

/// Twice the most tracks in a bar, so tracks an edit removed can ring out beside the new ones.
const SLOTS: usize = 2 * MAX_TRACKS;
const _: () = assert!(SLOTS <= u128::BITS as usize);
/// Voices per track. Half may sound freely, the rest are for ones being cut off.
const VOICES: usize = 8;
const MOST_SOUNDING: usize = VOICES / 2;
/// Seconds to cut a voice off without a click.
const CUT_SECONDS: f32 = 0.003;
/// Seconds for a track's level to move from silent to full.
const LEVEL_SECONDS: f32 = 0.005;
const MASTER_LEVEL: f32 = 0.72;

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
    fn step(self, sample_rate: f32) -> (f32, Option<Self>) {
        let (sample, voice) = self.voice.step(sample_rate);
        let level = if self.cut {
            self.level - 1.0 / (CUT_SECONDS * sample_rate)
        } else {
            self.level
        };
        let next = voice.filter(|_| level > 0.0).map(|voice| Self {
            voice,
            level,
            ..self
        });
        (sample * self.level, next)
    }

    fn cut(self) -> Self {
        Self { cut: true, ..self }
    }
}

/// What one track is playing. Outlives the bar it came from.
#[derive(Clone, Copy, Debug)]
struct Slot {
    id: u64,
    in_bar: bool,
    mix: Mix,
    choke_group: Option<u64>,
    gain: [f32; 2],
    notes: u32,
    voices: [Option<Sounding>; VOICES],
}

impl Slot {
    const EMPTY: Self = Self {
        id: 0,
        in_bar: false,
        mix: Mix {
            level: [0.0; 2],
            fade: [1.0; 2],
        },
        choke_group: None,
        gain: [0.0; 2],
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
            in_bar: false,
            mix: Mix {
                fade: [end; 2],
                ..self.mix
            },
            ..self
        }
    }

    fn enter_bar(self, track: &Track) -> Self {
        let kept = if self.id == track.id {
            self
        } else {
            Self::EMPTY
        };
        Self {
            id: track.id,
            in_bar: true,
            mix: track.mix,
            choke_group: track.choke_group,
            ..kept
        }
    }

    fn target(&self, progress: f32) -> [f32; 2] {
        let [from, to] = self.mix.fade;
        let fade = from + (to - from) * progress;
        self.mix.level.map(|level| level * fade)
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
        let glided = self.voices.map(|voice| {
            let held = voice.filter(|voice| !voice.cut)?;
            let voice = held.voice.slide_to(event.note, instrument, sample_rate)?;
            Some(Sounding { voice, ..held })
        });
        let position = glided.iter().position(Option::is_some)?;
        let voices = std::array::from_fn(|i| {
            if i == position {
                glided[i]
            } else {
                self.voices[i]
            }
        });
        Some(Self { voices, ..self })
    }

    /// `idle` when nothing of the track can be heard, echoes included.
    fn start(self, event: &Event, instrument: &Instrument, progress: f32, idle: bool) -> Self {
        let order = self.notes.wrapping_add(1);
        let keep = if instrument.one_note_at_a_time() {
            1
        } else {
            MOST_SOUNDING as u32
        };
        // A silent track takes its level at once, so the front of the note is not softened.
        let gain = if idle {
            self.target(progress)
        } else {
            self.gain
        };
        let slot = self.cut_from(order.saturating_sub(keep));
        let place = slot
            .voices
            .iter()
            .enumerate()
            .min_by_key(|(_, voice)| voice.map_or(0, |voice| voice.order))
            .map_or(0, |(place, _)| place);
        let new = Sounding {
            voice: instrument.start(event.note),
            order,
            level: 1.0,
            cut: false,
        };
        let voices = std::array::from_fn(|i| {
            if i == place {
                Some(new)
            } else {
                slot.voices[i]
            }
        });
        Self {
            gain,
            notes: order,
            voices,
            ..slot
        }
    }

    /// Updated in place because copying every track for every sample costs more than the sound does.
    /// Only [`Engine::step`] calls this, on an engine it owns.
    fn advance(&mut self, chain: &mut Chain, progress: f32, sample_rate: f32) -> [f32; 2] {
        let most = 1.0 / (LEVEL_SECONDS * sample_rate);
        let target = self.target(progress);
        for (gain, target) in self.gain.iter_mut().zip(target) {
            *gain += (target - *gain).clamp(-most, most);
        }
        let mut sample = 0.0;
        for place in &mut self.voices {
            if let Some(voice) = place.take() {
                let (heard, next) = voice.step(sample_rate);
                sample += heard;
                *place = next;
            }
        }
        if self.gain == [0.0; 2] && self.mix.level == [0.0; 2] {
            self.voices = [None; VOICES];
        }
        let (sample, next) = std::mem::take(chain).step(sample, sample_rate);
        *chain = next;
        self.gain.map(|gain| gain * sample)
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
}

impl Engine {
    /// An engine at the first sample of `bar`. Allocates everything the engine will ever need.
    pub fn new(bar: Box<Bar>, sample_rate: u32) -> Self {
        Self {
            sample_rate: sample_rate as f32,
            number: bar.number,
            bar,
            sample: 0,
            bar_start: 0.0,
            next_event: 0,
            slots: vec![Slot::EMPTY; SLOTS].into(),
            chains: vec![Chain::default(); SLOTS].into(),
            sounding: 0,
            places: vec![None; MAX_TRACKS].into(),
        }
        .enter_bar()
    }

    /// True when the bar has been played and the next one is due.
    pub fn at_bar_line(&self) -> bool {
        self.sample as f64 >= self.bar_start + self.bar.length
    }

    /// Number of the bar that is playing, counted from the start of the song.
    pub fn bar_number(&self) -> u64 {
        self.number
    }

    pub(crate) fn revision(&self) -> u64 {
        self.bar.revision
    }

    /// Samples played so far.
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
        let (bar, finished) = match next {
            Some(next) => (next, Some(self.bar)),
            None => (self.bar, None),
        };
        let engine = Self {
            bar,
            number: self.number + 1,
            bar_start,
            next_event: 0,
            ..self
        };
        (engine.enter_bar(), finished)
    }

    /// Give each track of the bar a slot: the one it already has, else a silent one.
    fn enter_bar(mut self) -> Self {
        for slot in &mut self.slots {
            *slot = slot.leave_bar();
        }
        for (place, track) in self.places.iter_mut().zip(&mut self.bar.tracks) {
            *place = self.slots.iter().position(|slot| slot.id == track.id);
            if let Some(place) = *place {
                self.slots[place] = self.slots[place].enter_bar(track);
                enter_chain(&mut self.chains[place], track, true);
            }
        }
        for (place, track) in self.places.iter_mut().zip(&mut self.bar.tracks) {
            if place.is_some() {
                continue;
            }
            // There are more slots than tracks, so one is always free. It may still be ringing out.
            *place = (0..SLOTS)
                .filter(|&place| !self.slots[place].in_bar)
                .min_by_key(|&place| {
                    !self.slots[place].is_silent() || self.chains[place].is_ringing()
                });
            if let Some(place) = *place {
                self.slots[place] = self.slots[place].enter_bar(track);
                enter_chain(&mut self.chains[place], track, false);
            }
        }
        self
    }

    fn play(mut self, event: &Event, progress: f32) -> Self {
        let Some(place) = self.places[event.track] else {
            return self;
        };
        let slot = self.slots[place];
        if slot.choke_group.is_some() {
            self.slots
                .iter_mut()
                .filter(|other| other.id != slot.id && other.choke_group == slot.choke_group)
                .for_each(|other| *other = other.cut());
        }
        let idle = slot.is_silent() && !self.chains[place].is_ringing();
        let instrument = &self.bar.tracks[event.track].instrument;
        self.slots[place] = slot
            .slide(event, instrument, self.sample_rate)
            .unwrap_or_else(|| slot.start(event, instrument, progress, idle));
        self.sounding |= 1 << place;
        self
    }

    /// The next stereo frame, and the engine after it. Never allocates.
    ///
    /// At a bar line with no [`Engine::next_bar`], the bar repeats.
    #[must_use]
    pub fn step(self) -> ([f32; 2], Self) {
        let engine = if self.at_bar_line() {
            self.next_bar(None).0
        } else {
            self
        };
        let position = engine.sample as f64 - engine.bar_start;
        let progress = (position / engine.bar.length) as f32;
        let mut engine = engine.start_notes(position, progress);

        let mut mixed = [0.0; 2];
        let mut waiting = engine.sounding;
        while waiting != 0 {
            let place = waiting.trailing_zeros() as usize;
            waiting &= waiting - 1;
            let slot = &mut engine.slots[place];
            let chain = &mut engine.chains[place];
            let [left, right] = slot.advance(chain, progress, engine.sample_rate);
            mixed = [mixed[0] + left, mixed[1] + right];
            if slot.is_silent() && !chain.is_ringing() {
                engine.sounding &= !(1 << place);
            }
        }
        engine.sample += 1;
        (mixed.map(|sample| limit(sample * MASTER_LEVEL)), engine)
    }

    fn start_notes(self, position: f64, progress: f32) -> Self {
        let mut engine = self;
        while let Some(event) = engine.bar.events.get(engine.next_event).copied() {
            if event.at > position {
                break;
            }
            engine.next_event += 1;
            engine = engine.play(&event, progress);
        }
        engine
    }
}

fn enter_chain(chain: &mut Chain, track: &mut Track, same_track: bool) {
    let wanted = std::mem::take(&mut track.effects);
    (*chain, track.effects) = std::mem::take(chain).enter_bar(wanted, same_track);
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
