import type { NotePlan } from '@score/bar-plan'
import { isPhrase } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import type { EnvelopeTimes, InstrumentEntry } from '@score/instruments'
import { pitchesOf, spelled } from './pitch.js'
import type { Voice } from './pitch.js'
import { roll, withChance } from './random.js'
import { BEATS_PER_BAR, chanceKey, hitsInBar, isHit, nudge } from './steps.js'
import type { Hit, Moment, Piece, Source, StepValue } from './steps.js'
import type { SourceTrack } from './tracks.js'
import { bentAt, touchAt } from './values.js'

const RELEASE_MARGIN = 0.02
const DRONE_PITCH = 'A4'

type Notes = ReadonlyArray<StepValue>

const wrap = (index: number, length: number): number => ((index % length) + length) % length

/** The notes to take in turn: those written in the text, or those of `.notes()`. */
const writtenNotes = ({ _pattern: pattern, _notes: notes = [] }: PartDescriptor): Notes => {
  const inText = isPhrase(pattern) ? pattern.events.map(({ value }) => value) : []
  return inText.some(value => typeof value === 'string') ? inText : notes
}

const notesOf = (part: PartDescriptor, moment: Moment): Notes => {
  const { _mapNotesFn: mapNotes } = part
  const notes = writtenNotes(part)
  const { bar, bpm, seed } = moment
  return mapNotes === undefined || notes.length === 0
    ? notes
    : withChance(`${chanceKey(moment)}/notes`, () => mapNotes([...notes], { bar, bpm, steps: notes.length, seed }))
}

