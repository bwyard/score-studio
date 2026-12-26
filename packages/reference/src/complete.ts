import { commandCandidates, RANK, textCandidate } from './candidates.js'
import type { Candidate, CompletionKind } from './candidates.js'
import { cursorAt } from './cursor.js'
import { defined } from './defined.js'
import type { Cursor, Frame } from './cursor.js'
import { piecesOf } from './inside-text.js'
import type { Piece, Text } from './inside-text.js'
import { COMMANDS } from './lookup.js'
import type { Fit } from './lookup.js'
import { missingAfter } from './missing.js'
import { isInFunction, keysIn, receiverBefore, slotIn } from './slots.js'
import type { Place } from './slots.js'
import { isPlayed, readSong } from './song.js'
import type { Song } from './song.js'
import { isInside, tokensOf } from './tokens.js'
import type { Token } from './tokens.js'
import { importsFrom, linesFor, optionsFor, PACKAGES, valuesFor } from './values.js'

/** Something to type at the cursor. Every completion of one answer has the same `from` and `to`. */
export type Completion = {
  /** What to show. It can be a piece of `insert`, as `*2` behind `x`. */
  readonly label: string
  /** What to put in the place of the code from `from` to `to`. */
  readonly insert: string
  readonly from: number
  readonly to: number
  /** Where the cursor goes, counted from the start of `insert`. */
  readonly cursor: number
  readonly kind: CompletionKind
  /** One line about it. */
  readonly detail: string
  /** The entry of the reference it is explained in. Empty for a name of the song. */
  readonly id: string
  /** `silent` when it does nothing here and `missing` when it stops the song, which `detail` then explains. */
  readonly fit: Fit
  /** The package that a song with imports has to import it from first. Absent when it has done so. */
  readonly importFrom?: string
}

/** Candidates, and the piece of code they replace. */
type Found = { readonly from: number; readonly to: number; readonly typed: string; readonly candidates: ReadonlyArray<Candidate> }

// ── Where the cursor is ───────────────────────────────────────────────────────

/** Read a song up to a place, or nothing when the place is in a comment. */
export const placeAt = (code: string, position: number): Place | undefined => {
  const { comments, song } = readCode(code)
  if (comments.some(token => isInside(token, position))) return undefined
  return { song, cursor: cursorAt(code, song.tokens, position) }
}

type Read = { readonly code: string; readonly comments: ReadonlyArray<Token>; readonly song: Song }

const readNew = (code: string): Read => {
  const all = tokensOf(code)
  return { code, comments: all.filter(({ kind }) => kind === 'comment'), song: readSong(all.filter(({ kind }) => kind !== 'comment')) }
}

/**
 * The last song. An editor asks for completions and for help at the same moment. It is no `Map`, because an emptied one
 * holds on to the songs before for a while, and collecting them took longer than reading a song.
 */
const last: { read: Read } = { read: readNew('') }

const readCode = (code: string): Read => {
  if (last.read.code !== code) last.read = readNew(code)
  return last.read
}

/** The text around the cursor. */
export const textAround = ({ cursor: { tokens, end, position } }: Place): Token | undefined => {
  const token = tokens[end]
  return token?.kind === 'text' && isInside(token, position) ? token : undefined
}

const VALUE_WORDS = new Set(['return', 'default', 'typeof', 'await', 'in', 'of', 'case', 'else', 'void'])
const NAMING_WORDS = new Set(['const', 'let', 'var', 'function', 'import', 'class', 'new'])

const previousOf = ({ tokens, start, end }: Cursor): Token | undefined => end > start ? tokens[end - 1] : undefined

/** The first piece of code after what a completion replaces. */
const nextOf = ({ tokens, end, from, to }: Cursor): Token | undefined => tokens[to > from ? end + 1 : end]

const isOnNewLine = ({ code, from }: Cursor, previous: Token): boolean => code.slice(previous.to, from).includes('\n')

type BraceKind = 'block' | 'object' | 'import' | 'names'

