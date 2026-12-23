import { findInstrument } from '@score/instruments'
import { resolvePattern, rev } from '@score/pattern'
import type { PatternInput } from '@score/pattern'
import type { PartDescriptor } from './chain.types.js'
import { steps } from './notation.js'
import { validatePattern } from './validators.js'

const STEPS_PER_BAR = 16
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

/** Change the order of a part's steps. A melody without a pattern has one note for each step, so its notes change order. */
export const reordered = (desc: PartDescriptor, reshape: Reshape): Partial<PartDescriptor> => {
  const { _pattern: pattern, _notes: notes = [] } = desc
  if (isMelody(desc)) return { _notes: listOf(reshape, notes) }
  const base = pattern ?? ownPattern(desc.instrumentType)
  return { _pattern: Array.isArray(base) ? listOf(reshape, base) : reshape(base) }
}

/** Backwards. When every hit has its own note, the notes turn round with the hits. */
export const reversed = (desc: PartDescriptor): Partial<PartDescriptor> => {
  const { _pattern: pattern, _notes: notes = [] } = desc
  const paired = Array.isArray(pattern) && pattern.filter(value => value > 0).length === notes.length
  return { ...reordered(desc, rev), ...(paired ? { _notes: [...notes].reverse() } : {}) }
}

/** Forwards, then backwards. Twice as long, so a one-bar pattern stays on the bar. */
export const mirrored: Reshape = pattern => Array.isArray(pattern)
  ? [...pattern, ...[...pattern].reverse()]
  // A function plays one bar forwards, then the same bar backwards.
  : (step, bar, seed) => bar % 2 === 0 ? pattern(step, bar, seed) : pattern(LAST_STEP - step, bar - 1, seed)

/** What a written pattern sets: when to hit, and which notes to take in turn. */
export const patternFields = (written: unknown): Pick<PartDescriptor, '_pattern' | '_notes'> => {
  if (typeof written === 'function') return { _pattern: written as PatternInput }
  const values = typeof written === 'string' ? steps(written) : validatePattern(written)
  const notes = values.filter(value => value !== 0)
  return {
    _pattern: values.map(value => value === 0 ? 0 : 1),
    // A pattern of plain hits keeps the pitches the part already has.
    ...(notes.length > 0 && notes.every(value => value === 1) ? {} : { _notes: notes }),
  }
}
