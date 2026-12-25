import { ScoreError, uid } from '@score/core'
import type { PartDescriptor, Variation } from './chain.types.js'
import { isPart } from './every.js'

/** What belongs to a part as a whole when it has layers: where it plays, and what happens to its sound afterwards. */
const OF_THE_WHOLE = [
  '_name', '_mute', '_solo', '_fromBar', '_untilBar', '_fadeInBars', '_fadeOutBars', '_effects', '_sends', '_out', '_sidechain',
] as const satisfies ReadonlyArray<keyof PartDescriptor>

/** What is taken apart in another way. */
const SPLIT: ReadonlySet<string> = new Set(['_modulations', '_layers', '_chunks', '_every'])

type Fields = Partial<PartDescriptor>
type Movements = NonNullable<PartDescriptor['_modulations']>

const movesWhole = ({ param }: Movements[number]): boolean => param === 'volume' || param === 'pan'

const entriesOf = (part: PartDescriptor, isWanted: (name: string) => boolean): Fields =>
  Object.fromEntries(Object.entries(part).filter(([name]) => isWanted(name)))

const isOfTheWhole = (name: string): boolean => (OF_THE_WHOLE as ReadonlyArray<string>).includes(name)

const movements = (part: PartDescriptor, isWanted: (movement: Movements[number]) => boolean): Fields => {
  const wanted = (part._modulations ?? []).filter(isWanted)
  return wanted.length === 0 ? {} : { _modulations: wanted }
}

/** Written as text, every note has a value of its own, and the note keeps it. */
const fixed = ({ _values: values, _volume, _pan }: PartDescriptor): Fields => ({
  ...(_volume === undefined || values?.volume !== undefined ? {} : { _volume }),
  ...(_pan === undefined || values?.pan !== undefined ? {} : { _pan }),
})

/**
 * What a part with layers does to all of them together.
 *
 * @param part - The part.
 * @returns Its level, place, effects, routes and bars.
 *
 * @example
 * ```ts
 * wholeOf(Kick(4).volume(0.5).cut(200))  // → { _volume: 0.5 }
 * ```
 */
export const wholeOf = (part: PartDescriptor): Fields =>
  ({ ...entriesOf(part, isOfTheWhole), ...fixed(part), ...movements(part, movesWhole) })

/**
 * The sound of a part with layers, without what {@link wholeOf} does to it.
 *
 * @param part - The part.
 * @returns Its instrument, notes and timbre.
 *
 * @example
 * ```ts
 * soundOf(Kick(4).volume(0.5).cut(200))._filter  // → { frequency: 200 }
 * ```
 */
export const soundOf = (part: PartDescriptor): PartDescriptor => {
  // Text goes back to these, so they stay with it.
  const taken = fixed(part)
  const isLeft = (name: string): boolean => isOfTheWhole(name) || SPLIT.has(name) || name in taken
  return { ...entriesOf(part, name => !isLeft(name)) as PartDescriptor, ...movements(part, movement => !movesWhole(movement)) }
}

type Texts = NonNullable<PartDescriptor['_values']>

/** Settings of the whole that all of its layers get with every note. */
const isOfEveryNote = (name: string): boolean => ['volume', 'velocity', 'pan'].includes(name)

const texts = ({ _values: values = {} }: PartDescriptor, isWanted: (name: string) => boolean): Texts =>
  Object.fromEntries(Object.entries(values).filter(([name]) => isWanted(name)))

const ofTheSound = (name: string): boolean => !isOfEveryNote(name)

/** A change that some bars make to a copy. What it does to the whole happens there already, so the copy goes without. */
const onSound = (change: Variation['change']): Variation['change'] => part => {
  const changed = change(part)
  const kept: Fields = Object.fromEntries([...OF_THE_WHOLE, '_volume', '_pan', '_layers'].map(name => [name, part[name as keyof PartDescriptor]]))
  const moves = [...(changed._modulations ?? []).filter(movement => !movesWhole(movement)), ...(part._modulations ?? []).filter(movesWhole)]
  const fields: Fields = {
    ...kept,
    ...changesOfSound(changed),
    _values: { ...texts(changed, ofTheSound), ...texts(part, isOfEveryNote) },
    _modulations: moves,
  }
  return changed._as?.(fields) ?? { ...changed, ...fields }
}

/** The changes of a part, as they are for a copy of it. */
const changesOfSound = ({ _chunks: chunks, _every: variations }: PartDescriptor): Fields => ({
  ...(chunks === undefined ? {} : { _chunks: chunks.map(chunk => ({ ...chunk, change: onSound(chunk.change) })) }),
  ...(variations === undefined ? {} : { _every: variations.map(variation => ({ ...variation, change: onSound(variation.change) })) }),
})

/** The same sound with the same notes, to be changed into a layer. */
export const copyOf = (part: PartDescriptor): PartDescriptor => ({
  ...entriesOf(soundOf(part), name => name !== '_volume' && name !== '_pan') as PartDescriptor,
  ...(part._values === undefined ? {} : { _values: texts(part, ofTheSound) }),
  ...changesOfSound(part),
  id: uid(part.instrumentType),
  _isCopy: true,
})

const FIX = 'Pass other parts, or a change, e.g. .layer(sub()) or .layer(p => p.octave(-1)).'

/** A part, an instrument of a live song, or a function that changes a copy of the part. */
const layerFrom = (given: unknown, copy: () => PartDescriptor): PartDescriptor => {
  const isInstrument = typeof given === 'function' && 'trackName' in given
  const made: unknown = isInstrument ? (given as unknown as () => unknown)() : typeof given === 'function' ? (given as (part: PartDescriptor) => unknown)(copy()) : given
  if (isPart(made) && made.instrumentType !== 'bus') return made
  throw ScoreError(`layer() — ${isPart(made) ? 'a bus cannot be a layer' : 'that is not a part'}. ${FIX}`, { received: made, fix: FIX, docs: '' })
}

const BUS_FIX = 'Layer a part that plays something, and send that to the bus, e.g. lead.layer(sub()).to("group").'

/**
 * Read what a song gave to `.layer()`.
 *
 * @param whole - The part that gets the layers.
 * @param given - Parts, instruments of a live song, or functions that change a copy of the part.
 * @param copy  - Makes that copy.
 * @returns The parts that play along.
 * @throws `ScoreError` when one is none of those or a bus, or when the part itself is a bus.
 */
export const layersFrom = (whole: PartDescriptor, given: ReadonlyArray<unknown>, copy: () => PartDescriptor): ReadonlyArray<PartDescriptor> => {
  if (whole.instrumentType !== 'bus') return given.map(one => layerFrom(one, copy))
  throw ScoreError(`layer() — a bus plays nothing, so it has no layers. ${BUS_FIX}`, { received: 'a bus', fix: BUS_FIX, docs: '' })
}
