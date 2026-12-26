import { commandOn, wordCalled } from './lookup.js'
import type { Token } from './tokens.js'
import type { Entry, SongKind } from './types.js'

/** What a song has written so far. */
export type Song = {
  readonly kind: SongKind
  readonly tokens: ReadonlyArray<Token>
  /** For each name, the tokens after its `=`. */
  readonly values: ReadonlyMap<string, ReadonlyArray<number>>
  /** Every name it made or imported, in order. */
  readonly names: ReadonlyArray<string>
  /** Every word it uses. */
  readonly used: ReadonlySet<string>
}

const isWord = (token: Token | undefined, text?: string): token is Token =>
  token?.kind === 'word' && (text === undefined || token.text === text)

const isMark = (token: Token | undefined, text: string): boolean => token?.kind === 'mark' && token.text === text

const DECLARING = new Set(['const', 'let', 'var', 'function'])
const MODULE_WORDS = new Set(['import', 'export', ...DECLARING])
const NOT_NAMES = new Set(['import', 'export', 'from', 'as', 'default', ...DECLARING])

/** The names between the brackets of `import { … } from`. */
const importedIn = (tokens: ReadonlyArray<Token>): ReadonlyArray<string> =>
  tokens.flatMap((token, index) => {
    if (!isWord(token, 'import') || !isMark(tokens[index + 1], '{')) return []
    const inside = tokens.slice(index + 2, index + 202)
    const end = inside.findIndex(({ text }) => text === '}' || text === 'from')
    return inside.slice(0, end === -1 ? 0 : end).filter(one => isWord(one) && !NOT_NAMES.has(one.text)).map(({ text }) => text)
  })

/** A dot on the line above is one that waits for its command. */
const isAssigned = (tokens: ReadonlyArray<Token>, index: number): boolean =>
  isWord(tokens[index]) && isMark(tokens[index + 1], '=') && !isMark(tokens[index + 2], '=') && (tokens[index].isFirst || !isMark(tokens[index - 1], '.'))

/**
 * Read which names a song has.
 *
 * @param tokens - Its code in pieces, without comments.
 * @returns What it has. A song with `import`, `export` or `const` at the start of a line is one with imports, because a
 * live song has none of them.
 */
export const readSong = (tokens: ReadonlyArray<Token>): Song => {
  const values = new Map<string, ReadonlyArray<number>>()
  const isModule = tokens.some(token => token.isFirst && isWord(token) && MODULE_WORDS.has(token.text))
  const names = new Set(isModule ? importedIn(tokens) : [])
  const used = new Set<string>()
  tokens.forEach((token, index) => {
    if (token.kind !== 'word') return
    used.add(token.text)
    const isGiven = isAssigned(tokens, index)
    if (isGiven) values.set(token.text, [...(values.get(token.text) ?? []), index + 2])
    if (isGiven || (DECLARING.has(tokens[index - 1]?.text ?? '') && !NOT_NAMES.has(token.text))) names.add(token.text)
  })
  return {
    kind: isModule ? 'imports' : 'live',
    tokens, values, names: [...names], used,
  }
}

/**
 * What a dot comes after: a part, for which the instrument can be unknown, commands without an instrument, or anything
 * else, which has no commands.
 */
export type Receiver = { readonly kind: 'part' | 'sound' | 'other'; readonly instrument?: string }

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
  if (PART_MAKERS.has(name) || (entry === undefined && song.names.includes(name))) return PART
  return isSound(song, name, entry) ? { kind: 'sound' } : OTHER
}

/** What an expression is, by the word it starts with. */
export const receiverFrom = (song: Song, first: number, seen: ReadonlyArray<string> = []): Receiver => {
  const token = song.tokens[first]
  if (!isWord(token)) return OTHER
  if (isMark(song.tokens[first + 1], '(')) return madeBy(song, token.text)
  return variableCalled(song, token.text, { before: first, seen })
}

/** How many variables can stand for another. */
const MOST_STEPS = 20

/** What a variable holds: what it was given last before a place, or else first after it. */
export const variableCalled = (song: Song, name: string, { before, seen = [] }: { readonly before: number; readonly seen?: ReadonlyArray<string> }): Receiver => {
  const places = song.values.get(name) ?? []
  const place = places.filter(index => index < before).at(-1) ?? places[0]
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