const secondsFor = (part: PartDescriptor, envelope: EnvelopeTimes): number => {
  const { attack, decay, release } = { ...envelope, ...part._adsr }
  return part._dur ?? attack + decay + release + RELEASE_MARGIN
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

/** A piece of the bar, with the part that plays there and the one that the track has. */
type Playing = { readonly piece: Piece; readonly main: PartDescriptor; readonly moment: Moment }

/** Rounding would put a note on the line between two pieces in the wrong one, or in both. */
const NEARLY = 1e-6

const isIn = ({ piece: { from, to }, moment }: Playing, place: number): boolean => {
  const tick = place - moment.bar * 4 * BEATS_PER_BAR
  return tick > from - NEARLY && tick < to - NEARLY
}

const plan = (playing: Playing, hit: Hit, note: Omit<NotePlan, 'beat'>): ReadonlyArray<NotePlan> => {
  if (!isIn(playing, hit.place)) return []
  const { piece, main } = playing
  const { part } = piece
  return hit.beats.map(beat => ({
    beat,
    ...note,
    ...touchAt(piece, main, hit.place),
    ...(stepFlag(part, 'accentSteps', hit.step) ? { accent: true } : {}),
    ...(stepFlag(part, 'slideSteps', hit.step) ? { slide: true } : {}),
  }))
}

type Pitched = { readonly playing: Playing; readonly part: PartDescriptor; readonly instrument: InstrumentEntry; readonly pattern: Source; readonly length: Pick<NotePlan, 'seconds'> }

const voiceOf = ({ part, instrument }: Pick<Pitched, 'part' | 'instrument'>, { key }: Moment): Voice => ({ part, instrument, key })

/** One for each note of a chord, and one without a pitch when the instrument has its own. */
const withPitches = (voice: Voice, place: number, note: StepValue | undefined): ReadonlyArray<Pick<NotePlan, 'frequency'>> =>
  note === undefined ? [{}] : pitchesOf(note, { ...voice, part: bentAt(voice.part, place) }).map(frequency => ({ frequency }))

// ── One function per kind of instrument ───────────────────────────────────────

const drumNotes = (playing: Playing, pattern: Source): ReadonlyArray<NotePlan> =>
  hitsInBar(playing.piece.part, pattern, playing.moment).flatMap(hit => plan(playing, hit, {}))

/** A note name in the pattern wins, then `.notes()`, then a pitch in Hz. A plain 1 only marks a hit. */
const noteForHit = (part: PartDescriptor, { value, order }: Hit, notes: Notes): StepValue | undefined => {
  if (typeof value === 'string' && part._mapNotesFn === undefined) return value
  const note = notes[order % notes.length]
  // A plain hit between note names has no pitch of its own.
  if (note !== undefined) return note === 1 ? undefined : note
  return value === 1 ? undefined : value
}

/** A note in text lasts as long as the room it has, unless `.dur()` says otherwise. */
const lengthOf = (part: PartDescriptor, { length, beats }: Hit, usual: Pick<NotePlan, 'seconds'>, { bpm }: Moment): Pick<NotePlan, 'seconds'> =>
  length === undefined || part._dur !== undefined || usual.seconds === undefined
    ? usual
    : { seconds: length / beats.length * 60 / bpm }

const pitchedNotes = (pitched: Pitched): ReadonlyArray<NotePlan> => {
  const { playing, part, pattern, length } = pitched
  const { moment } = playing
  const notes = notesOf(part, moment)
  // With notes and no pattern, the notes are the pattern: one per step.
  const source = part._pattern === undefined && notes.length > 0 ? [...notes] : pattern
  return hitsInBar(part, source, moment).flatMap(hit => {
    const note = noteForHit(part, hit, notes)
    if (note !== undefined && !isHit(note)) return []
    return withPitches(voiceOf(pitched, moment), hit.place, note)
      .flatMap(pitch => plan(playing, hit, { ...pitch, ...lengthOf(part, hit, length, moment) }))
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

/** How many hits a part has had before this bar. */
const hitsBefore = ({ at, moment }: SourceTrack, own: ReadonlyArray<number>): number =>
  Array.from({ length: moment.bar }, (_, bar) => {
    const then = { ...moment, bar }
    const part = at(bar)
    return hitsInBar(part, patternOf(part, own), then).length
  }).reduce((sum, count) => sum + count, 0)

const arpeggioNotes = (pitched: Pitched, before: number): ReadonlyArray<NotePlan> => {
  const { playing, part, pattern, length } = pitched
  const { moment } = playing
  const voice = voiceOf(pitched, moment)
  // A chord is as many notes as it has.
  const notes = notesOf(part, moment).flatMap(note => isHit(note) ? spelled(note, voice) : [note])
  const { mode = 'up', rate = 1 } = part.props as { readonly mode?: string; readonly rate?: number }
  const pick = ARPEGGIOS[mode] ?? wrap
  return hitsInBar(part, pattern, moment).flatMap((hit, i) => {
    const note = notes[pick(Math.floor((before + i) / rate), notes.length, moment.seed)]
    if (!isHit(note)) return []
    return withPitches(voice, hit.place, note)
      .flatMap(pitch => plan(playing, hit, { ...pitch, ...lengthOf(part, hit, length, moment) }))
  })
}

const droneNotes = (playing: Playing, instrument: InstrumentEntry): ReadonlyArray<NotePlan> => {
  const { piece, main, moment } = playing
  const { part } = piece
  // A melody in text glides from note to note.
  if (isPhrase(part._pattern)) {
    return pitchedNotes({ playing, part, instrument, pattern: part._pattern, length: { seconds: part._dur ?? 0 } }).map(note => ({ ...note, slide: true }))
  }
  const note = notesOf(part, moment)[0] ?? (part.props['note'] as StepValue | undefined) ?? DRONE_PITCH
  const place = moment.bar * 4 * BEATS_PER_BAR
  if (!isIn(playing, place)) return []
  return withPitches(voiceOf({ part, instrument }, moment), place, note).map(pitch => ({ beat: nudge(part, moment), ...pitch, seconds: BEATS_PER_BAR * 60 / moment.bpm, slide: true, ...touchAt(piece, main, place) }))
}

const patternOf = (part: PartDescriptor, own: ReadonlyArray<number>): Source =>
  part._pattern as Source | undefined ?? [...own]

/** How long a note of an instrument lasts when nothing else says so. */
const usualLength = (part: PartDescriptor, instrument: InstrumentEntry): Pick<NotePlan, 'seconds'> =>
  'envelope' in instrument ? { seconds: secondsFor(part, instrument.envelope) } : heldFor(part)

const notesInPiece = (track: SourceTrack, piece: Piece): ReadonlyArray<NotePlan> => {
  const { instrument, moment, part: main } = track
  const playing = { piece, main, moment }
  if (instrument.kind === 'drone') return droneNotes(playing, instrument)
  const { part } = piece
  const pattern = patternOf(part, instrument.pattern)
  if (instrument.kind === 'drum') return drumNotes(playing, pattern)
  const pitched = { playing, part, instrument, pattern, length: usualLength(part, instrument) }
  // Counted from the start of the song on purpose: the position is then a function of the bar alone.
  return instrument.kind === 'arpeggio' || track.inTurn === true ? arpeggioNotes(pitched, hitsBefore(track, instrument.pattern)) : pitchedNotes(pitched)
}

/** Every note a track plays in its bar. */
export const notesInBar = (track: SourceTrack): ReadonlyArray<NotePlan> =>
  track.isSilent === true ? [] : track.pieces(track.moment.bar).filter(({ silent }) => !silent).flatMap(piece => notesInPiece(track, piece))
