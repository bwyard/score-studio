import type { NotePlan } from '@score/bar-plan'
import type { PartDescriptor, Phrase } from '@score/dsl'
import { findInstrument } from '@score/instruments'
import type { Piece } from './steps.js'
import { NEARLY, settle, STEPS_PER_BAR } from './time.js'

type Setting = keyof NonNullable<PartDescriptor['_values']>

const valueAt = ({ bars, events }: Phrase, place: number): number | undefined => {
  const at = place % (bars * STEPS_PER_BAR)
  const [value] = events.flatMap(event => at >= event.at - NEARLY && at < event.at + event.length - NEARLY ? [event.value] : [])
  return typeof value === 'number' ? value : undefined
}

const valueOf = ({ _values: values }: PartDescriptor, setting: Setting, place: number): number | undefined => {
  const phrase = values?.[setting]
  return phrase === undefined ? undefined : valueAt(phrase, place)
}

type Touch = Pick<NotePlan, 'level' | 'pan' | 'filter'>

/** The level an instrument has when the song gives none. */
export const usualOf = ({ instrumentType, props }: PartDescriptor): number =>
  typeof props['gain'] === 'number' ? props['gain'] : findInstrument(instrumentType)?.gain ?? 1

/** The level of a track. Written as text, every note has one of its own instead. */
export const volumeOf = (part: PartDescriptor): number => part._values?.volume === undefined ? part._volume ?? usualOf(part) : 1

/** The place of a track. Written as text, every note has one of its own instead. */
export const panOf = ({ _pan: pan = 0, _values: values }: PartDescriptor): number => values?.pan === undefined ? pan : 0

const levelAt = (part: PartDescriptor, place: number): number => {
  const volume = part._values?.volume === undefined ? 1 : valueOf(part, 'volume', place) ?? part._volume ?? usualOf(part)
  return settle(volume * (valueOf(part, 'velocity', place) ?? 1))
}

const panAt = (part: PartDescriptor, place: number): number =>
  part._values?.pan === undefined ? 0 : valueOf(part, 'pan', place) ?? part._pan ?? 0

/** The track has its filter at the first value, so the others count in octaves from there. */
const filterAt = (part: PartDescriptor, main: PartDescriptor, place: number): number => {
  const cutoff = valueOf(part, 'filter', place) ?? part._filter?.frequency
  return cutoff === undefined ? 0 : settle(Math.log2(cutoff / (main._filter?.frequency ?? cutoff)))
}

/** What the text of a part says about the level and place of a note. */
export const textAt = (part: PartDescriptor, place: number): Required<Pick<Touch, 'level' | 'pan'>> =>
  ({ level: levelAt(part, place), pan: panAt(part, place) })

/** What a note has when the song says nothing. */
const USUAL: Required<Touch> = { level: 1, pan: 0, filter: 0 }

/**
 * What text, chunks and layers say for one note.
 *
 * @param piece - The piece of the bar it is in, with the part that plays it.
 * @param main - The part as the track has it for the whole bar.
 * @param place - When the note is written, in 16ths from the start of the song.
 * @returns Its loudness, place and filter, where they differ from the rest of the track.
 */
export const touchAt = ({ part, shift }: Pick<Piece, 'part' | 'shift'>, main: PartDescriptor, place: number): Touch => {
  const { level, pan } = textAt(part, place)
  const more = shift(place)
  const touch: Required<Touch> = {
    level: settle(level * more.level),
    pan: Math.min(1, Math.max(-1, settle(pan + more.pan))),
    filter: filterAt(part, main, place),
  }
  return Object.fromEntries(Object.entries(touch).filter(([name, value]) => value !== USUAL[name as keyof Touch]))
}

/** How many semitones `.pitch()` moves a note. Text replaces a number, and `~` goes back to it. */
export const pitchAt = (part: PartDescriptor, place: number): number =>
  valueOf(part, 'pitch', place) ?? part._pitchOffset ?? 0