/** What a `{` opens, by what stands before it. Behind anything else it opens a block. */
const BRACES: ReadonlyMap<string, BraceKind> = new Map([
  ...['import', 'export'].map(word => [word, 'import'] as const),
  ...['const', 'let', 'var'].map(word => [word, 'names'] as const),
  ...['return', 'default', '(', '[', ',', ':', '=', '?'].map(word => [word, 'object'] as const),
])

const braceKind = ({ tokens }: Cursor, { open }: Frame): BraceKind => BRACES.get(tokens[open - 1]?.text ?? '') ?? 'block'

const frameKind = (cursor: Cursor): BraceKind | 'call' | 'line' => {
  const { frame, tokens } = cursor
  if (frame.open === -1) return 'line'
  return tokens[frame.open]?.text === '{' ? braceKind(cursor, frame) : 'call'
}

const INSIDE_A_BLOCK: ReadonlyArray<string> = ['line', 'block']

type Where = 'line' | 'value' | 'member' | 'key' | 'import' | 'nothing'

const INSIDE: Readonly<Record<ReturnType<typeof frameKind>, Where>> = { line: 'value', block: 'line', call: 'value', object: 'key', import: 'import', names: 'nothing' }

/** No function takes more values than fit in this many pieces of code. */
const MOST_AHEAD = 100

/** The bracket that closes the ones around the cursor, or -2. */
const closingOf = ({ tokens, end }: Cursor): number => {
  const depths = new Array<number>()
  const place = tokens.slice(end, end + MOST_AHEAD).findIndex(({ kind, text }) => {
    const depth = depths.at(-1) ?? 0
    const change = '([{'.includes(text) ? 1 : ')]}'.includes(text) ? -1 : 0
    if (kind === 'mark') depths.push(depth + change)
    return depths.at(-1) === -1
  })
  return place === -1 ? -2 : end + place
}

/** Names in `function (…)` and `(…) =>` are new, so nothing can be offered. */
const isNaming = (cursor: Cursor): boolean => {
  const { tokens, frame: { open } } = cursor
  return tokens[closingOf(cursor) + 1]?.text === '=>' || tokens.slice(Math.max(0, open - 2), Math.max(0, open)).some(({ text }) => text === 'function' || text === 'catch')
}

const whereAfterMark = (cursor: Cursor, { text }: Token): Where => {
  const kind = frameKind(cursor)
  if (text === '.') return 'member'
  if (text === ';') return 'line'
  if ('({[,'.includes(text)) return kind === 'call' && isNaming(cursor) ? 'nothing' : INSIDE[kind]
  if (')]}'.includes(text)) return 'nothing'
  return 'value'
}

const whereIs = (cursor: Cursor): Where => {
  const previous = previousOf(cursor)
  if (previous === undefined) return 'line'
  if (previous.kind === 'word' && VALUE_WORDS.has(previous.text)) return 'value'
  const where = previous.kind === 'mark' ? whereAfterMark(cursor, previous) : 'nothing'
  return where === 'nothing' && isNewStatement(cursor, previous) ? 'line' : where
}

/** Without a comma or an operator, a new line begins a new statement. */
const isNewStatement = (cursor: Cursor, previous: Token): boolean =>
  INSIDE_A_BLOCK.includes(frameKind(cursor)) && isOnNewLine(cursor, previous) && !NAMING_WORDS.has(previous.text)

// ── What fits there ──────────────────────────────────────────────────────────

const membersFor = (place: Place): ReadonlyArray<Candidate> => {
  const { cursor } = place
  const receiver = receiverBefore(place, cursor.end - 2)
  if (!isPlayed(receiver)) return []
  const isCalled = nextOf(cursor)?.text === '('
  const own = COMMANDS.filter(([, { on }]) => receiver.instrument !== undefined && on?.includes(receiver.instrument)).map(([name]) => name)
  const isReplaced = (name: string, on: ReadonlyArray<string> | undefined): boolean => own.includes(name) && !on?.includes(receiver.instrument ?? '')
  return COMMANDS.filter(([name, entry]) => entry.name === name && !isReplaced(name, entry.on)).flatMap(([, entry]) => commandCandidates(entry, receiver.instrument, isCalled))
}

