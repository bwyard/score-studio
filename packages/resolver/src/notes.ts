import type { NotePlan } from '@score/bar-plan'
import { isPhrase } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import { findInstrument } from '@score/instruments'
import type { EnvelopeTimes, InstrumentEntry } from '@score/instruments'
import { DRONE_PITCH, inTurnFrom, pitchesOf } from './pitch.js'
import type { Voice } from './pitch.js'
import { ownParamsOf } from './params.js'
import { roll } from './random.js'
import { BEATS_PER_BAR, chancesOf, hitsInBar, hitsUntil, isHit, nudge } from './steps.js'
import type { Hit, Lead, Moment, Notes, Origin, Piece, Source, StepValue } from './steps.js'
import { NEARLY, settle, STEPS_PER_BAR } from './time.js'
import type { SourceTrack } from './tracks.js'
import { partAt, pitchAt, touchAt } from './values.js'
import { isEmptied, notesOf } from './written.js'

const RELEASE_MARGIN = 0.02
const SEMITONES = 12

const wrap = (index: number, length: number): number => ((index % length) + length) % length

const secondsFor = (part: PartDescriptor, envelope: EnvelopeTimes): number => {
  const { attack, decay, release } = { ...envelope, ...part._adsr }
  return part._dur ?? Math.max(attack, 0) + Math.max(decay, 0) + Math.max(release, 0) + RELEASE_MARGIN
}

/** A string that nobody touches. Once the song says how it stops, it is held about as long as other instruments. */
const STRING: EnvelopeTimes = { attack: 0, decay: 0.4, release: 0.08 }

/** A plucked string rings out, unless the song says when or how it is let go. */
const heldFor = (part: PartDescriptor): Pick<NotePlan, 'seconds'> =>
  part._dur === undefined && part._adsr?.release === undefined ? {} : { seconds: secondsFor(part, STRING) }

const stepFlag = (part: PartDescriptor, prop: 'accentSteps' | 'slideSteps', step: number): boolean => {
  const steps = part.props[prop]
  return Array.isArray(steps) && steps.includes(step)
}

/** What a note at some place has different from its track. */
type Own = (place: number) => Pick<NotePlan, 'params'>

/** Whether something sounds at a place, in 16ths from the start of the song. */
type Sounds = (place: number) => boolean

/** A piece of the bar, with the part that plays there and its track. */
type Playing = { readonly piece: Piece; readonly track: SourceTrack; readonly moment: Moment; readonly own: Own; readonly isLed: Sounds }

const isIn = ({ piece: { from, to }, moment, isLed }: Playing, place: number): boolean => {
  if (!isLed(place)) return false
  const tick = place - moment.bar * STEPS_PER_BAR
  return tick > from - NEARLY && tick < to - NEARLY
}

/** Where notes were written. Beside them, because the plan is for the engine, which has no use for it. */
const written = new WeakMap<NotePlan, Origin>()

/**
 * Find what a person wrote to get a note, to show it while it sounds.
 *
 * @param note - A note of a plan that `resolveBar` gave, not a copy of it.
 * @returns A place in a text or a step of a list, or `undefined` when the note comes from somewhere else, such as a function.
 */
export const originOf = (note: NotePlan): Origin | undefined => written.get(note)

const from = (origin: Origin | undefined, note: NotePlan): NotePlan => {
  if (origin !== undefined) written.set(note, origin)
  return note
}

const plan = (playing: Playing, hit: Hit, note: Omit<NotePlan, 'beat'>): ReadonlyArray<NotePlan> => {
  if (!isIn(playing, hit.place)) return []
  const { piece, track, own } = playing
  const { part } = piece
  return hit.beats.map(beat => from(hit.origin, {
    beat,
    ...note,
    ...touchAt(piece, track.part, hit.place),
    ...own(hit.place),
    ...(stepFlag(part, 'accentSteps', hit.step) ? { accent: true } : {}),
    ...(stepFlag(part, 'slideSteps', hit.step) ? { slide: true } : {}),
  }))
}

type Length = (part: PartDescriptor) => Pick<NotePlan, 'seconds'>

type Pitched = { readonly playing: Playing; readonly part: PartDescriptor; readonly instrument: InstrumentEntry; readonly pattern: Source; readonly lengthOf: Length }

const voiceOf = ({ part, instrument }: Pick<Pitched, 'part' | 'instrument'>, { key }: Moment): Voice => ({ part, instrument, key })

