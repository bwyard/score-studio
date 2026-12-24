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
  const taken = fixed(part)
  const isLeft = (name: string): boolean => isOfTheWhole(name) || SPLIT.has(name) || (name === '_pan' && '_pan' in taken)
  const rest = entriesOf(part, name => !isLeft(name)) as PartDescriptor
  // An instrument has a level of its own, which it only leaves when the song gives one.
  return { ...rest, ...('_volume' in taken ? { _volume: 1 } : {}), ...movements(part, movement => !movesWhole(movement)) }
}

/** A change that some bars make to a copy. What it does to the whole happens there already, so the copy goes without. */
const onSound = (change: Variation['change']): Variation['change'] => part => {
  const changed = change(part)
  const kept: Fields = Object.fromEntries([...OF_THE_WHOLE, '_volume', '_pan', '_layers'].map(name => [name, part[name as keyof PartDescriptor]]))
  const moves = [...(changed._modulations ?? []).filter(movement => !movesWhole(movement)), ...(part._modulations ?? []).filter(movesWhole)]
  const fields: Fields = { ...kept, _modulations: moves }
  return changed._as?.(fields) ?? { ...changed, ...fields }
}

/** The same sound with the same notes, to be changed into a layer. */
export const copyOf = (part: PartDescriptor): PartDescriptor => ({
  ...soundOf(part),
  id: uid(part.instrumentType),
  _isCopy: true,
  ...(part._chunks === undefined ? {} : { _chunks: part._chunks.map(chunk => ({ ...chunk, change: onSound(chunk.change) })) }),
  ...(part._every === undefined ? {} : { _every: part._every.map(variation => ({ ...variation, change: onSound(variation.change) })) }),
})

const FIX = 'Pass other parts, or a change, e.g. .layer(sub()) or .layer(p => p.octave(-1)).'

/**
 * Read what a song gave to `.layer()`.
 *
 * @param given - A part, an instrument of a live song, or a function that changes a copy of the part.
 * @param copy  - Makes that copy.
 * @returns The part that plays along.
 * @throws `ScoreError` when it is none of those, or a bus.
 */
export const layerFrom = (given: unknown, copy: () => PartDescriptor): PartDescriptor => {
  const isInstrument = typeof given === 'function' && 'trackName' in given
  const made: unknown = isInstrument ? (given as unknown as () => unknown)() : typeof given === 'function' ? (given as (part: PartDescriptor) => unknown)(copy()) : given
  if (isPart(made) && made.instrumentType !== 'bus') return made
  throw ScoreError(`layer() — ${isPart(made) ? 'a bus cannot be a layer' : 'that is not a part'}. ${FIX}`, { received: made, fix: FIX, docs: '' })
}
