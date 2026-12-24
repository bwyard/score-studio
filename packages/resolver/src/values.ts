import type { NotePlan } from '@score/bar-plan'
import type { PartDescriptor, Phrase } from '@score/dsl'

const SIXTEENTHS_IN_BAR = 16
const NEARLY = 1e-6

type Setting = keyof NonNullable<PartDescriptor['_values']>

const valueAt = ({ bars, events }: Phrase, place: number): number | undefined => {
  const at = place % (bars * SIXTEENTHS_IN_BAR)
  const [value] = events.flatMap(event => at >= event.at - NEARLY && at < event.at + event.length - NEARLY ? [event.value] : [])
  return typeof value === 'number' ? value : undefined
}

const valueOf = ({ _values: values }: PartDescriptor, setting: Setting, place: number): number | undefined => {
  const phrase = values?.[setting]
  return phrase === undefined ? undefined : valueAt(phrase, place)
}

/** Logarithms differ in their last digit between machines. Rounding there makes a plan the same everywhere. */
const settle = (value: number): number => Number(value.toPrecision(12))

type Touch = Pick<NotePlan, 'level' | 'pan' | 'filter'>

const levelAt = (part: PartDescriptor, place: number): number => {
  const volume = part._values?.volume === undefined ? 1 : valueOf(part, 'volume', place) ?? part._volume ?? 1
  return settle(volume * (valueOf(part, 'velocity', place) ?? 1))
}

const panAt = (part: PartDescriptor, place: number): number =>
  part._values?.pan === undefined ? 0 : valueOf(part, 'pan', place) ?? part._pan ?? 0

/** The track has its filter at the first value, so the others count in octaves from there. */
const filterAt = (part: PartDescriptor, place: number): number => {
  const cutoff = valueOf(part, 'filter', place)
  return cutoff === undefined ? 0 : settle(Math.log2(cutoff / (part._filter?.frequency ?? cutoff)))
}

/** What a note has when the song says nothing. */
const USUAL: Required<Touch> = { level: 1, pan: 0, filter: 0 }

/**
 * What the settings written as text say for one note.
 *
 * @param part - The part that plays it.
 * @param place - When the note is written, in 16ths from the start of the song.
 * @returns Its loudness, place and filter, where they differ from the rest of the track.
 */
export const touchAt = (part: PartDescriptor, place: number): Touch => {
  if (part._values === undefined) return {}
  const touch: Required<Touch> = { level: levelAt(part, place), pan: panAt(part, place), filter: filterAt(part, place) }
  return Object.fromEntries(Object.entries(touch).filter(([name, value]) => value !== USUAL[name as keyof Touch]))
}

/** The part with its notes moved as far as the text of `.pitch()` says for this place. */
export const bentAt = (part: PartDescriptor, place: number): PartDescriptor => {
  const semitones = valueOf(part, 'pitch', place)
  return semitones === undefined ? part : { ...part, _pitchOffset: semitones }
}
