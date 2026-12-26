import { commandOn, wordCalled } from './lookup.js'
import type { Token } from './tokens.js'
import type { Entry, SongKind } from './types.js'

/** What a song has written so far. */
export type Song = {
  readonly kind: SongKind
  readonly tokens: ReadonlyArray<Token>
  /** For each name, the tokens where what it holds begins. */
  readonly values: ReadonlyMap<string, ReadonlyArray<number>>
  /** Every name it made or imported, in order. */
  readonly names: ReadonlySet<string>
  /** The names it imported. */
  readonly imported: ReadonlySet<string>
  /** Every word it uses. */
  readonly used: ReadonlySet<string>
}

const isWord = (token: Token | undefined, text?: string): token is Token =>
  token?.kind === 'word' && (text === undefined || token.text === text)

const isMark = (token: Token | undefined, text: string): boolean => token?.kind === 'mark' && token.text === text

const DECLARING = new Set(['const', 'let', 'var', 'function'])
const NOT_NAMES = new Set(['import', 'export', 'from', 'as', 'default', ...DECLARING])

/** A live song is one without `import` and `export`, as in `readSongFile`. `import(` and `import.meta` are values. */
const isModuleLine = (tokens: ReadonlyArray<Token>, index: number): boolean =>
  (isWord(tokens[index], 'import') || isWord(tokens[index], 'export')) && (index === 0 || tokens[index].isFirst || isMark(tokens[index - 1], ';')) && !['(', '.', '=', ':'].includes(tokens[index + 1]?.text ?? '')

/** The names between the brackets of `import { … } from`. What stands before `as` is not the name here. */
const importedIn = (tokens: ReadonlyArray<Token>): ReadonlyArray<string> =>
  tokens.flatMap((token, index) => {
    if (!isWord(token, 'import') || !isMark(tokens[index + 1], '{')) return []
    const inside = tokens.slice(index + 2, index + 202)
    const end = inside.findIndex(({ text }) => text === '}' || text === 'from')
    return inside.slice(0, end === -1 ? 0 : end).filter((one, place, all) => isWord(one) && !NOT_NAMES.has(one.text) && !isWord(all[place + 1], 'as')).map(({ text }) => text)
  })

/** The list for a name, which is made when there is none. A new list for each place would take minutes in a long song. */
const placesOf = (values: Map<string, number[]>, name: string): number[] => {
  const places = values.get(name) ?? []
  values.set(name, places)
  return places
}

/** A dot on the line above is one that waits for its command. */
const isAssigned = (tokens: ReadonlyArray<Token>, index: number): boolean =>
  isWord(tokens[index]) && isMark(tokens[index + 1], '=') && !isMark(tokens[index + 2], '=') && (tokens[index].isFirst || !isMark(tokens[index - 1], '.'))

/**
 * Read which names a song has.
 *
 * @param tokens - Its code in pieces, without comments.
 * @returns What it has. A song with `import` or `export` at the start of a line is one with imports.
 */
export const readSong = (tokens: ReadonlyArray<Token>): Song => {
  const values = new Map<string, number[]>()
  const isModule = tokens.some((_, index) => isModuleLine(tokens, index))
  const imported = new Set(isModule ? importedIn(tokens) : [])
  const names = new Set(imported)
  const used = new Set<string>()
  tokens.forEach((token, index) => {
    if (token.kind !== 'word') return
    used.add(token.text)
    const isGiven = isAssigned(tokens, index)
    if (isGiven) placesOf(values, token.text).push(index + 2)
    // It is its own value.
    if (isWord(tokens[index - 1], 'function')) placesOf(values, token.text).push(index - 1)
    if (isGiven || (DECLARING.has(tokens[index - 1]?.text ?? '') && !NOT_NAMES.has(token.text))) names.add(token.text)
  })
  return {
    kind: isModule ? 'imports' : 'live',
    tokens, values, names, imported, used,
  }
}

/**
 * What a dot comes after: a part, for which the instrument can be unknown, commands without an instrument, a function, or
 * anything else. The last two have no commands.
 */
export type Receiver = { readonly kind: 'part' | 'sound' | 'function' | 'other'; readonly instrument?: string }

/** Whether it has commands. */
export const isPlayed = ({ kind }: Receiver): boolean => kind === 'part' || kind === 'sound'

const OTHER: Receiver = { kind: 'other' }
const PART: Receiver = { kind: 'part' }

const partOf = (instrument: string | undefined): Receiver => instrument === undefined ? PART : { kind: 'part', instrument }

