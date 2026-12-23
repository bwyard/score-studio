import { resolveFreq } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import { scaleNotes } from '@score/pattern'
import type { StepValue } from './steps.js'

const MINOR_LIKE = ['minor', 'dorian', 'phrygian', 'locrian']

const scaleKey = ({ name, root }: { readonly name: string; readonly root: string }): string => {
  if (MINOR_LIKE.includes(name.toLowerCase())) return `${root}m`
  return name.toLowerCase() === 'major' ? root : name
}

const snapToScale = (frequency: number, scale: { readonly name: string; readonly root: string }): number =>
  scaleNotes(scaleKey(scale), 0, 5)
    .map(resolveFreq)
    .reduce((best, note) => Math.abs(note - frequency) < Math.abs(best - frequency) ? note : best)

/** Powers differ in their last digit between machines. Rounding there makes a plan the same everywhere. */
const settle = (frequency: number): number => Number(frequency.toPrecision(14))

/** The pitch of a note in Hz, after `.octave()`, `.pitch()` and `.scale()`. */
export const pitchOf = (part: PartDescriptor, note: StepValue): number => {
  const semitones = (part._pitchOffset ?? 0) + (part._octave ?? 0) * 12
  const frequency = resolveFreq(note) * 2 ** (semitones / 12)
  return settle(part._scale === undefined ? frequency : snapToScale(frequency, part._scale))
}
