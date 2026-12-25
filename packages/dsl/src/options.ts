// What every instrument lets you set. `.set()`, the options after the notes in a live song and the commands named after
// options are all made from this table. A test compares it with the comments in types.ts, which the pages are made from.

import { ScoreError } from '@score/core'
import type { ChainablePart, PartDescriptor } from './chain.types.js'
import { inTurn } from './setting.js'

/** A number, one of some words or numbers, or on and off. */
export type Option =
  | { readonly least: number; readonly most: number }
  | { readonly choices: ReadonlyArray<string | number | boolean> }

type Options = Readonly<Record<string, Option>>

const within = (least: number, most: number): Option => ({ least, most })
const oneOf = (...choices: ReadonlyArray<string | number | boolean>): Option => ({ choices })

const SECONDS = within(0, 60)
const SHARE = within(0, 1)
const HZ = within(1, 20_000)
const CENTS = within(0, 1200)
const ON = oneOf(true, false)
const WAVE = oneOf('sine', 'triangle', 'square', 'sawtooth')

const envelope = (name: string): Options =>
  ({ [`${name}.attack`]: SECONDS, [`${name}.decay`]: SECONDS, [`${name}.sustain`]: SHARE, [`${name}.release`]: SECONDS })

const FALLING: Options = { startFreq: within(0, 20_000), endFreq: within(0, 20_000), pitchFall: SECONDS }
const DRIVEN: Options = { ...FALLING, drive: within(0, 50) }
const FM: Options = { modRatio: within(0, 32), modIndex: within(0, 40), feedback: SHARE, ...envelope('modAdsr') }
const FILTER: Options = { 'filter.type': oneOf('lowpass', 'highpass', 'bandpass'), 'filter.Q': within(-30, 100) }

/** By the type of instrument. What has a command of its own, such as the volume, is in `COMMANDS`. */
export const OPTIONS: Readonly<Record<string, Options>> = {
  'kick':          { 'synth.frequency': HZ, 'synth.pitchDrop': SECONDS },
  'kick808':       DRIVEN,
  'kick909':       { ...FALLING, clickLevel: within(0, 4), clickDecay: SECONDS },
  'kickHardstyle': DRIVEN,
  'kickHardcore':  DRIVEN,
  'snare':         {},
  'snare909':      { toneDecay: SECONDS, noiseDecay: SECONDS, toneNoiseRatio: SHARE },
  'hihat':         { open: ON },
  'hihat808':      { open: ON },
  'cowbell808':    { q: within(0.1, 30) },
  'sample':        { rate: within(0.01, 100), loop: ON },
  'synth':         { wave: WAVE, frequency: HZ, ...FILTER },
  'subsynth':      { wave: WAVE, frequency: HZ, detune: CENTS, unison: oneOf(1, 2, 4), ...FILTER, 'filter.envDepth': within(0, 20_000), ...envelope('filter.adsr') },
  'fmsynth':       { frequency: HZ, ...FM },
  'dx7-lead':      FM,
  'bass-303':      {
    wave: oneOf('sawtooth', 'square'), resonance: within(0, 30), envDepth: within(-20_000, 20_000), ...envelope('filterAdsr'),
    accentAmount: within(1, 2), slideTime: SECONDS,
  },
  'arp':           { mode: oneOf('up', 'down', 'pingpong', 'random'), rate: within(1, 10_000), wave: WAVE },
  'theremin':      { vibratoRate: within(0, 100), vibratoDepth: within(0, 2000) },
  'supersaw':      { detune: CENTS },
  'pad':           { detune: CENTS },
  'stab':          { detune: CENTS },
  'wobble':        { detune: CENTS },
  'wavetable':     { detune: CENTS },
}

/** Options that are another way to write a command. */
const COMMANDS: Readonly<Record<string, string>> = {
  'volume': 'volume', 'pattern': 'pattern', 'sequence': 'pattern', 'notes': 'notes', 'note': 'note', 'duration': 'dur',
  'tone': 'tone', 'attack': 'attack', 'decay': 'decay', 'sustain': 'sustain', 'release': 'release',
  'cutoff': 'cut', 'filter.frequency': 'cut',
}

/** The envelope of the volume has another name on some instruments. */
const LEVEL_ENVELOPE = /^(?:envelope|adsr|ampAdsr)\.(attack|decay|sustain|release)$/

const commandBehind = (path: string): string | undefined => LEVEL_ENVELOPE.exec(path)?.[1] ?? COMMANDS[path]

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/** The resonance has `.res()`. */
const isResonance = (path: string): boolean => path === 'resonance' || path === 'filter.Q'

/**
 * The command that sets an option, without the dot.
 *
 * @param path - The option, with those inside a group as `filter.type`.
 * @returns Its command, e.g. `filterType`.
 *
 * @example
 * ```ts
 * commandFor('modAdsr.decay')  // → 'modDecay'
 * ```
 */
export const commandFor = (path: string): string => {
  if (isResonance(path)) return 'res'
  const [, group, inside = ''] = /^(filter\.adsr|filterAdsr|modAdsr)\.(\w+)$/.exec(path) ?? []
  if (group !== undefined) return `${group === 'modAdsr' ? 'mod' : 'filter'}${capital(inside)}`
  if (path === 'filter.type') return 'filterType'
  return commandBehind(path) ?? path.split('.').at(-1) ?? path
}

