// What every instrument lets you set. `.set()`, the options after the notes in a live song and the commands named after
// options are all made from this table. A test compares it with the comments in types.ts, which the pages are made from.

import { ScoreError } from '@score/core'
import type { ChainablePart, PartDescriptor } from './chain.types.js'
import { forNotes, inTurn, isMovement, moving } from './setting.js'
import { validateMovement } from './validators.js'
import type { MovingSetting } from './validators.js'

/** Hi-hats that are another instrument when they are open. */
export const OPENED: Readonly<Partial<Record<string, string>>> = { hihat808: 'hihatopen808', hihat909: 'hihatopen909' }
const isOpened = (type: string): boolean => Object.values(OPENED).includes(type)

/** A number, one of some words or numbers, or on and off. */
export type Option =
  | { readonly least: number; readonly most: number; readonly isWhole?: boolean }
  | { readonly choices: ReadonlyArray<string | number | boolean> }

type Options = Readonly<Record<string, Option>>

const within = (least: number, most: number): Option => ({ least, most })
const whole = (least: number, most: number): Option => ({ least, most, isWhole: true })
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
/** Where a note starts, and how long it takes to get to its pitch. */
const STARTING: Options = { pitchFrom: within(-48, 48), pitchFall: SECONDS }
const DRIVEN: Options = { ...FALLING, drive: within(0, 50) }
const FM: Options = { modRatio: within(0, 32), modIndex: within(0, 40), feedback: SHARE, touch: SHARE, ...envelope('modAdsr') }
const operator = (name: string): Options => ({
  [`${name}.ratio`]: within(0, 32), [`${name}.detune`]: within(-1200, 1200), [`${name}.fixed`]: within(0.1, 20_000),
  [`${name}.level`]: SHARE, ...envelope(name), [`${name}.wave`]: oneOf('sine', 'half', 'full', 'triangle'),
})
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
  'hihat909':      { open: ON },
  'ride':          { bell: SHARE },
  'tom':           STARTING,
  'conga':         STARTING,
  'cowbell808':    { q: within(0.1, 30) },
  'sample':        { rate: within(0.01, 100), loop: ON, fit: within(1 / 16, 1024), keyLock: ON },
  'synth':         { wave: WAVE, frequency: HZ, ...FILTER },
  'subsynth':      { wave: WAVE, frequency: HZ, detune: CENTS, unison: oneOf(1, 2, 4), ...FILTER, 'filter.envDepth': within(0, 20_000), ...envelope('filter.adsr') },
  'fmsynth':       { frequency: HZ, ...FM },
  'dx7-lead':      FM,
  'fm6':           {
    sound: oneOf('epiano', 'bell', 'bass', 'organ', 'brass', 'pluck'), algorithm: whole(1, 32), modIndex: within(0, 40), feedback: within(0, 7), touch: SHARE,
    ...STARTING,
    ...operator('op1'), ...operator('op2'), ...operator('op3'), ...operator('op4'), ...operator('op5'), ...operator('op6'),
  },
  'bass-303':      {
    wave: oneOf('sawtooth', 'square'), resonance: within(0, 30), envDepth: within(-20_000, 20_000), ...envelope('filterAdsr'),
    accentAmount: within(1, 2),
  },
  'arp':           { mode: oneOf('up', 'down', 'pingpong', 'random'), rate: within(1, 10_000), wave: WAVE },
  'theremin':      { vibratoRate: within(0, 100), vibratoDepth: within(0, 2000) },
  'supersaw':      { detune: CENTS },
  'pad':           { detune: CENTS },
  'reese':         { detune: CENTS, sub: SHARE },
  'bass808':       { ...STARTING, drive: within(0, 50) },
  'donk':          { modIndex: within(0, 40), feedback: within(0, 7), touch: SHARE, ...STARTING },
  'noise':         FILTER,
  'hoover':        { detune: CENTS, sub: SHARE, ...STARTING },
  'synclead':      { detune: CENTS, sync: within(1, 16), ...envelope('syncAdsr'), ...STARTING },
  'piano':         { touch: SHARE },
  'bowed':         { sound: oneOf('violin', 'viola', 'cello', 'bass'), pressure: SHARE, position: SHARE, brightness: SHARE, touch: SHARE },
  'blown':         { sound: oneOf('flute', 'clarinet'), breath: SHARE, air: SHARE, brightness: SHARE, touch: SHARE },
  'stringmachine': { cello: SHARE, viola: SHARE, violin: SHARE, ensemble: SHARE, brightness: SHARE },
  'rain':          { density: SHARE, spread: SHARE, ring: SHARE, brightness: SHARE },
  'stab':          { detune: CENTS },
  'wobble':        { detune: CENTS },
  'wavetable':     { detune: CENTS },
}

