import { ScoreError } from '@score/core'
import type { PartDescriptor, PerNote, Turns } from './chain.types.js'
import type { ModulationDescriptor } from './modulation.js'
import { readSetting, readValues } from './notation.js'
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
const turnsIn = (given: unknown): ReadonlyArray<string | number> => {
  const inside = typeof given === 'string' ? /^\s*<([^<>]+)>\s*$/.exec(given)?.[1] ?? '' : ''
  return inside.split(/\s+/).filter(text => text !== '').flatMap(text => {
    const [, value = '', times = '1'] = /^(.+?)(?:[@!](\d{1,3}))?$/.exec(text) ?? []
    return Array.from({ length: Number(times) }, () => Number.isNaN(Number(value)) ? value : Number(value))
  })
}

const without = <T>(all: Readonly<Record<string, T>>, command: string): Readonly<Record<string, T>> =>
  Object.fromEntries(Object.entries(all).filter(([name]) => name !== command))

/**
 * Take away the values that text gave a command for each bar or note, because something newer replaces them.
 *
 * @param desc    - The part so far.
 * @param command - The command.
 * @returns The fields to change.
 */
export const withoutText = ({ _turns: turns, _perNote: perNote }: Pick<PartDescriptor, '_turns' | '_perNote'>, command: string): Fields => ({
  ...(turns?.[command] === undefined ? {} : { _turns: without(turns, command) }),
  ...(perNote?.[command] === undefined ? {} : { _perNote: without(perNote, command) }),
})

/**
 * What a command changes that takes one value, or text such as `'<1 5>'` with one for each bar. The newest value
 * replaces older ones.
 *
 * @param desc    - The part so far.
 * @param command - The command, by which a newer value finds the ones to replace.
 * @param given   - What the song wrote.
 * @param fields  - What one value changes. It also checks the value.
 * @returns The fields to change.
 * @throws `ScoreError` for several values without `<` and `>`.
 */
export const inTurn = (desc: PartDescriptor, command: string, given: unknown, fields: Turns['fields']): Fields => {
  const values = turnsIn(given)
  const [first] = values
  if (first === undefined) {
    if (typeof given === 'string' && /\S\s+[^\s>]/.test(given)) {
      const isPlain = !/[[\]()*~]/.test(given)
      const fix = isPlain ? `Write '<${given.replace(/[<>]/g, '').trim()}>' with one for each bar.` : "It takes one for each bar and nothing else, such as '<1 2>'."
      throw ScoreError(`${command} — '${given}' is more than one value. ${fix}`, { received: given, fix, docs: '' })
    }
    return { ...fields(desc, given), ...withoutText(desc, command) }
  }
  // Trying them all now finds a mistake while the song is read, instead of bars later.
  new Set(values).forEach(value => { fields(desc, value) })
  return { ...fields(desc, first), ...withoutText(desc, command), _turns: { ...desc._turns, [command]: { values, fields } } }
}

/** One value for each bar and nothing else, such as `'<1 5>'`. */
const IN_BARS = /^\s*<[^<>[\]()*~]*>\s*$/
/** What only text with several values has. */
const SEVERAL = /\S\s+\S|[<>[\]()*]/

const isForNotes = (given: unknown): given is string =>
  typeof given === 'string' && SEVERAL.test(given) && !IN_BARS.test(given)

/**
 * The same as {@link inTurn}, for a setting that every note can have a value of its own for: `'1 5'` is one for each
 * half of the bar. Where it says nothing, with `~`, the value from before stays, also one for each bar.
 *
 * @param desc    - The part so far.
 * @param command - The command, by which a newer value finds the ones to replace.
 * @param given   - What the song wrote.
 * @param fields  - What one value changes. It also checks the value.
 * @returns The fields to change.
 * @throws `ScoreError` when the text has no meaning, or a value does not fit.
 */
export const forNotes = (desc: PartDescriptor, command: string, given: unknown, fields: PerNote['fields']): Fields => {
  if (!isForNotes(given)) return inTurn(desc, command, given, fields)
  const phrase = readSetting(given)
  new Set(phrase.events.map(({ value }) => value)).forEach(value => { fields(desc, value) })
  return { _perNote: { ...desc._perNote, [command]: { phrase, fields } } }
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

/** Whether something a song wrote is a source of movement, such as `lfo(1)`. */
export const isMovement = (given: unknown): given is ModulationDescriptor =>
  typeof given === 'object' && given !== null && (given as { _type?: unknown })._type === 'ModulationDescriptor'

/** Add a movement of a setting to those a part has. */
export const moving = (desc: Desc, param: MovingSetting, source: ModulationDescriptor): Fields =>
  ({ _modulations: [...(desc._modulations ?? []), { param, source }] })

type Kind = {
  readonly setting: MovingSetting & NoteSetting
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