/** Names that songs write short. */
const SHORT: Readonly<Record<string, string>> = { saw: 'sawtooth', tri: 'triangle' }

const problem = (command: string, given: unknown, fix: string): never => {
  throw ScoreError(`${command} — that does not work here. ${fix}`, { received: given, fix, docs: '' })
}

const word = (value: unknown): string => typeof value === 'string' ? `'${value}'` : String(value)

const checked = (command: string, option: Option, value: unknown): unknown => {
  if ('choices' in option) {
    const choice = typeof value === 'string' ? SHORT[value] ?? value : value
    return option.choices.some(known => known === choice) ? choice : problem(command, value, `Use ${option.choices.map(word).join(', ')}, or '<…>' with one for each bar.`)
  }
  const { least, most } = option
  return typeof value === 'number' && value >= least && value <= most
    ? value
    : problem(command, value, `Use a number from ${String(least)} to ${String(most)}, or '<…>' with one for each bar.`)
}

type Group = Readonly<Record<string, unknown>>

const isGroup = (value: unknown): value is Group =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !('_type' in value)

/** The same settings with one inside them replaced, however deep. */
const replaced = (group: Group, [name = '', ...inside]: ReadonlyArray<string>, value: unknown): Group =>
  ({ ...group, [name]: inside.length === 0 ? value : replaced(isGroup(group[name]) ? group[name] : {}, inside, value) })

/**
 * The fields of a part that change when one of its options does.
 *
 * @param desc  - The part so far.
 * @param path  - The option.
 * @param given - A value, or text such as `'<1 5>'` with one for each bar.
 * @returns The fields to change.
 * @throws `ScoreError` when the value does not fit the option.
 */
export const optionFields = (desc: PartDescriptor, path: string, given: unknown): Partial<PartDescriptor> => {
  const command = commandFor(path)
  const option = OPTIONS[desc.instrumentType]?.[path]
  if (option === undefined) return {}
  return inTurn(desc, command, given, (part, one) => {
    const value = checked(command, option, one)
    return isResonance(path) ? { _filter: { ...part._filter, Q: value as number } } : { props: replaced(part.props, path.split('.'), value) }
  })
}

/** The options of an instrument that have a command named after them, by that name. */
export const optionCommands = (instrumentType: string): ReadonlyArray<readonly [command: string, path: string]> =>
  Object.keys(OPTIONS[instrumentType] ?? {}).filter(path => !isResonance(path)).map(path => [commandFor(path), path] as const)

/** Every option as a path with its value. */
const pathsIn = (given: Group, before = ''): ReadonlyArray<readonly [path: string, value: unknown]> =>
  Object.entries(given).flatMap(([name, value]) => value === undefined ? [] : isGroup(value) ? pathsIn(value, `${before}${name}.`) : [[`${before}${name}`, value] as const])

const GROUPS = /^(\w+)\./

/** What someone could have meant, as they would write it. */
const known = (instrumentType: string): string =>
  [...new Set(['volume', ...Object.keys(OPTIONS[instrumentType] ?? {}).map(path => GROUPS.exec(path)?.[1] ?? path)])].join(', ')

type Commands = Readonly<Record<string, (value: unknown) => ChainablePart>>

const withOption = (part: ChainablePart, [path, value]: readonly [string, unknown]): ChainablePart => {
  if (path === 'effects') return part._as?.({ _effects: value as NonNullable<PartDescriptor['_effects']> }) as ChainablePart
  if (OPTIONS[part.instrumentType]?.[path] !== undefined) return part._as?.(optionFields(part, path, value)) as ChainablePart
  const command = (part as unknown as Commands)[commandBehind(path) ?? '']
  if (command !== undefined) return command(value)
  const fix = `It has ${known(part.instrumentType)}, and every command.`
  throw ScoreError(`set — ${part._name ?? part.instrumentType} has no option called ${path}. ${fix}`, { received: value, fix, docs: '' })
}

/** As in the options of a part: with both, they are multiplied. */
const oneLevel = ({ gain, ...others }: Group): Group => {
  if (gain === undefined) return others
  const { volume = 1 } = others
  return { ...others, volume: typeof gain === 'number' && typeof volume === 'number' ? gain * volume : gain }
}

/**
 * Set several options of a part, one after the other.
 *
 * @param part  - The part.
 * @param given - The options.
 * @returns The changed part.
 * @throws `ScoreError` for an option that the instrument does not have, or a value that does not fit.
 */
export const withOptions = (part: ChainablePart, given: unknown): ChainablePart => {
  if (isGroup(given)) return pathsIn(oneLevel(given)).reduce(withOption, part)
  const fix = "Write names and values, e.g. .set({ wave: 'square' })."
  throw ScoreError(`set — that is no list of options. ${fix}`, { received: given, fix, docs: '' })
}

/** Whether something between the brackets of an instrument is its options, and not what it plays. */
export const isOptions = (value: unknown): boolean => isGroup(value)