/** Options that are another way to write a command. */
const COMMANDS: Readonly<Record<string, string>> = {
  'volume': 'volume', 'pattern': 'pattern', 'sequence': 'pattern', 'notes': 'notes', 'note': 'note', 'duration': 'dur',
  'tone': 'tone', 'attack': 'attack', 'decay': 'decay', 'sustain': 'sustain', 'release': 'release',
  'cutoff': 'cut', 'filter.frequency': 'cut', 'slideTime': 'glide',
  'vol': 'vol', 'vel': 'vel', 'velocity': 'vel', 'cut': 'cut', 'res': 'res', 'resonance': 'res', 'pan': 'pan', 'dur': 'dur', 'glide': 'glide',
  'pitch': 'pitch', 'oct': 'oct', 'octave': 'octave', 'swing': 'swing', 'humanize': 'humanize', 'degrade': 'degrade',
}

/** A name that a song made up can also be one that every object has, such as `constructor`. */
const own = <T>(table: Readonly<Record<string, T>> | undefined, name: string): T | undefined =>
  table !== undefined && Object.hasOwn(table, name) ? table[name] : undefined

/** The envelope of the volume has another name on some instruments. */
const LEVEL_ENVELOPE = /^(?:envelope|adsr|ampAdsr)\.(attack|decay|sustain|release)$/

const commandBehind = (path: string): string | undefined => LEVEL_ENVELOPE.exec(path)?.[1] ?? own(COMMANDS, path)

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/** How the commands of a group start, where that is not its name. */
const BEFORE: Readonly<Record<string, string>> = { 'filter.adsr': 'filter', 'filterAdsr': 'filter', 'modAdsr': 'mod', 'syncAdsr': 'sync' }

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
  const [, group, inside = ''] = /^(filter\.adsr|filterAdsr|modAdsr|syncAdsr|op[1-6])\.(\w+)$/.exec(path) ?? []
  if (group !== undefined) return `${own(BEFORE, group) ?? group}${capital(inside)}`
  if (path === 'filter.type') return 'filterType'
  if (path === 'modRatio') return 'ratio'
  return commandBehind(path) ?? path.split('.').at(-1) ?? path
}

/** Names that songs write short. */
const SHORT: Readonly<Record<string, string>> = { saw: 'sawtooth', tri: 'triangle' }

/** Explain a value that does not work. */
export const problem = (command: string, given: unknown, fix: string): never => {
  throw ScoreError(`${command} — that does not work here. ${fix}`, { received: given, fix, docs: '' })
}

const word = (value: unknown): string => typeof value === 'string' ? `'${value}'` : String(value)

type Range = Exclude<Option, { readonly choices: unknown }>

const isWithin = ({ least, most, isWhole = false }: Range, value: unknown): value is number =>
  typeof value === 'number' && value >= least && value <= most && (!isWhole || Number.isInteger(value))

const checked = (command: string, option: Option, several: string, value: unknown): unknown => {
  if ('choices' in option) {
    const choice = typeof value === 'string' ? own(SHORT, value) ?? value : value
    // In text, true and false are words.
    const chosen = option.choices.find(known => known === choice || (typeof known === 'boolean' && String(known) === choice))
    return chosen ?? problem(command, value, `Use ${option.choices.map(word).join(', ')}, or ${several}.`)
  }
  return isWithin(option, value)
    ? value
    : problem(command, value, `Use a ${option.isWhole ? 'whole ' : ''}number from ${String(option.least)} to ${String(option.most)}, or ${several}.`)
}

type Group = Readonly<Record<string, unknown>>

const isGroup = (value: unknown): value is Group =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !('_type' in value)

/** The two ways to give the pitch of an operator. The one that is written last counts. */
const INSTEAD: Readonly<Record<string, string>> = { ratio: 'fixed', fixed: 'ratio' }

const without = (group: Group, name: string | undefined): Group =>
  Object.fromEntries(Object.entries(group).filter(([other]) => other !== name))

/** The same settings with one inside them replaced, however deep. */
const replaced = (group: Group, [name = '', ...inside]: ReadonlyArray<string>, value: unknown): Group =>
  inside.length === 0
    ? { ...without(group, own(INSTEAD, name)), [name]: value }
    : { ...group, [name]: replaced(isGroup(group[name]) ? group[name] : {}, inside, value) }

/**
 * The fields of a part that change when one of its options does.
 *
 * @param desc  - The part so far.
 * @param path  - The option.
 * @param given - A value, or text such as `'1 5'` with one for each piece of the bar.
 * @returns The fields to change.
 * @throws `ScoreError` when the value does not fit the option.
 */
