import { REFERENCE } from './generated.js'
import { namesOf } from './lookup.js'
import { MUSICIANS } from './musicians.js'
import type { Entry } from './types.js'

const wordsIn = (text: string): ReadonlyArray<string> => text.toLowerCase().match(/[\p{L}\d#]+/gu) ?? []

/** `duckWith` is found by `duck with` too. */
const partsOf = (name: string): ReadonlyArray<string> => [...new Set([name.toLowerCase(), ...wordsIn(name.replace(/([a-z])([A-Z])/g, '$1 $2'))])]

type Page = {
  readonly entry: Entry
  readonly names: ReadonlyArray<string>
  readonly others: ReadonlyArray<string>
  readonly what: ReadonlyArray<string>
  readonly more: ReadonlyArray<string>
}

const PAGES: ReadonlyArray<Page> = REFERENCE.map(entry => ({
  entry,
  names: namesOf(entry).flatMap(partsOf),
  others: (entry.others ?? []).flatMap(partsOf),
  what: wordsIn(entry.what),
  more: wordsIn(entry.more ?? ''),
}))

// ── Typing mistakes ──────────────────────────────────────────────────────────

/** In the order in which they are tried for a word with a mistake. */
const KNOWN: ReadonlyArray<string> = [...new Set([...PAGES.flatMap(({ names }) => names), ...MUSICIANS.keys(), ...PAGES.flatMap(({ what }) => what)])]

/** How many letters to add, drop, change or swap to get from one word to another. */
const distance = (from: string, to: string): number => {
  const first = Array.from({ length: to.length + 1 }, (_, column) => column)
  const { row } = Array.from(from).reduce<{ readonly before: ReadonlyArray<number>; readonly row: ReadonlyArray<number> }>(({ before, row }, letter, index) => ({
    before: row,
    row: Array.from(to).reduce<ReadonlyArray<number>>((next, other, column) => {
      const isSwap = letter === to[column - 1] && other === from[index - 1]
      return [...next, Math.min(
        (next[column] ?? 0) + 1,
        (row[column + 1] ?? 0) + 1,
        (row[column] ?? 0) + (letter === other ? 0 : 1),
        isSwap ? (before[column - 1] ?? 0) + 1 : Infinity,
      )]
    }, [index + 1]),
  }), { before: [], row: first })
  return row.at(-1) ?? 0
}

const mistakesIn = ({ length }: string): number => length < 3 ? 0 : length < 6 ? 1 : 2

/** The word that was meant. */
const corrected = (word: string): string => {
  const most = mistakesIn(word)
  if (most === 0 || KNOWN.some(known => known.startsWith(word))) return word
  const near = KNOWN.filter(({ length }) => Math.abs(length - word.length) <= most)
    .map(known => ({ known, far: distance(word, known) }))
    .filter(({ far }) => far <= most)
  return near.sort((a, b) => a.far - b.far)[0]?.known ?? word
}

// ── What was asked ───────────────────────────────────────────────────────────

const SMALL_WORDS = new Set('a an and as at be by can do for from get how i in is it its make makes making more my of on or some sound sounds that the this to want what with'.split(' '))

const LONGEST = 4

const NAMES = new Set(PAGES.flatMap(({ names }) => names))

/** Cut a question into words, and keep together what musicians say as one, such as `filter sweep`. */
const termsIn = (words: ReadonlyArray<string>): ReadonlyArray<string> => {
  if (words.length === 0) return []
  const length = Array.from({ length: LONGEST - 1 }, (_, place) => LONGEST - place).find(size => size <= words.length && MUSICIANS.has(words.slice(0, size).join(' '))) ?? 1
  return [words.slice(0, length).join(' '), ...termsIn(words.slice(length))]
}

/** `echoes` is close enough to `echo`. */
const isForm = (word: string, term: string): boolean => word.length > 3 && term.length - word.length < 4 && term.startsWith(word)

const scoreIn = (words: ReadonlyArray<string>, term: string, [same, start]: readonly [number, number]): number => {
  if (words.includes(term)) return same
  if (words.some(word => (term.length > 1 && word.startsWith(term)) || isForm(word, term))) return start
  return 0
}

const scoreOf = ({ entry, names, others, what, more }: Page, term: string): number => {
  const place = MUSICIANS.get(term)?.indexOf(entry.id) ?? -1
  return Math.max(
    names[0] === term ? 100 : scoreIn(names, term, [70, 60]),
    place === -1 ? 0 : 95 - place,
    scoreIn(others, term, [65, 50]),
    scoreIn(what, term, [30, 20]),
    scoreIn(more, term, [8, 4]),
  )
}

/** Songs without imports come first, because every word is there. */
const inOrder = (a: Entry, b: Entry): number =>
  Number(b.songs.includes('live')) - Number(a.songs.includes('live')) || b.uses - a.uses || (a.id < b.id ? -1 : 1)

/**
 * Find words of the language by their name, by another name, by what they do, or by what musicians call it.
 *
 * Small typing mistakes do not matter.
 *
 * @param text - What somebody looks for, in one word or more.
 * @returns The entries, the best first. Those that fit all words come before those that fit some. None without a word.
 *
 * @example
 * ```ts
 * search('louder')[0]?.id        // → '.vol'
 * search('filter sweep')[0]?.id  // → '.cut'
 * search('reverbb')[0]?.id       // → '.reverb'
 * ```
 */
export const search = (text: string): ReadonlyArray<Entry> => {
  const words = wordsIn(text).slice(0, 12)
  const joined = words.join('')
  const large = words.filter(word => !SMALL_WORDS.has(word))
  const isKnown = MUSICIANS.has(words.join(' ')) || large.length === 0
  // `duck with` is `duckWith`.
  const terms = NAMES.has(joined) && !isKnown ? [joined] : termsIn(isKnown ? words : large.map(corrected))
  return PAGES
    .map(page => {
      const scores = terms.map(term => scoreOf(page, term)).filter(score => score > 0)
      return { entry: page.entry, found: scores.length, score: scores.reduce((sum, score) => sum + score, 0) }
    })
    .filter(({ found }) => found > 0)
    .sort((a, b) => b.found - a.found || b.score - a.score || inOrder(a.entry, b.entry))
    .map(({ entry }) => entry)
}
