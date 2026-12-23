import { pitchClasses, resolveFreq } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import type { StepValue } from './steps.js'

const A4 = 69

const frequencyOf = (midi: number): number => 440 * 2 ** ((midi - A4) / 12)

/** The closest note of a scale, in whichever octave the note is. */
const snapToScale = (frequency: number, { name, root }: { readonly name: string; readonly root: string }): number => {
  const classes = pitchClasses(name, root)
  const nearest = Math.round(A4 + 12 * Math.log2(frequency / 440))
  return Array.from({ length: 25 }, (_, i) => nearest - 12 + i)
    .filter(midi => classes.includes(((midi % 12) + 12) % 12))
    .map(frequencyOf)
    .reduce((best, note) => Math.abs(note - frequency) < Math.abs(best - frequency) ? note : best)
}

/** Powers differ in their last digit between machines. Rounding there makes a plan the same everywhere. */
const settle = (frequency: number): number => Number(frequency.toPrecision(14))

/** The pitch of a note in Hz, after `.octave()`, `.pitch()` and `.scale()`. */
export const pitchOf = (part: PartDescriptor, note: StepValue): number => {
  const semitones = (part._pitchOffset ?? 0) + (part._octave ?? 0) * 12
  const frequency = resolveFreq(note) * 2 ** (semitones / 12)
  return settle(part._scale === undefined ? frequency : snapToScale(frequency, part._scale))
}