const NUMBER_AFTER_MINUS = /^\d/

/** After a minus, only the size of a number is missing, or a name that stands for one. */
const afterMinus = (candidates: ReadonlyArray<Candidate>): ReadonlyArray<Candidate> => candidates.flatMap(candidate => {
  if (candidate.kind !== 'value') return candidate.kind === 'name' ? [candidate] : []
  const size = candidate.insert.slice(1)
  return candidate.insert.startsWith('-') && NUMBER_AFTER_MINUS.test(size) ? [{ ...candidate, label: size, insert: size, cursor: size.length }] : []
})

const packageAfter = ({ cursor: { tokens, end } }: Place): string | undefined => {
  const from = tokens.findIndex(({ text }, index) => index >= end && text === 'from')
  const name = from === -1 || from > end + 200 ? undefined : tokens[from + 1]
  return name?.kind === 'text' ? name.text.slice(1, -1) : undefined
}

const FINDERS: Readonly<Record<Where, (place: Place) => ReadonlyArray<Candidate>>> = {
  nothing: () => [],
  line: linesFor,
  member: membersFor,
  value: place => {
    const { cursor } = place
    const found = valuesFor(place, isInFunction(place) ? {} : slotIn(place, cursor.frame))
    return previousOf(cursor)?.text === '-' ? afterMinus(found) : found
  },
  key: place => {
    const { cursor } = place
    const { frame } = cursor
    const slot = frame.parent === undefined ? {} : slotIn(place, frame.parent)
    return optionsFor(slot, keysIn(place, frame), nextOf(cursor)?.text === ':')
  },
  import: place => importsFrom(packageAfter(place), new Set([...place.song.names].filter(name => name !== place.cursor.tokens[place.cursor.end]?.text))),
}

/** Words of JavaScript with brackets, which are no function to replace. */
const STATEMENTS = new Set(['if', 'for', 'while', 'switch', 'with', 'catch', 'function'])

/** Whether something follows that a new value would run into, as in `|'x*4'`. */
const isBlocked = (cursor: Cursor): boolean => {
  const next = nextOf(cursor)
  if (next === undefined || cursor.code.slice(cursor.to, next.from).includes('\n')) return false
  // Before `=` and `=>` stands a new name.
  if (next.kind !== 'mark' || ['=', '=>', '[', '{'].includes(next.text)) return true
  return next.text === '(' && (cursor.from === cursor.to || STATEMENTS.has(cursor.tokens[cursor.end]?.text ?? ''))
}

const packages = ({ before, after }: Text): Piece => ({
  back: before.length, ahead: after.length, candidates: PACKAGES.map(name => textCandidate(name, { id: '', rank: RANK.best, detail: 'A package of Score.' })),
})

