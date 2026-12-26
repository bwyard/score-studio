import { placeAt, textAround } from './complete.js'
import { defined } from './defined.js'
import { commandOn, fitOf, wordCalled } from './lookup.js'
import { receiverBefore, slotIn } from './slots.js'
import type { Place, Slot } from './slots.js'
import { variableCalled } from './song.js'
import type { Entry, Setting } from './types.js'

/** What the cursor is on. */
export type Help = {
  /** The entry of the reference that explains it. */
  readonly id: string
  /** The code it is about. */
  readonly from: number
  readonly to: number
  /** What it plays on, by the name of a live song. */
  readonly instrument?: string
  /** `false` when the word does nothing there. */
  readonly fits: boolean
  /** Which value between the brackets the cursor is in, counted from 0. */
  readonly index?: number
  /** That value, or the option the cursor is in. */
  readonly setting?: Setting
}

const helpFor = (entry: Entry, { from, to }: Pick<Help, 'from' | 'to'>, { instrument, index, setting }: Slot): Help =>
  ({ id: entry.id, from, to, fits: fitOf(entry, instrument) === 'works', ...defined({ instrument, index, setting }) })

/** The entry of the word under the cursor. */
const wordAt = (place: Place): Help | undefined => {
  const { cursor } = place
  const { tokens, end, from, to } = cursor
  const token = tokens[end]
  if (token?.kind !== 'word' || from === to || tokens[end + 1]?.text === ':') return undefined
  if (tokens[end - 1]?.text === '.') return commandAt(place, token.text)
  const entry = entryCalled(place, token.text)
  return entry && helpFor(entry, cursor, defined({ instrument: entry.live }))
}

/** A command after a dot, also one that the instrument does not have. */
const commandAt = (place: Place, name: string): Help | undefined => {
  const { kind, instrument } = receiverBefore(place, place.cursor.end - 2)
  const entry = kind === 'other' ? undefined : commandOn(name, instrument) ?? commandOn(name)
  return entry && helpFor(entry, place.cursor, defined({ instrument }))
}

/** A name of the song is explained by its instrument, also when it is a word of the language, as in `lead = fm6()`. */
const entryCalled = ({ song, cursor: { tokens, end } }: Place, name: string): Entry | undefined => {
  const word = wordCalled(name, song.kind)
  if (word !== undefined && (!song.values.has(name) || tokens[end + 1]?.text === '(')) return word
  if (!song.names.includes(name)) return song.kind === 'live' ? commandOn(name) : undefined
  const { instrument } = variableCalled(song, name, { before: end })
  return instrument === undefined ? undefined : wordCalled(instrument, 'live')
}

/** The entry that the brackets around the cursor belong to. */
const callAround = (place: Place): Help | undefined => {
  const { cursor } = place
  const token = cursor.tokens[cursor.end]
  const { owner, ...slot } = slotAround(place)
  const text = textAround(place)
  const isOnToken = cursor.from < cursor.to && token !== undefined
  const at = text ?? (isOnToken ? token : { from: cursor.position, to: cursor.position })
  return owner && helpFor(owner, at, slot)
}

/** On the name of an option, that option. */
const slotAround = (place: Place): Slot => {
  const { cursor } = place
  const { tokens, end, frame } = cursor
  const slot = slotIn(place, frame)
  if (tokens[end + 1]?.text !== ':' || frame.parent === undefined) return slot
  const { options = [], ...parent } = slotIn(place, frame.parent)
  const setting = options.find(({ name }) => name === tokens[end]?.text)
  return setting === undefined ? slot : { ...parent, setting }
}

/**
 * Explain what the cursor is on: a word, or the value or option it is in.
 *
 * @param code - The text of the song.
 * @param position - Where the cursor is, in characters from the start.
 * @returns What it is about, or `undefined` when the reference knows nothing about it. {@link entryOf} gives the entry.
 *
 * @example
 * ```ts
 * helpAt("kick('x*4').vol(.5)", 13)?.id              // → '.vol'
 * helpAt("synth('a4').cut(800)", 18)?.setting?.unit  // → 'Hz'
 * ```
 */
export const helpAt = (code: string, position: number): Help | undefined => {
  const at = Math.min(Math.max(Math.trunc(position) || 0, 0), code.length)
  const place = placeAt(code, at)
  if (place === undefined) return undefined
  return wordAt(place) ?? callAround(place)
}