/** One for each note of a chord, and one without a pitch when the instrument has its own. */
const withPitches = ({ bend }: Piece, voice: Voice, place: number, note: StepValue | undefined): ReadonlyArray<Pick<NotePlan, 'frequency'>> =>
  note === undefined ? [{}] : pitchesOf(note, voice, pitchAt(voice.part, place) + bend(place)).map(frequency => ({ frequency }))

// ── One function per kind of instrument ───────────────────────────────────────

/** How a drum is tuned for a hit: to a note, or by semitones from the pitch it has by itself. */
const tunedTo = ({ part }: Piece, voice: Voice, place: number, note: StepValue | undefined): Pick<NotePlan, 'frequency' | 'pitch'> => {
  const offset = pitchAt(part, place)
  const [frequency] = note === undefined || note === 1 ? [] : pitchesOf(note, voice, offset)
  if (frequency !== undefined) return { frequency }
  const pitch = settle(offset + (part._octave ?? 0) * SEMITONES)
  return pitch === 0 ? {} : { pitch }
}

const drumNotes = (playing: Playing, instrument: InstrumentEntry, pattern: Source): ReadonlyArray<NotePlan> => {
  const { piece, moment } = playing
  const { part } = piece
  const notes = notesOf(part, moment)
  if (isEmptied(part, notes)) return []
  // The others are over when they are over, but a sound file can go on for long.
  const lengthAt = (place: number): Pick<NotePlan, 'seconds'> => {
    const { _dur: seconds } = partAt(part, place)
    return part.instrumentType === 'sample' && seconds !== undefined ? { seconds } : {}
  }
  return hitsInBar(part, pattern, moment).flatMap(hit => {
    const { value, order, place } = hit
    const note = typeof value === 'string' && part._mapNotesFn === undefined ? value : notes[order % notes.length]
    if (note !== undefined && !isHit(note)) return []
    return plan(playing, hit, { ...tunedTo(piece, voiceOf({ part, instrument }, moment), place, note), ...lengthAt(place) })
  })
}

/** Whether the notes are the pattern, one per step. */
const areSteps = ({ _pattern: pattern }: PartDescriptor, notes: Notes): boolean => pattern === undefined && notes.length > 0

/**
 * A note name in the pattern wins, then `.notes()`, then a pitch in Hz. A plain 1 only marks a hit. Where the notes are
 * the steps, a hit is its own note, unless `.apply()` put a number there.
 */
const noteForHit = (part: PartDescriptor, { value, order }: Hit, notes: Notes, isStep: boolean): StepValue | undefined => {
  if (isStep && (typeof value === 'string' || part._applyFn === undefined)) return value === 1 ? undefined : value
  if (typeof value === 'string' && part._mapNotesFn === undefined) return value
  const note = notes[order % notes.length]
  // A plain hit between note names has no pitch of its own.
  if (note !== undefined) return note === 1 ? undefined : note
  return value === 1 ? undefined : value
}

/** A note in text lasts as long as the room it has, unless `.dur()` says otherwise. */
const lengthIn = ({ part, lengthOf }: Pitched, { place, length, beats }: Hit, { bpm }: Moment): Pick<NotePlan, 'seconds'> => {
  const own = partAt(part, place)
  const usual = lengthOf(own)
  return length === undefined || own._dur !== undefined || usual.seconds === undefined
    ? usual
    : { seconds: length / beats.length * 60 / bpm }
}

const sourceOf = (part: PartDescriptor, notes: Notes, usual: Source): Source =>
  areSteps(part, notes) ? [...notes] : part._pattern as Source | undefined ?? usual

const pitchedNotes = (pitched: Pitched): ReadonlyArray<NotePlan> => {
  const { playing, part, pattern } = pitched
  const { moment } = playing
  const notes = notesOf(part, moment)
  if (isEmptied(part, notes)) return []
  const isStep = areSteps(part, notes)
  return hitsInBar(part, sourceOf(part, notes, pattern), moment).flatMap(hit => {
    const note = noteForHit(part, hit, notes, isStep)
    if (note !== undefined && !isHit(note)) return []
    return withPitches(playing.piece, voiceOf(pitched, moment), hit.place, note)
      .flatMap(pitch => plan(playing, hit, { ...pitch, ...lengthIn(pitched, hit, moment) }))
  })
}

