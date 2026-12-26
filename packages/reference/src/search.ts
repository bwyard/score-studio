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
const KNOWN: ReadonlyArray<string> = [...new Set([...PAGES.flatMap(({ names }) => names), ...[...MUSICIANS.keys()].flatMap(wordsIn), ...PAGES.flatMap(({ what }) => what)])]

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

/** `snair` sounds like `snare`, because only vowels differ. */
const soundOf = (word: string): string => word.slice(0, 1) + word.slice(1).replace(/[aeiouy]/g, '')

/** Whether a word can be a mistake for another. People get the first letter right, unless little else is wrong, as in `krash`. */
const isNear = (word: string, known: string, far: number): boolean => {
  if (word[0] !== known[0]) return far === 1 && word.length > 4
  return far <= mistakesIn(word) || (far === 2 && word.length > 4 && soundOf(word) === soundOf(known))
}

/** Words of music programs that the language has nothing for. They are no mistakes. */
const NOT_HERE = new Set(['midi', 'save', 'choir', 'vocal', 'vocals', 'plugin', 'vst', 'undo', 'record', 'export'])

/** The word that was meant. */
const corrected = (word: string): string => {
  if (word.length < 3 || NOT_HERE.has(word) || KNOWN.some(known => known.startsWith(word))) return word
  const near = KNOWN.filter(({ length }) => Math.abs(length - word.length) <= 2)
    .map(known => ({ known, far: distance(word, known) }))
    .filter(({ known, far }) => isNear(word, known, far))
  return near.sort((a, b) => a.far - b.far)[0]?.known ?? word
}

// ── What was asked ───────────────────────────────────────────────────────────

const SMALL_WORDS = new Set('a an and as at be by can do for from get how i in is it its make makes making more my of on or some sound sounds that the this to want what with'.split(' '))

/** Words that say little about what is looked for when there are others. */
const COMMON_WORDS = new Set('all bar bars beat beats change down give go great have need note notes one open part play please put section set slowly song step steps the track tracks turn up use'.split(' '))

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
  const known = MUSICIANS.get(term)
  const place = known?.indexOf(entry.id) ?? -1
  // What musicians mean most by a word comes before what is called that.
  if (place !== -1) return 95 - 5 * place
  return Math.max(
    names[0] === term ? (known === undefined ? 100 : 94) : scoreIn(names, term, [70, 60]),
    scoreIn(others, term, [65, 50]),
    scoreIn(what, term, [30, 20]),
    scoreIn(more, term, [8, 4]),
  )
}

/** What a question is about: more what musicians say as one, less a common word, and less an instrument that something is done to. */
const weightOf = (term: string, terms: ReadonlyArray<string>): number => {
  if (terms.length === 1) return 1
  if (term.includes(' ')) return 2
  if (COMMON_WORDS.has(term) || (/^\d+$/.test(term) && !MUSICIANS.has(term))) return 0.2
  return INSTRUMENTS.has(term) && terms.some(other => !INSTRUMENTS.has(other) && !COMMON_WORDS.has(other)) ? 0.5 : 1
}

const INSTRUMENTS = new Set(REFERENCE.filter(({ kind }) => kind === 'instrument').map(({ name }) => name.toLowerCase()))

/** Songs without imports come first, because every word is there. */
const inOrder = (a: Entry, b: Entry): number =>
  Number(b.songs.includes('live')) - Number(a.songs.includes('live')) || b.uses - a.uses || (a.id < b.id ? -1 : 1)

/**
 * Find words of the language by their name, by another name, by what they do, or by what musicians call it.
 *
 * Small typing mistakes do not matter.
 *
 * @param text - What somebody looks for, in one word or more.
 * @returns The entries, the best first. Common words such as `change` count less than others. None without a word.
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
  const weights = terms.map(term => weightOf(term, terms))
  return PAGES
    .map(page => {
      const scores = terms.map((term, index) => (weights[index] ?? 1) * scoreOf(page, term)).filter(score => score > 0)
      return { entry: page.entry, score: scores.reduce((sum, score) => sum + score, 0) }
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || inOrder(a.entry, b.entry))
    .map(({ entry }) => entry)
}
