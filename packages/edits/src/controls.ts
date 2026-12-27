import { commandFor, INSTRUMENT_SETTINGS, LIVE_INSTRUMENTS } from '@score/dsl'
import { findInstrument } from '@score/instruments'
import { REFERENCE } from '@score/reference'
import type { Entry, Setting } from '@score/reference'
import { chainAt } from './chain.js'
import type { Chain, Place, TextChange, Value } from './chain.js'
import { written } from './numbers.js'
import type { Span } from './numbers.js'

/** What a control shows. */
export type Reading =
  /** The song says this number. */
  | { readonly is: 'written'; readonly value: number }
  /** The song says nothing. The number is what the instrument does by itself, when a number says that. */
  | { readonly is: 'usual'; readonly value?: number }
  /** The song works it out or moves it, so a control would write over that. */
  | { readonly is: 'code'; readonly at: Place }

/** A setting of a track that is one number. */
export type Control = Span & {
  /** The command that it writes, without its dot. */
  readonly command: string
  /** What it does, in one sentence. */
  readonly about: string
  readonly reading: Reading
}

/** The loudness has a control of its own, next to every track. */
export const VOLUME = 'vol'

/** Commands that are useful on most tracks, in this order. The ones of the instrument itself follow. */
const SHARED: Readonly<Record<'hits' | 'notes', ReadonlyArray<string>>> = {
  hits: ['pitch', 'decay', 'cut', 'pan', 'room'],
  notes: ['cut', 'res', 'attack', 'decay', 'sustain', 'release', 'pan', 'room'],
}

/** Other commands that set the same thing. */
const SAME: Readonly<Record<string, ReadonlyArray<string>>> = {
  vol: ['volume'],
  cut: ['cutoff', 'filter'],
  res: ['resonance', 'filter'],
}

/** What a track has when nobody asks for these. */
const NONE: Readonly<Record<string, number>> = { pitch: 0, pan: 0, room: 0 }

const entriesOf = (name: string): ReadonlyArray<Entry> => REFERENCE.filter(entry => entry.name === name)

/** What a live song calls the instrument of a chain, as `kick808` for `Kick808()`. */
const wordOf = ({ instrument: { name } }: Chain): string => entriesOf(name).find(({ live }) => live !== undefined)?.live ?? name

const playsOf = (word: string): Entry['plays'] => entriesOf(word).find(({ plays }) => plays !== undefined)?.plays

type Maker = { readonly make: (first?: string) => { readonly instrumentType: string } }
/** These need a file or notes to be made. */
const FIRST: Readonly<Record<string, string>> = { sample: 'a.wav', arp: 'a4' }

/** What the engine calls the instrument. */
const typeOf = (word: string): string => (LIVE_INSTRUMENTS as unknown as Readonly<Record<string, Maker>>)[word]?.make(FIRST[word]).instrumentType ?? ''

const isFor = (word: string) => ({ kind, on, nothingOn }: Entry): boolean =>
  kind === 'command' && (on === undefined || on.includes(word)) && nothingOn?.includes(word) !== true

/** The command as this instrument has it. */
const commandOf = (word: string, name: string): Entry | undefined => {
  const all = entriesOf(name).filter(isFor(word))
  return all.find(({ on }) => on !== undefined) ?? all[0]
}

/** What the engine does by itself, for the setting that a command writes. */
const listed = (type: string, name: string): number | undefined => {
  const names = [name, ...SAME[name] ?? []]
  const usual = Object.entries(INSTRUMENT_SETTINGS[type] ?? {}).find(([path]) => names.includes(commandFor(path)))?.[1].usual
  return typeof usual === 'number' ? usual : undefined
}

/** What a command with empty brackets means. */
const emptyOf = ({ takes: [setting] }: Entry): number | undefined => typeof setting?.usual === 'number' ? setting.usual : undefined

const ownValueOf = (word: string, entry: Entry): number | undefined => {
  const type = typeOf(word)
  if (entry.name === VOLUME) return findInstrument(type)?.gain
  // The reference has one number for all the instruments of a command, so it only counts when there is one.
  return listed(type, entry.name) ?? NONE[entry.name] ?? (entry.on?.length === 1 ? emptyOf(entry) : undefined)
}

/** More digits than this say nothing to somebody who turns a knob. */
const DIGITS = 3

/** What an instrument does by itself, unless the command could not write that. */
const usualOf = (word: string, entry: Entry): number | undefined => {
  const [value, [least, most] = [-Infinity, Infinity]] = [ownValueOf(word, entry), entry.takes[0]?.range]
  return value === undefined || value < least || value > most ? undefined : Number(value.toPrecision(DIGITS))
}

// ── Reading ──────────────────────────────────────────────────────────────────

const numberIn = ({ tokens }: Value): number | undefined => {
  const isNegative = tokens[0]?.text === '-'
  const [number, ...more] = isNegative ? tokens.slice(1) : tokens
  if (number?.kind !== 'number' || more.length > 0) return undefined
  const value = Number(number.text) * (isNegative ? -1 : 1)
  return Number.isNaN(value) ? undefined : value
}

/** An option with one of these names between the brackets of the instrument, as `Kick({ volume: .6 })`. */
const optionIn = ({ instrument }: Chain, names: ReadonlyArray<string>): Value | undefined => instrument.values.flatMap(({ tokens }) =>
  tokens.flatMap(({ text }, i) => {
    if (!names.includes(text) || tokens[i + 1]?.text !== ':') return []
    const rest = tokens.slice(i + 2)
    const own = rest.slice(0, rest.findIndex(one => one.text === ',' || one.text === '}'))
    const [first, last] = [own[0], own.at(-1)]
    return first === undefined || last === undefined ? [] : [{ from: first.from, to: last.to, tokens: own }]
  })).at(-1)

