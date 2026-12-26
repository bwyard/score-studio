import { placeAt, textAround } from './complete.js'
import { markAt } from './inside-text.js'
import { defined } from './defined.js'
import { commandOn, fitOf, wordCalled } from './lookup.js'
import { receiverBefore, slotIn } from './slots.js'
import type { Fit } from './lookup.js'
import type { Place, Slot } from './slots.js'
import { isPlayed, variableCalled } from './song.js'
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
  /** Whether it does something there, does nothing, or stops the song because the instrument does not have it. */
  readonly fit: Fit
  /** Which value between the brackets the cursor is in, counted from 0. */
  readonly index?: number
  /** That value, or the option the cursor is in. */
  readonly setting?: Setting
}

const helpFor = (entry: Entry, { from, to }: Pick<Help, 'from' | 'to'>, { instrument, index, setting }: Slot): Help =>
  ({ id: entry.id, from, to, fit: fitOf(entry, instrument), ...defined({ instrument, index, setting }) })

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
  const receiver = receiverBefore(place, place.cursor.end - 2)
  const { instrument } = receiver
  const entry = !isPlayed(receiver) ? undefined : commandOn(name, instrument) ?? commandOn(name)
  return entry && helpFor(entry, place.cursor, defined({ instrument }))
}

/** A name of the song is explained by its instrument, also when it is a word of the language, as in `lead = fm6()`. */
const entryCalled = ({ song, cursor: { tokens, end } }: Place, name: string): Entry | undefined => {
  const word = wordCalled(name, song.kind)
  if (word !== undefined && (!song.values.has(name) || tokens[end + 1]?.text === '(')) return word
  if (!song.names.has(name)) return song.kind === 'live' ? commandOn(name) : undefined
  const { instrument } = variableCalled(song, name, { before: end })
  return instrument === undefined ? undefined : wordCalled(instrument, 'live')
}

/** A mark between quotes, such as `*4`. */
const markAround = (place: Place): Help | undefined => {
  const { cursor } = place
  const text = textAround(place)
  if (text === undefined) return undefined
  const { instrument, setting } = slotIn(place, cursor.frame)
  const mark = setting?.text === 'notation' || setting?.text === 'values' ? markAt(text.text, cursor.position - text.from) : undefined
  return mark && { id: mark.id, from: text.from + mark.from, to: text.from + mark.to, fit: 'works', ...defined({ instrument, setting }) }
}

/** The entry that the brackets around the cursor belong to. */
const callAround = (place: Place): Help | undefined => {
  const { cursor } = place
  const token = cursor.tokens[cursor.end]
  const { owner, ...slot } = slotIn(place, cursor.frame)
  const text = textAround(place)
  const isOnToken = cursor.from < cursor.to && token !== undefined
  const at = text ?? (isOnToken ? token : { from: cursor.position, to: cursor.position })
  return owner && helpFor(owner, at, slot)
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
  return wordAt(place) ?? markAround(place) ?? callAround(place)
}
