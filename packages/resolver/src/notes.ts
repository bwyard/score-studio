import type { NotePlan } from '@score/bar-plan'
import { isPhrase } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import type { EnvelopeTimes } from '@score/instruments'
import { pitchOf } from './pitch.js'
import { roll, withChance } from './random.js'
import { BEATS_PER_BAR, chanceKey, hitsInBar, isHit, nudge, partInBar } from './steps.js'
import type { Hit, Moment, Source, StepValue } from './steps.js'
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

const plan = (part: PartDescriptor, hit: Hit, note: Omit<NotePlan, 'beat'>): ReadonlyArray<NotePlan> =>
  hit.beats.map(beat => ({
    beat,
    ...note,
    ...touchAt(part, hit.place),
    ...(stepFlag(part, 'accentSteps', hit.step) ? { accent: true } : {}),
    ...(stepFlag(part, 'slideSteps', hit.step) ? { slide: true } : {}),
  }))

const withPitch = (part: PartDescriptor, note: StepValue | undefined): Pick<NotePlan, 'frequency'> =>
  note === undefined ? {} : { frequency: pitchOf(part, note) }

// ── One function per kind of instrument ───────────────────────────────────────

const drumNotes = (part: PartDescriptor, pattern: Source, moment: Moment): ReadonlyArray<NotePlan> =>
  hitsInBar(part, pattern, moment).flatMap(hit => plan(part, hit, {}))

/** A note name in the pattern wins, then `.notes()`, then a pitch in Hz. A plain 1 only marks a hit. */
const noteForHit = (part: PartDescriptor, { value, order }: Hit, notes: Notes): StepValue | undefined => {
  if (typeof value === 'string' && part._mapNotesFn === undefined) return value
  const note = notes[order % notes.length]
  // A plain hit between note names has no pitch of its own.
  if (note !== undefined) return note === 1 ? undefined : note
  return value === 1 ? undefined : value
}

type Pitched = { readonly part: PartDescriptor; readonly pattern: Source; readonly length: Pick<NotePlan, 'seconds'> }

/** A note in text lasts as long as the room it has, unless `.dur()` says otherwise. */
const lengthOf = (part: PartDescriptor, { length, beats }: Hit, usual: Pick<NotePlan, 'seconds'>, { bpm }: Moment): Pick<NotePlan, 'seconds'> =>
  length === undefined || part._dur !== undefined || usual.seconds === undefined
    ? usual
    : { seconds: length / beats.length * 60 / bpm }

const pitchedNotes = ({ part, pattern, length }: Pitched, moment: Moment): ReadonlyArray<NotePlan> => {
  const notes = notesOf(part, moment)
  // With notes and no pattern, the notes are the pattern: one per step.
  const source = part._pattern === undefined && notes.length > 0 ? [...notes] : pattern
  return hitsInBar(part, source, moment).flatMap(hit => {
    const note = noteForHit(part, hit, notes)
    return note !== undefined && !isHit(note) ? [] : plan(part, hit, { ...withPitch(bentAt(part, hit.place), note), ...lengthOf(part, hit, length, moment) })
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
const hitsBefore = ({ written, moment }: SourceTrack, own: ReadonlyArray<number>): number =>
  Array.from({ length: moment.bar }, (_, bar) => {
    const then = { ...moment, bar }
    const part = partInBar(written, then)
    return hitsInBar(part, patternOf(part, own), then).length
  }).reduce((sum, count) => sum + count, 0)

const arpeggioNotes = ({ part, pattern, length }: Pitched, moment: Moment, before: number): ReadonlyArray<NotePlan> => {
  const notes = notesOf(part, moment)
  const { mode = 'up', rate = 1 } = part.props as { readonly mode?: string; readonly rate?: number }
  const pick = ARPEGGIOS[mode] ?? wrap
  return hitsInBar(part, pattern, moment).flatMap((hit, i) => {
    const note = notes[pick(Math.floor((before + i) / rate), notes.length, moment.seed)]
    return isHit(note) ? plan(part, hit, { ...withPitch(bentAt(part, hit.place), note), ...lengthOf(part, hit, length, moment) }) : []
  })
}

const droneNotes = (part: PartDescriptor, moment: Moment): ReadonlyArray<NotePlan> => {
  // A melody in text glides from note to note.
  if (isPhrase(part._pattern)) {
    return pitchedNotes({ part, pattern: part._pattern, length: { seconds: part._dur ?? 0 } }, moment).map(note => ({ ...note, slide: true }))
  }
  const note = notesOf(part, moment)[0] ?? (part.props['note'] as StepValue | undefined) ?? DRONE_PITCH
  const place = moment.bar * 4 * BEATS_PER_BAR
  return [{ beat: nudge(part, moment), frequency: pitchOf(bentAt(part, place), note), seconds: BEATS_PER_BAR * 60 / moment.bpm, slide: true, ...touchAt(part, place) }]
}

const patternOf = (part: PartDescriptor, own: ReadonlyArray<number>): Source =>
  part._pattern as Source | undefined ?? [...own]

/** Every note a track plays in its bar. */
export const notesInBar = (track: SourceTrack): ReadonlyArray<NotePlan> => {
  const { part, instrument, moment } = track
  if (instrument.kind === 'drone') return droneNotes(part, moment)
  const pattern = patternOf(part, instrument.pattern)
  switch (instrument.kind) {
    case 'drum':     return drumNotes(part, pattern, moment)
    case 'plucked':  return pitchedNotes({ part, pattern, length: heldFor(part) }, moment)
    case 'pitched':  return pitchedNotes({ part, pattern, length: { seconds: secondsFor(part, instrument.envelope) } }, moment)
    // Counted from the start of the song on purpose: the position is then a function of the bar alone.
    case 'arpeggio': return arpeggioNotes({ part, pattern, length: { seconds: secondsFor(part, instrument.envelope) } }, moment, hitsBefore(track, instrument.pattern))
  }
}