const ARPEGGIOS: Readonly<Record<string, (position: number, length: number, seed: number) => number>> = {
  up:       (position, length) => wrap(position, length),
  down:     (position, length) => length - 1 - wrap(position, length),
  pingpong: (position, length) => {
    const place = wrap(position, Math.max(1, 2 * (length - 1)))
    return place < length ? place : 2 * (length - 1) - place
  },
  random:   (position, length, seed) => Math.floor(roll(seed, position) * length),
}

type Count = { readonly bar: number; readonly hits: number }

/** Hits counted so far, for each part of a song. Only there to save time: without it every bar gives the same, but slower. */
const counted = new WeakMap<PartDescriptor, Map<string, Count>>()

const countsOf = (root: PartDescriptor): Map<string, Count> => {
  const known = counted.get(root) ?? new Map<string, Count>()
  counted.set(root, known)
  return known
}

const countOn = ({ at, moment }: SourceTrack, own: ReadonlyArray<number>, from: Count): number =>
  Array.from({ length: moment.bar - from.bar }, (_, i) => from.bar + i).reduce((sum, bar) => {
    const part = at(bar)
    return sum + hitsInBar(part, patternOf(part, own), { ...moment, bar }).length
  }, from.hits)

/** How many hits a part has had before this bar. */
const hitsBefore = (track: SourceTrack, own: ReadonlyArray<number>): number => {
  const { moment, isSteady, part, root } = track
  const steady = isSteady ? hitsUntil(part, patternOf(part, own), moment) : undefined
  if (steady !== undefined) return steady
  const { seed, bpm, bar } = moment
  const known = countsOf(root)
  const key = [track.id, chancesOf(moment), seed, bpm].join('|')
  const last = known.get(key)
  const hits = countOn(track, own, last !== undefined && last.bar <= bar ? last : { bar: 0, hits: 0 })
  known.set(key, { bar, hits })
  return hits
}

/** The note an arpeggio takes at each hit since the start of the song. */
const turnsOf = (voice: Voice, written: Notes, { seed }: Moment): (count: number) => StepValue | undefined => {
  const { part } = voice
  // A chord is as many notes as it has.
  const notes = written.flatMap(note => isHit(note) ? inTurnFrom(note, voice) : [note])
  const { mode = 'up', rate = 1 } = part.props as { readonly mode?: string; readonly rate?: number }
  const pick = ARPEGGIOS[mode] ?? wrap
  return count => notes[pick(Math.floor(count / rate), notes.length, seed)]
}

const arpeggioNotes = (pitched: Pitched, before: number): ReadonlyArray<NotePlan> => {
  const { playing, part, pattern } = pitched
  const { moment } = playing
  const voice = voiceOf(pitched, moment)
  const turnAt = turnsOf(voice, notesOf(part, moment), moment)
  return hitsInBar(part, pattern, moment).flatMap((hit, i) => {
    const note = turnAt(before + i)
    if (!isHit(note)) return []
    return withPitches(playing.piece, voice, hit.place, note)
      .flatMap(pitch => plan(playing, hit, { ...pitch, ...lengthIn(pitched, hit, moment) }))
  })
}

const slid = (note: NotePlan): NotePlan => from(originOf(note), { ...note, slide: true })

/** It sounds until the next note. */
const held: Length = ({ _dur: seconds = 0 }) => ({ seconds })

const droneNotes = (playing: Playing, instrument: InstrumentEntry): ReadonlyArray<NotePlan> => {
  const { piece, track, moment } = playing
  const { part } = piece
  // A melody in text glides from note to note.
  if (isPhrase(part._pattern)) {
    return pitchedNotes({ playing, part, instrument, pattern: part._pattern, lengthOf: held }).map(slid)
  }
  const notes = notesOf(part, moment)
  if (isEmptied(part, notes)) return []
  const note = notes[0] ?? (part.props['note'] as StepValue | undefined) ?? DRONE_PITCH
  const place = moment.bar * STEPS_PER_BAR
  if (!isIn(playing, place) || !isHit(note)) return []
  return withPitches(piece, voiceOf({ part, instrument }, moment), place, note).map(pitch => ({ beat: nudge(part, moment), ...pitch, seconds: BEATS_PER_BAR * 60 / moment.bpm, slide: true, ...touchAt(piece, track.part, place), ...playing.own(place) }))
}

const patternOf = (part: PartDescriptor, own: ReadonlyArray<number>): Source =>
  part._pattern as Source | undefined ?? [...own]

