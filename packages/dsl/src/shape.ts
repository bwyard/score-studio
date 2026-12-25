import { ScoreError } from '@score/core'
import { findInstrument, STEPS_PER_BAR } from '@score/instruments'
import { resolvePattern, rev, shift } from '@score/pattern'
import type { PatternInput } from '@score/pattern'
import type { PartDescriptor } from './chain.types.js'
import { isPhrase, mirroredPhrase, namesIn, readPhrase, reversedPhrase, shiftedPhrase } from './notation.js'
import type { Phrase } from './notation.js'
import { validatePattern } from './validators.js'

const LAST_STEP = STEPS_PER_BAR - 1

/** The pattern a part plays when the song gives none. */
export const ownPattern = (instrumentType: string): PatternInput => {
  const instrument = findInstrument(instrumentType)
  return instrument === undefined || instrument.kind === 'drone' ? [1, 0, 0, 0] : [...instrument.pattern]
}

/** A change to the order of steps, such as `rev`. */
export type Reshape = <V>(pattern: PatternInput<V>) => PatternInput<V>

const listOf = <V>(reshape: Reshape, values: ReadonlyArray<V>): V[] => resolvePattern(reshape([...values]), values.length)

/** Whether the notes are the pattern: a melody written with `.notes()` alone plays one on each step. */
export const isMelody = ({ _pattern: pattern, _notes: notes = [] }: PartDescriptor): boolean =>
  pattern === undefined && notes.length > 1

/** One change to the order of steps, for text and for lists. */
type Reorder = { readonly phrase: (phrase: Phrase) => Phrase; readonly list: Reshape }

/** Change the order of a part's steps. A melody without a pattern has one note for each step, so its notes change order. */
const reordered = (desc: PartDescriptor, { phrase, list: reshape }: Reorder): Partial<PartDescriptor> => {
  const { _pattern: pattern, _notes: notes = [] } = desc
  if (isPhrase(pattern)) return { _pattern: phrase(pattern) }
  if (isMelody(desc)) return { _notes: listOf(reshape, notes) }
  const base = pattern ?? ownPattern(desc.instrumentType)
  return { _pattern: Array.isArray(base) ? listOf(reshape, base) : reshape(base) }
}

/** Backwards. When every hit has its own note, the notes turn round with the hits. */
export const reversed = (desc: PartDescriptor): Partial<PartDescriptor> => {
  const { _pattern: pattern, _notes: notes = [] } = desc
  const paired = Array.isArray(pattern) && pattern.filter(value => value > 0).length === notes.length
  return { ...reordered(desc, { phrase: reversedPhrase, list: rev }), ...(paired ? { _notes: [...notes].reverse() } : {}) }
}

/** Forwards, then backwards. Twice as long, so a one-bar pattern stays on the bar. */
const mirroredList: Reshape = pattern => Array.isArray(pattern)
  ? [...pattern, ...[...pattern].reverse()]
  // A function plays one bar forwards, then the same bar backwards.
  : (step, bar, seed) => bar % 2 === 0 ? pattern(step, bar, seed) : pattern(LAST_STEP - step, bar - 1, seed)

/** Forwards, then backwards. */
export const mirrored = (desc: PartDescriptor): Partial<PartDescriptor> =>
  reordered(desc, { phrase: mirroredPhrase, list: mirroredList })

/** Later by a number of 16ths, round the end. */
export const shifted = (desc: PartDescriptor, by: number): Partial<PartDescriptor> =>
  reordered(desc, { phrase: phrase => shiftedPhrase(phrase, by), list: pattern => shift(by, pattern) })

/** The notes of a melody in text, for a part that gets another rhythm. */
export const keptNotes = ({ _pattern: pattern }: Partial<PartDescriptor>): Pick<PartDescriptor, '_notes'> => {
  const names = isPhrase(pattern) ? namesIn(pattern) : []
  return names.length === 0 ? {} : { _notes: names }
}

const DRUM_FIX = 'Write hits, e.g. "x*4" for four of them, or a number without quotes, e.g. kick(4).'

/** A drum has no scale, so a number in its text is a slip: `kick('4')` would be a single hit. */
const forInstrument = (phrase: Phrase, instrumentType: string): Phrase => {
  const step = findInstrument(instrumentType)?.kind === 'drum' ? namesIn(phrase).find(name => /^-?\d+$/.test(name)) : undefined
  if (step === undefined) return phrase
  throw ScoreError(`pattern — "${step}" is a step of a scale, which a drum does not have. ${DRUM_FIX}`, { received: step, fix: DRUM_FIX, docs: '' })
}

/** What a written pattern sets: when to hit, and which notes to take in turn. */
export const patternFields = (written: unknown, instrumentType = ''): Pick<PartDescriptor, '_pattern' | '_notes'> => {
  if (typeof written === 'function') return { _pattern: written as PatternInput }
  if (typeof written === 'string') return { _pattern: forInstrument(readPhrase(written), instrumentType) }
  const values = validatePattern(written)
  const notes = values.filter(value => value !== 0)
  return {
    _pattern: values.map(value => value === 0 ? 0 : 1),
    // A pattern of plain hits keeps the pitches the part already has.
    ...(notes.length > 0 && notes.every(value => value === 1) ? {} : { _notes: notes }),
  }
}