/** Functions that make a part, or a function that makes one. */
export const PART_MAKERS: ReadonlySet<string> = new Set(['createPart', 'defineInstrument', 'extendPart'])

/** A command without an instrument. The lines `mute` and `solo` are commands too. */
const isSound = ({ kind }: Song, name: string, entry: Entry | undefined): boolean =>
  entry === undefined ? kind === 'live' && commandOn(name)?.places.includes('change') === true : name === 'mute' || name === 'solo'

/** `Synth` plays another instrument of a live song for each wave, and all of them have the same commands. */
const madeBy = (song: Song, name: string): Receiver => {
  const entry = wordCalled(name, song.kind)
  if (entry?.kind === 'instrument') return partOf(entry.live)
  // A function that the song made itself can give a part.
  if (PART_MAKERS.has(name) || (entry === undefined && song.names.has(name))) return PART
  return isSound(song, name, entry) ? { kind: 'sound' } : OTHER
}

/** No function takes more values than fit in this many pieces of code. */
const LONGEST_BRACKETS = 100

/** Whether `p => …`, `(p) => …` or `function` starts at a token. */
const isFunctionAt = ({ tokens }: Song, first: number): boolean => {
  if (isWord(tokens[first], 'function') || isMark(tokens[first + 1], '=>')) return true
  const end = isMark(tokens[first], '(') ? tokens.slice(first, first + LONGEST_BRACKETS).findIndex(token => isMark(token, ')')) : -1
  return end !== -1 && isMark(tokens[first + end + 1], '=>')
}

/** What an expression is, by the word it starts with. */
export const receiverFrom = (song: Song, first: number, seen: ReadonlyArray<string> = []): Receiver => {
  const token = song.tokens[first]
  if (isFunctionAt(song, first)) return { kind: 'function' }
  if (!isWord(token)) return OTHER
  if (isMark(song.tokens[first + 1], '(')) return madeBy(song, token.text)
  return variableCalled(song, token.text, { before: first, seen })
}

/** How many variables can stand for another. */
const MOST_STEPS = 20

/** How many of some ascending places come before another. */
const countBefore = (places: ReadonlyArray<number>, before: number, from = 0, to = places.length): number => {
  if (from >= to) return from
  const middle = Math.floor((from + to) / 2)
  return (places[middle] ?? 0) < before ? countBefore(places, before, middle + 1, to) : countBefore(places, before, from, middle)
}

/** What a variable holds: what it was given last before a place, or else first after it. */
export const variableCalled = (song: Song, name: string, { before, seen = [] }: { readonly before: number; readonly seen?: ReadonlyArray<string> }): Receiver => {
  const places = song.values.get(name) ?? []
  const place = places[countBefore(places, before) - 1] ?? places[0]
  if (place === undefined || seen.includes(name) || seen.length > MOST_STEPS) return OTHER
  return receiverFrom(song, place, [...seen, name])
}

/** A track, by the name that other tracks can use. */
export type Track = { readonly name: string; readonly instrument?: string }

const NAME = /^[\w-]+$/

const givenName = (tokens: ReadonlyArray<Token>, index: number): string | undefined => {
  const isNaming = isWord(tokens[index], 'name') && isMark(tokens[index - 1], '.') && isMark(tokens[index + 1], '(') && tokens[index + 2]?.kind === 'text'
  const name = isNaming ? tokens[index + 2]?.text.slice(1, -1) : undefined
  return name !== undefined && NAME.test(name) ? name : undefined
}

const trackAt = (song: Song, index: number): Track | undefined => {
  const { tokens } = song
  const token = tokens[index]
  const name = givenName(tokens, index)
  if (name !== undefined) return { name }
  if (token === undefined || song.kind === 'imports') return undefined
  const isNamed = isAssigned(tokens, index)
  const made = isNamed ? receiverFrom(song, index + 2) : token.isFirst && isMark(tokens[index + 1], '(') ? madeBy(song, token.text) : OTHER
  if (made.kind !== 'part') return undefined
  return { name: token.text, ...(made.instrument === undefined ? {} : { instrument: made.instrument }) }
}

/** The tracks of a song, in order and once each. */
export const tracksOf = (song: Song): ReadonlyArray<Track> => {
  const tracks = new Map<string, Track>()
  song.tokens.forEach(({ kind }, index) => {
    const track = kind === 'word' ? trackAt(song, index) : undefined
    if (track !== undefined && !tracks.has(track.name)) tracks.set(track.name, track)
  })
  return [...tracks.values()]
}
