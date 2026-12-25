import type { PartDescriptor } from './chain.types.js'
import type { ModulationDescriptor } from './modulation.js'
import { readValues } from './notation.js'
import type { Phrase } from './notation.js'
import { validateMovement } from './validators.js'
import type { MovingSetting } from './validators.js'

/** Settings that can differ from note to note. */
export type NoteSetting = 'volume' | 'velocity' | 'pan' | 'pitch' | 'filter'

/** A value for the whole part, or text with a value for each piece of the bar. */
export type Values = number | string

/** The same, or something that moves it, such as `lfo(1)`. */
export type Movable = Values | ModulationDescriptor

type Fields = Partial<PartDescriptor>
type Desc = Pick<PartDescriptor, '_values' | '_modulations'>

/** Take away what text said about a setting, because something newer replaces it. */
export const withoutValues = ({ _values: values = {} }: Desc, setting: NoteSetting): Fields =>
  ({ _values: Object.fromEntries(Object.entries(values).filter(([name]) => name !== setting)) })

/** Read text for a setting, and check every value in it as if it stood alone. */
export const valuesFrom = ({ _values: values }: Desc, setting: NoteSetting, text: string, check: (value: unknown) => number): { readonly fields: Fields; readonly phrase: Phrase } => {
  const phrase = readValues(text)
  phrase.events.forEach(({ value }) => { check(value) })
  return { fields: { _values: { ...values, [setting]: phrase } }, phrase }
}

const isMovement = (given: unknown): given is ModulationDescriptor =>
  typeof given === 'object' && given !== null && (given as { _type?: unknown })._type === 'ModulationDescriptor'

/** Add a movement of a setting to those a part has. */
export const moving = (desc: Desc, param: MovingSetting, source: ModulationDescriptor): Fields =>
  ({ _modulations: [...(desc._modulations ?? []), { param, source }] })

type Kind = {
  readonly setting: MovingSetting
  readonly check: (value: unknown) => number
  /** What one value for the whole part changes. */
  readonly fixed: (value: number) => Fields
}

/**
 * What a command such as `.vol()` changes: one value, text with several, or a movement.
 *
 * @param desc - The part so far.
 * @param given - What the song wrote.
 * @param kind - The setting, its check, and where a single value goes.
 * @returns The fields to change.
 */
export const setTo = (desc: Desc, given: unknown, { setting, check, fixed }: Kind): Fields => {
  if (isMovement(given)) return moving(desc, setting, validateMovement(setting, given))
  if (typeof given !== 'string') return { ...withoutValues(desc, setting), ...fixed(check(given)) }
  return valuesFrom(desc, setting, given, check).fields
}
