import type { NotePlan } from '@score/bar-plan'
import type { PartDescriptor, Phrase } from '@score/dsl'
import { findInstrument, hasOwnFilter, hasTouch } from '@score/instruments'
import type { Piece } from './steps.js'
import { NEARLY, settle, STEPS_PER_BAR } from './time.js'

type Setting = keyof NonNullable<PartDescriptor['_values']>

const valueAt = ({ bars, events }: Phrase, place: number): string | number | undefined => {
  const at = place % (bars * STEPS_PER_BAR)
  const [value] = events.flatMap(event => at >= event.at - NEARLY && at < event.at + event.length - NEARLY ? [event.value] : [])
  return value
}

const valueOf = ({ _values: values }: PartDescriptor, setting: Setting, place: number): number | undefined => {
  const phrase = values?.[setting]
  const value = phrase === undefined ? undefined : valueAt(phrase, place)
  return typeof value === 'number' ? value : undefined
}

type PerNote = NonNullable<PartDescriptor['_perNote']>[string]

const withValues = (part: PartDescriptor, valueFor: (setting: PerNote) => string | number | undefined): PartDescriptor =>
  Object.values(part._perNote ?? {}).reduce((current, setting) => {
    const value = valueFor(setting)
    return value === undefined ? current : { ...current, ...setting.fields(current, value) }
  }, part)

/** A part with the settings that text gives a note written at a place, in 16ths from the start of the song. */
export const partAt = (part: PartDescriptor, place: number): PartDescriptor => withValues(part, ({ phrase }) => valueAt(phrase, place))

/** A part with the first value of every text, which its track has. The notes count from there. */
export const partAtFirst = (part: PartDescriptor): PartDescriptor => withValues(part, ({ phrase }) => phrase.events[0]?.value)

type Touch = Pick<NotePlan, 'level' | 'pan' | 'filter' | 'velocity'>

/** The level an instrument has when the song gives none. */
export const usualOf = ({ instrumentType, props }: PartDescriptor): number =>
  typeof props['gain'] === 'number' ? props['gain'] : findInstrument(instrumentType)?.gain ?? 1

/** Every value that text gives a setting, with `otherwise` where it leaves the setting as it is. */
const valuesIn = ({ bars, events }: Phrase, otherwise: number): ReadonlyArray<number> => {
  const isFull = events.reduce((sum, { length }) => sum + length, 0) > bars * STEPS_PER_BAR - NEARLY
  return [...events.flatMap(({ value }) => typeof value === 'number' ? [value] : []), ...(isFull ? [] : [otherwise])]
}

const numberOf = (part: PartDescriptor): number => part._volume ?? usualOf(part)

/**
 * The level of a track. Written as text, that is the loudest value, and the notes count from there. So `.vol('.5 .5')`
 * is the same as `.vol(.5)`, and what still rings does not jump when one takes the place of the other.
 */
export const volumeOf = (part: PartDescriptor): number => {
  const text = part._values?.volume
  return text === undefined ? numberOf(part) : Math.max(...valuesIn(text, numberOf(part)))
}

/** The place of a track. Text with more than one value leaves it in the middle, and every note has a place of its own. */
export const panOf = ({ _pan: pan = 0, _values: values }: PartDescriptor): number => {
  if (values?.pan === undefined) return pan
  const [first = 0, ...others] = valuesIn(values.pan, pan)
  return others.every(other => other === first) ? first : 0
}

const levelAt = (part: PartDescriptor, place: number): number => {
  const most = volumeOf(part)
  const volume = part._values?.volume === undefined || most === 0 ? 1 : (valueOf(part, 'volume', place) ?? numberOf(part)) / most
  return settle(volume * (valueOf(part, 'velocity', place) ?? 1))
}

const panAt = (part: PartDescriptor, place: number): number =>
  part._values?.pan === undefined ? 0 : (valueOf(part, 'pan', place) ?? part._pan ?? 0) - panOf(part)

/**
 * The track has its filter at the first value, so the others count in octaves from there. Without a filter on the track,
 * they count from the one that the note brings.
 */
const filterAt = (part: PartDescriptor, main: PartDescriptor, place: number): number => {
  const cutoff = valueOf(part, 'filter', place) ?? part._filter?.frequency
  const brought = hasOwnFilter(part.instrumentType) ? part._filter?.frequency : undefined
  return cutoff === undefined ? 0 : settle(Math.log2(cutoff / (main._filter?.frequency ?? brought ?? cutoff)))
}

/** What the text of a part says about the level, place and velocity of a note. */
export const textAt = (part: PartDescriptor, place: number): Required<Omit<Touch, 'filter'>> =>
  ({ level: levelAt(part, place), pan: panAt(part, place), velocity: valueOf(part, 'velocity', place) ?? 1 })

/** What a note has when the song says nothing. */
const USUAL: Required<Touch> = { level: 1, pan: 0, filter: 0, velocity: 1 }

/**
 * What text, chunks and layers say for one note.
 *
 * @param piece - The piece of the bar it is in, with the part that plays it.
 * @param main - The part as the track has it for the whole bar.
 * @param place - When the note is written, in 16ths from the start of the song.
 * @returns Its loudness, place, filter and velocity, where they differ from the rest of the track.
 */
export const touchAt = ({ part, shift }: Pick<Piece, 'part' | 'shift'>, main: PartDescriptor, place: number): Touch => {
  const { level, pan, velocity } = textAt(part, place)
  const more = shift(place)
  const touch: Required<Touch> = {
    level: settle(level * more.level),
    pan: Math.min(1, Math.max(-1, settle(pan + more.pan))),
    filter: filterAt(part, main, place),
    velocity: hasTouch(part.instrumentType) ? settle(velocity * more.velocity) : 1,
  }
  return Object.fromEntries(Object.entries(touch).filter(([name, value]) => value !== USUAL[name as keyof Touch]))
}

/** How many semitones `.pitch()` moves a note. Text replaces a number, and `~` goes back to it. */
export const pitchAt = (part: PartDescriptor, place: number): number =>
  valueOf(part, 'pitch', place) ?? part._pitchOffset ?? 0