export const optionFields = (desc: PartDescriptor, path: string, given: unknown): Partial<PartDescriptor> => {
  const command = commandFor(path)
  const option = own(OPTIONS[desc.instrumentType], path)
  if (option === undefined) return {}
  const moves = own(MOVES, path)
  if (moves !== undefined && isMovement(given)) return moving(desc, moves, validateMovement(moves, given))
  if (isMovement(given)) return problem(command, given, "This one cannot move by itself. Write text with a value for each note, or '<…>' with one for each bar.")
  const isForAll = (OF_THE_PATTERN[desc.instrumentType] ?? []).includes(path)
  return (isForAll ? inTurn : forNotes)(desc, command, given, (part, one) => {
    const value = checked(command, option, isForAll ? "'<…>' with one for each bar" : 'text with several', one)
    return isResonance(path) ? { _filter: { ...part._filter, Q: value as number } } : { props: replaced(part.props, path.split('.'), value) }
  })
}

/** Options that can move by themselves. */
const MOVES: Readonly<Record<string, MovingSetting>> = { modIndex: 'modIndex', detune: 'detune', drive: 'drive', pressure: 'drive', breath: 'drive', density: 'drive', spread: 'detune', ensemble: 'detune', resonance: 'resonance', 'filter.Q': 'resonance' }

/** The options of an instrument that have a command named after them, by that name. */
export const optionCommands = (instrumentType: string): ReadonlyArray<readonly [command: string, path: string]> =>
  Object.keys(OPTIONS[instrumentType] ?? {}).filter(path => !isResonance(path)).map(path => [commandFor(path), path] as const)

/** Options that decide which notes there are, so a note cannot have a value of its own. */
const OF_THE_PATTERN: Readonly<Record<string, ReadonlyArray<string>>> = { arp: ['mode', 'rate'], sample: ['fit'] }

/** Every option as a path with its value. */
const pathsIn = (given: Group, before = ''): ReadonlyArray<readonly [path: string, value: unknown]> =>
  Object.entries(given).flatMap(([name, value]) => value === undefined ? [] : isGroup(value) && Object.keys(value).length > 0 ? pathsIn(value, `${before}${name}.`) : [[`${before}${name}`, value] as const])

const GROUPS = /^(\w+)\./

/** What someone could have meant, as they would write it. */
const known = (instrumentType: string): string =>
  [...new Set(['volume', ...Object.keys(OPTIONS[instrumentType] ?? {}).map(path => GROUPS.exec(path)?.[1] ?? path)])].join(', ')

type Commands = Readonly<Record<string, (value: unknown) => ChainablePart>>

const isEffects = (value: unknown): value is NonNullable<PartDescriptor['_effects']> =>
  Array.isArray(value) && value.every(effect => (effect as { readonly _type?: unknown } | null)?._type === 'EffectDescriptor')

const withEffects = (part: ChainablePart, given: unknown): ChainablePart =>
  isEffects(given)
    ? part._as?.({ _effects: given }) as ChainablePart
    : problem('effects', given, 'Use commands, e.g. .room() or .delay(). A song with imports can also give a list, e.g. [Reverb({ mix: 0.2 })].')

const explainUnknown = (type: string, path: string): string => {
  const inside = Object.keys(OPTIONS[type] ?? {}).filter(name => name.startsWith(`${path}.`))
  return inside.length === 0
    ? `It has ${known(type)}, and takes attack, decay, sustain, release, cut, res, pan and dur. The rest are commands, e.g. .room(.3).`
    : `It is a group with ${inside.map(name => name.slice(path.length + 1)).join(', ')}, e.g. .${commandFor(inside[0] ?? '')}().`
}

/** An option can also have the name of its command. */
const pathOf = (type: string, name: string): string =>
  own(OPTIONS[type], name) === undefined ? optionCommands(type).find(([command]) => command === name)?.[1] ?? name : name

const withOption = (part: ChainablePart, [name, value]: readonly [string, unknown]): ChainablePart => {
  if (name === 'effects') return withEffects(part, value)
  const type = part.instrumentType
  if (name === 'open' && isOpened(type)) return part.open(value as boolean)
  const path = pathOf(type, name)
  if (own(OPTIONS[type], path) !== undefined) return part._as?.(optionFields(part, path, value)) as ChainablePart
  const command = own(part as unknown as Commands, commandBehind(path) ?? '')
  if (command !== undefined) return command(value)
  const fix = explainUnknown(type, path)
  throw ScoreError(`set — ${part._name ?? part.instrumentType} has no option called ${path}. ${fix}`, { received: value, fix, docs: '' })
}

/** As in the options of a part: with both, they are multiplied. */
const oneLevel = ({ gain, ...others }: Group): Group => {
  if (gain === undefined) return others
  const { vol, volume = vol, ...rest } = others
  if (volume === undefined) return { ...rest, volume: gain }
  return typeof gain === 'number' && typeof volume === 'number'
    ? { ...rest, volume: gain * volume }
    : problem('gain and volume', [gain, volume], 'Together they need to be numbers, so write one of them.')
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
export const isOptions = (value: unknown): value is Readonly<Record<string, unknown>> => isGroup(value)