const QUOTED = /^(['"`])((?:[^\\]|\\[\s\S]?)*?)(['"`]?)$/

const inText = (place: Place, token: Token): ReadonlyArray<Found> => {
  const { cursor } = place
  const { position } = cursor
  const [, quote = '', inside = '', closing = ''] = QUOTED.exec(token.text) ?? []
  const place_ = position - token.from - 1
  if (inside.includes('${')) return []
  const text = { before: inside.slice(0, place_), after: inside.slice(place_) }
  const slot = slotIn(place, cursor.frame)
  const pieces = previousOf(cursor)?.text === 'from' ? [packages(text)] : piecesOf(place, slot, text)
  const { after, back: fromEnd } = missingAfter(place, slot, quote)
  return pieces.map(({ back, ahead, candidates }) => {
    const found = { from: position - back, typed: text.before.slice(text.before.length - back) }
    if (after === '' || ahead < text.after.length) return { ...found, to: position + ahead, candidates }
    return { ...found, to: position + ahead + closing.length, candidates: candidates.map(candidate => {
      const insert = `${candidate.insert}${quote}${after}`
      return { ...candidate, insert, cursor: insert.length - fromEnd }
    }) }
  })
}

const inCode = (place: Place): ReadonlyArray<Found> => {
  const { cursor } = place
  if (isBlocked(cursor)) return []
  return [{ from: cursor.from, to: cursor.to, typed: cursor.typed, candidates: FINDERS[whereIs(cursor)](place) }]
}

// ── Choosing and ordering ─────────────────────────────────────────────────────

type Ranked = { readonly candidate: Candidate; readonly completion: Completion; readonly isSame: boolean; readonly isStart: boolean }

/** A candidate that is there already. With the cursor behind it, choosing it would change nothing. */
const isThere = (position: number, { from, to }: Found, { insert, kind }: Candidate, code: string): boolean => {
  const there = code.slice(from, to)
  return position === to && (insert === there || (kind !== 'name' && there !== '' && Number(insert) === Number(there)))
}

const ranked = ({ code, position }: Cursor) => (found: Found): ReadonlyArray<Ranked> => {
  const { from, to, typed, candidates } = found
  // `.5` is `0.5`.
  const wanted = typed.toLowerCase().replace(/^(-?)\.(?=\d)/, '$10.')
  return candidates.filter(candidate => !isThere(position, found, candidate, code)).flatMap(candidate => {
    const { label, insert, cursor = insert.length, kind, detail, id, fit, importFrom } = candidate
    // Text can be found without its quote.
    const at = label.toLowerCase().replace(/^'(?!')/, wanted.startsWith("'") ? "'" : '').indexOf(wanted)
    // One letter in the middle of a word is no reason to offer it.
    if (at === -1 || (at > 0 && (wanted.length < 2 || kind === 'text' || kind === 'value'))) return []
    return [{ candidate, isSame: at === 0 && label.length === wanted.length, isStart: at === 0, completion: { label, insert, from, to, cursor, kind, detail, id, fit, ...defined({ importFrom }) } }]
  })
}

const byUse = (a: Ranked, b: Ranked): number =>
  Number(b.isSame) - Number(a.isSame)
  || a.candidate.rank - b.candidate.rank
  || Number(b.isStart) - Number(a.isStart)
  || b.candidate.uses - a.candidate.uses
  || (a.completion.label < b.completion.label ? -1 : 1)

/** Editors replace one piece of code for a whole list, so all get the widest one, with the code around their own written out. */
const inOnePiece = (code: string, completions: ReadonlyArray<Completion>): ReadonlyArray<Completion> => {
  const from = Math.min(...completions.map(completion => completion.from))
  const to = Math.max(...completions.map(completion => completion.to))
  return completions.map(completion => {
    const before = code.slice(from, completion.from)
    return { ...completion, from, to, insert: `${before}${completion.insert}${code.slice(completion.to, to)}`, cursor: before.length + completion.cursor }
  })
}

/**
 * Offer what fits at the cursor.
 *
 * It reads any text, also half a line that does not parse yet, and never throws. What works here comes first, then what
 * the examples use most, then the alphabet. What is there already is left out. In a comment or ordinary text there is nothing to offer.
 *
 * @param code - The text of the song.
 * @param position - Where the cursor is, in characters from the start.
 * @returns What to type, the most useful first.
 *
 * @example
 * ```ts
 * completionsAt("kick('x*4').cru", 15).map(({ label }) => label)  // → ['crunch', 'crush']
 * completionsAt("bass('a2').set({ wave: '", 24)[0]?.insert        // → 'sawtooth'
 * ```
 */
export const completionsAt = (code: string, position: number): ReadonlyArray<Completion> => {
  const at = Math.min(Math.max(Math.trunc(position) || 0, 0), code.length)
  const place = placeAt(code, at)
  if (place === undefined) return []
  const text = textAround(place)
  const found = (text === undefined ? inCode(place) : inText(place, text)).flatMap(ranked(place.cursor)).sort(byUse)
  const labels = new Set<string>()
  return inOnePiece(code, found.filter(({ completion: { label } }) => labels.has(label) ? false : labels.add(label)).map(({ completion }) => completion))
}
