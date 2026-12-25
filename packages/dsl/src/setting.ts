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

/** The values in text such as `'<1 5>'`, one for each bar. `5@2` and `5!2` are two bars of the same, up to 999. */
const turnsIn = (given: unknown): ReadonlyArray<string | number> | undefined => {
  const inside = typeof given === 'string' ? /^\s*<([^<>]+)>\s*$/.exec(given)?.[1] : undefined
  return inside?.trim().split(/\s+/).flatMap(text => {
    const [, value = '', times = '1'] = /^(.+?)(?:[@!](\d{1,3}))?$/.exec(text) ?? []
    return Array.from({ length: Number(times) }, () => Number.isNaN(Number(value)) ? value : Number(value))
  })
}

/**
 * What a command changes that takes one value, or text such as `'<1 5>'` with one for each bar. The newest value
 * replaces older ones.
 *
 * @param desc    - The part so far.
 * @param command - The command, by which a newer value finds the ones to replace.
 * @param given   - What the song wrote.
 * @param fields  - What one value changes. It also checks the value.
 * @returns The fields to change.
 */
export const inTurn = (desc: PartDescriptor, command: string, given: unknown, fields: (part: PartDescriptor, value: unknown) => Fields): Fields => {
  const others = (desc._every ?? []).filter(({ sets }) => sets !== command)
  const values = turnsIn(given)
  const kept = others.length === (desc._every ?? []).length && values === undefined ? {} : { _every: others }
  if (values === undefined || values.length === 0) return { ...fields(desc, given), ...kept }
  // Trying them all now finds a mistake while the song is read, instead of bars later.
  values.forEach(value => { fields(desc, value) })
  return {
    ...fields(desc, values[0]),
    _every: [...others, ...values.map((value, turn) => ({
      bars: { n: values.length, turn },
      sets: command,
      change: (part: PartDescriptor) => part._as?.(fields(part, value)) ?? part,
    }))],
  }
}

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
