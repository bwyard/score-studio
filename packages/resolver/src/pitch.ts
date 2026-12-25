import { pitchClasses, readChord, readKey, resolveFreq } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import type { InstrumentEntry } from '@score/instruments'
import type { StepValue } from './steps.js'
import { settle } from './time.js'

const A4 = 69
const OCTAVE = 12

/** Where chords are played: their notes go into the octave from F3, so one chord moves to the next by small steps. */
const CHORD_FROM = 53

const frequencyOf = (midi: number): number => 440 * 2 ** ((midi - A4) / OCTAVE)

const classOf = (semitones: number): number => ((semitones % OCTAVE) + OCTAVE) % OCTAVE

/** The closest note of a scale, in whichever octave the note is. */
const snapToScale = (frequency: number, { name, root }: { readonly name: string; readonly root: string }): number => {
  const classes = pitchClasses(name, root)
  const nearest = Math.round(A4 + OCTAVE * Math.log2(frequency / 440))
  return Array.from({ length: 25 }, (_, i) => nearest - OCTAVE + i)
    .filter(midi => classes.includes(classOf(midi)))
    .map(frequencyOf)
    .reduce((best, note) => Math.abs(note - frequency) < Math.abs(best - frequency) ? note : best)
}

const DIGITS = 14

/** What decides which pitches a part plays: the part, its instrument, and the key of the song. */
export type Voice = {
  readonly part: PartDescriptor
  readonly instrument: InstrumentEntry
  readonly key: string | undefined
}

/** The lowest C an instrument starts from, as a MIDI note. */
const lowest = ({ octave = 3 }: InstrumentEntry): number => (octave + 1) * OCTAVE

/** What a drone plays when the song says nothing. */
export const DRONE_PITCH = 'A4'

const DEFAULT_KEY = 'c major'

/** A step of the scale, counted from 0 for its root. */
const stepAt = (step: number, { part, instrument, key = DEFAULT_KEY }: Voice): number => {
  const { name, root } = part._scale ?? readKey(key)
  const classes = pitchClasses(name, root)
  const first = classes[0] ?? 0
  const above = classOf((classes[classOfStep(step, classes.length)] ?? 0) - first)
  return lowest(instrument) + first + above + OCTAVE * Math.floor(step / classes.length)
}

const classOfStep = (step: number, length: number): number => ((step % length) + length) % length

/** The notes of a chord. What lies more than an octave above the root, such as a ninth, stays on top. */
const chordAt = (name: string, instrument: InstrumentEntry): ReadonlyArray<number> | undefined => {
  const chord = readChord(name)
  if (chord === undefined) return undefined
  const { root, intervals } = chord
  if (instrument.single === true) return [lowest(instrument) + root]
  return intervals
    .map(interval => CHORD_FROM + classOf(root + interval - CHORD_FROM) + (interval > OCTAVE ? OCTAVE : 0))
    .sort((a, b) => a - b)
}

/** The notes a step of a pattern stands for: one, or those of a chord. */
export const spelled = (note: StepValue, voice: Voice): ReadonlyArray<number> => {
  if (typeof note !== 'string') return [note]
  if (/^-?\d+$/.test(note)) return [frequencyOf(stepAt(Number(note), voice))]
  return chordAt(note, voice.instrument)?.map(frequencyOf) ?? [resolveFreq(note)]
}

/**
 * The notes an arpeggio takes one after another. An instrument with one voice plays the root of a chord for as long as
 * others need for all of its notes, so that both get to the next chord together.
 */
export const inTurnFrom = (note: StepValue, voice: Voice): ReadonlyArray<StepValue> => {
  const notes = spelled(note, voice)
  const chord = typeof note === 'string' ? readChord(note) : undefined
  return chord === undefined || notes.length > 1 ? notes : chord.intervals.flatMap(() => notes)
}

/** The pitches of a step in Hz, after `.octave()`, a move in semitones, and `.scale()`. */
export const pitchesOf = (note: StepValue, voice: Voice, offset: number): ReadonlyArray<number> => {
  const { _octave: octave = 0, _scale: scale } = voice.part
  return spelled(note, voice)
    .map(hz => hz * 2 ** ((offset + octave * OCTAVE) / OCTAVE))
    .map(hz => settle(scale === undefined ? hz : snapToScale(hz, scale), DIGITS))
}
