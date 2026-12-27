import { completionsAt, entryOf } from '@score/reference'
import type { Entry, SongKind } from '@score/reference'
import type { Insertion } from '../editor/help.js'

/** Code that ends where a word can stand, for each sort of place. */
const PLACES: Readonly<Record<SongKind, ReadonlyArray<string>>> = {
  live: ['', 'a = ', "synth('a4').cut(", "kick('x').every(4, "],
  imports: ["import { Song } from '@score/dsl'\nconst part = "],
}

/**
 * How a word is written, with the cursor between its brackets.
 *
 * @param entry - The word.
 * @param song - The kind of song it goes into.
 * @returns What to insert, or `undefined` for something that only stands between quotes.
 */
export const wordFor = (entry: Entry, song: SongKind): Insertion | undefined => {
  const isCommand = entry.kind === 'command'
  const places = isCommand ? [`${entry.on?.[0] ?? 'kick'}('x').`] : PLACES[song]
  const found = places.flatMap(code => completionsAt(code, code.length)).find(({ id, label }) => id === entry.id && label === entry.name)
  if (found === undefined) return undefined
  const { insert, cursor, importFrom } = found
  return {
    text: isCommand ? `.${insert}` : insert,
    cursor: isCommand ? cursor + 1 : cursor,
    imports: importFrom === undefined ? [] : [[entry.name, importFrom]],
  }
}

const CALLS = /(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g

/** One that shows a result is there to read, and is no part of a song. */
const isToRead = (example: string): boolean => example.includes('// →')

/**
 * An example as a line of the song.
 *
 * @param example - The code.
 * @param song - The kind of song it goes into.
 * @returns What to insert, or `undefined` when that song would not know its words.
 */
export const exampleFor = (example: string, song: SongKind): Insertion | undefined => {
  const words = [...new Set(Array.from(example.matchAll(CALLS), ([, name = '']) => name))].map(name => entryOf(name))
  const isKnown = words.every(entry => entry?.songs.includes(song) === true)
  if (isToRead(example) || !isKnown) return undefined
  return { text: example, isLine: true, imports: song === 'live' ? [] : words.flatMap(entry => entry?.from === undefined ? [] : [[entry.name, entry.from]]) }
}
