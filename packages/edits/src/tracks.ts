import { LIVE_INSTRUMENTS } from '@score/dsl'
import { familyOf } from '@score/instruments'
import type { Family } from '@score/instruments'
import { REFERENCE, tokensOf } from '@score/reference'
import type { TextChange } from './chain.js'

/** An instrument that a live song can have. */
export type Instrument = { readonly word: string; readonly about: string; readonly family: Family }

/** These need something that only the person knows: a file, notes, or other tracks. */
const NEEDS_MORE = new Set(['sample', 'arp', 'bus'])

type Maker = { readonly about: string; readonly make: () => { readonly instrumentType: string } }

/** The instruments that can be added with one click, as the language lists them. */
export const ADDABLE: ReadonlyArray<Instrument> = Object.entries(LIVE_INSTRUMENTS as unknown as Readonly<Record<string, Maker>>)
  .filter(([word]) => !NEEDS_MORE.has(word))
  .map(([word, { about, make }]) => ({ word, about, family: familyOf(make().instrumentType) }))

const DRUMS: ReadonlySet<string> = new Set(REFERENCE.filter(({ plays }) => plays === 'hits').map(({ name, live }) => live ?? name))

/** A drum starts empty, to click in its steps. Anything else starts on a C, so that it can be heard. */
const playedBy = ({ word, family }: Instrument): string => {
  if (DRUMS.has(word)) return '~ ~ ~ ~'
  return family === 'bass' ? 'c2' : 'c4'
}

/**
 * Add a track to a live song, below everything that plays.
 *
 * @param code - The text of the song.
 * @param word - The instrument, by its name in a live song.
 * @returns What to change in the text. Nothing for an instrument that cannot be added like this.
 *
 * @example
 * ```ts
 * addTrack("kick('x*4')\n", 'hat') // → [{ from: 11, to: 11, insert: "\nhat('~ ~ ~ ~')" }]
 * ```
 */
export const addTrack = (code: string, word: string): ReadonlyArray<TextChange> => {
  const instrument = ADDABLE.find(one => one.word === word)
  if (instrument === undefined) return []
  const text = `${word}('${playedBy(instrument)}')`
  const last = tokensOf(code).findLast(({ kind }) => kind !== 'comment')
  if (last === undefined) return [{ from: code.length, to: code.length, insert: `${code === '' || code.endsWith('\n') ? '' : '\n'}${text}\n` }]
  // A comment at the end of the line stays with its line.
  const line = code.indexOf('\n', last.to)
  const at = line === -1 ? code.length : line
  return [{ from: at, to: at, insert: `\n${text}` }]
}