const usualHits = (instrument: InstrumentEntry): ReadonlyArray<number> => instrument.kind === 'drone' ? [] : instrument.pattern

/** How long a note of an instrument lasts when nothing else says so. */
const usualLength = (instrument: InstrumentEntry): Length => part =>
  'envelope' in instrument ? { seconds: secondsFor(part, instrument.envelope) } : heldFor(part)

const ALWAYS: Sounds = () => true

/** Two ways to get to the same place can differ by a rounding. */
const near = (place: number): number => Math.round(place / NEARLY)

const isOneOf = (hits: ReadonlyArray<Hit>): Sounds => {
  const places = new Set(hits.map(({ place }) => near(place)))
  return place => places.has(near(place))
}

/**
 * Where a part sounds that a layer goes along with. The layer can be faster or have more changes, so it is that part with
 * the timing of the layer.
 */
const soundsOf = (track: SourceTrack, { part }: Piece, { part: lead, notes, takesTurns }: Lead): Sounds => {
  const { moment } = track
  const instrument = findInstrument(lead.instrumentType)
  // Without rests it sounds on every hit. Only `.apply()` can still leave some out by their names.
  if (instrument === undefined || (notes.every(isHit) && part._applyFn === undefined)) return ALWAYS
  if (takesTurns) {
    const usual = usualHits(track.instrument)
    const before = hitsBefore(track, usual)
    const turnAt = turnsOf(voiceOf({ part: lead, instrument }, moment), notes, moment)
    return isOneOf(hitsInBar(part, patternOf(part, usual), moment).filter((_, i) => isHit(turnAt(before + i))))
  }
  if (instrument.kind === 'drone' && !isPhrase(lead._pattern)) return () => notes[0] === undefined || isHit(notes[0])
  const usual = [...usualHits(instrument)]
  const isDrum = instrument.kind === 'drum'
  const isStep = !isDrum && areSteps(lead, notes)
  const source = isDrum ? patternOf(lead, usual) : sourceOf(lead, notes, usual)
  return isOneOf(hitsInBar(part, source, moment).filter(hit => {
    const note = noteForHit(lead, hit, notes, isStep)
    return note === undefined || isHit(note)
  }))
}

const ledBy = (track: SourceTrack, piece: Piece): Sounds => {
  const leads = piece.leads.map(lead => soundsOf(track, piece, lead)).filter(sounds => sounds !== ALWAYS)
  return leads.length === 0 ? ALWAYS : place => leads.every(sounds => sounds(place))
}

type Notate = (track: SourceTrack, piece: Piece, own: Own) => ReadonlyArray<NotePlan>

const inPiece: Notate = (track, piece, own) => {
  const { instrument, moment } = track
  // A held note goes on through the rests of others.
  if (instrument.kind === 'drone') return droneNotes({ piece, track, moment, own, isLed: ALWAYS }, instrument)
  const playing = { piece, track, moment, own, isLed: ledBy(track, piece) }
  const { part } = piece
  const pattern = patternOf(part, instrument.pattern)
  return instrument.kind === 'drum'
    ? drumNotes(playing, instrument, pattern)
    : pitchedNotes({ playing, part, instrument, pattern, lengthOf: usualLength(instrument) })
}

/** Counted from the start of the song on purpose: the position is then a function of the bar alone. */
const inTurn = (track: SourceTrack): Notate => {
  const usual = usualHits(track.instrument)
  const before = hitsBefore(track, usual)
  return ({ instrument, moment }, piece, own) => {
    const { part } = piece
    const isHeld = instrument.kind === 'drone'
    const notes = arpeggioNotes({ playing: { piece, track, moment, own, isLed: ledBy(track, piece) }, part, instrument, pattern: patternOf(part, usual), lengthOf: isHeld ? held : usualLength(instrument) }, before)
    return isHeld ? notes.map(slid) : notes
  }
}

/** Every note a track plays in its bar. */
export const notesInBar = (track: SourceTrack): ReadonlyArray<NotePlan> => {
  if (track.isSilent === true) return []
  const notate = track.instrument.kind === 'arpeggio' || track.inTurn === true ? inTurn(track) : inPiece
  const ownIn = ownParamsOf(track)
  // Without a single note there is nothing to go along with.
  const isPlayed = ({ silent, leads }: Piece): boolean => !silent && !leads.some(({ part, notes }) => isEmptied(part, notes))
  return track.bits.filter(isPlayed).flatMap(piece => notate(track, piece, ownIn(piece.part)))
}