/** Where the song says it. A control only writes over one number, or between empty brackets. */
type Said = { readonly at: Place; readonly number: number | undefined; readonly isEmpty: boolean }

const saidIn = (chain: Chain, name: string): Said | undefined => {
  const names = [name, ...SAME[name] ?? []]
  // The last one counts.
  const call = chain.commands.findLast(one => names.includes(one.name))
  const value = call === undefined ? optionIn(chain, names) : call.values[0]
  if (value === undefined) return call && { at: call.inside, number: undefined, isEmpty: true }
  // `.filter()` takes more than the one number, and which one is which is up to the code.
  return { at: value, number: call?.name === 'filter' ? undefined : numberIn(value), isEmpty: false }
}

const readingOf = (chain: Chain, word: string, entry: Entry): Reading => {
  const said = saidIn(chain, entry.name)
  if (said === undefined) {
    const usual = usualOf(word, entry)
    return { is: 'usual', ...(usual === undefined ? {} : { value: usual }) }
  }
  const number = said.isEmpty ? emptyOf(entry) : said.number
  return number === undefined ? { is: 'code', at: { from: said.at.from, to: said.at.to } } : { is: 'written', value: number }
}

/** What a command takes, when one number is enough for it. */
const onlyNumberOf = ({ takes: [setting, ...more] }: Entry): Setting | undefined =>
  setting?.takes.includes('number') === true && more.every(({ isOptional, isRest }) => isOptional === true || isRest === true) ? setting : undefined

const controlOf = (chain: Chain, word: string, name: string): ReadonlyArray<Control> => {
  const entry = commandOf(word, name)
  const setting = entry === undefined ? undefined : onlyNumberOf(entry)
  if (entry === undefined || setting?.range === undefined) return []
  const { range: [least, most], unit, isWhole } = setting
  return [{
    command: name, about: entry.what, least, most, reading: readingOf(chain, word, entry),
    ...(unit === undefined ? {} : { unit }), ...(isWhole === undefined ? {} : { isWhole }),
  }]
}

/** Each of the six waves of an FM sound has eight settings, which are too many to show as controls. */
const OF_ONE_WAVE = /^op\d/

/** The notes of an instrument say its pitch, so this one is only for drums. */
const OF_DRUMS = 'frequency'

/** Commands that only this instrument and a few others have. */
const ownOf = (word: string): ReadonlyArray<string> => [...new Set(REFERENCE
  .filter(entry => entry.on !== undefined && isFor(word)(entry) && !OF_ONE_WAVE.test(entry.name))
  .map(({ name }) => name))]

const namesFor = (word: string, plays: 'hits' | 'notes'): ReadonlyArray<string> => {
  const shared = SHARED[plays]
  const known = new Set([...shared, ...shared.flatMap(name => SAME[name] ?? [])])
  return [...shared, ...ownOf(word).filter(name => !known.has(name) && !(plays === 'notes' && name === OF_DRUMS))]
}

type Track = { readonly chain: Chain; readonly word: string; readonly plays: 'hits' | 'notes' }

const trackAt = (code: string, nameAt: Place): Track | undefined => {
  const chain = chainAt(code, nameAt)
  if (chain === undefined) return undefined
  const word = wordOf(chain)
  const plays = playsOf(word)
  return plays === undefined ? undefined : { chain, word, plays }
}

/**
 * The volume of a track.
 *
 * @param code - The text of the song.
 * @param nameAt - Where the name of the track is.
 * @returns The control, or `undefined` when the track is made in another way.
 */
export const volumeOf = (code: string, nameAt: Place): Control | undefined => {
  const track = trackAt(code, nameAt)
  return track === undefined ? undefined : controlOf(track.chain, track.word, VOLUME)[0]
}

/**
 * What can be turned on a track: what is useful on most of them, and then what only this instrument has.
 *
 * @param code - The text of the song.
 * @param nameAt - Where the name of the track is.
 * @returns The controls, or `undefined` when the track is made in another way.
 */
export const controlsOf = (code: string, nameAt: Place): ReadonlyArray<Control> | undefined => {
  const track = trackAt(code, nameAt)
  if (track === undefined) return undefined
  const { chain, word, plays } = track
  return namesFor(word, plays).flatMap(name => controlOf(chain, word, name))
}

/** A number for a setting. */
export type Turned = {
  /** What to set, without its dot. */
  readonly command: string
  readonly value: number
  /** A text that writes numbers in the way to follow, when that is another one than the song. */
  readonly like?: string
}

/**
 * Write a number in a track.
 *
 * @param code - The text of the song. It can have mistakes elsewhere.
 * @param nameAt - Where the name of the track is.
 * @param turned - What to set, and to which number.
 * @returns What to change in the text. Nothing when it says that already, or when the code works it out itself.
 *
 * @example
 * ```ts
 * withValue("kick('x*4').vol(.8)", { from: 0, to: 4 }, { command: 'vol', value: 0.5 }) // → [{ from: 16, to: 18, insert: '.5' }]
 * ```
 */
export const withValue = (code: string, nameAt: Place, { command, value, like = code }: Turned): ReadonlyArray<TextChange> => {
  const chain = chainAt(code, nameAt)
  if (chain === undefined) return []
  const said = saidIn(chain, command)
  const number = written(value, like)
  if (said === undefined) return [{ from: chain.end, to: chain.end, insert: `.${command}(${number})` }]
  const isFree = said.isEmpty || (said.number !== undefined && said.number !== value)
  return isFree ? [{ from: said.at.from, to: said.at.to, insert: number }] : []
}
