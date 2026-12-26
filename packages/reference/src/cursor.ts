import { isInside } from './tokens.js'
import type { Token } from './tokens.js'

/** An open bracket around the cursor. The outermost one is the line itself, which has no bracket. */
export type Frame = {
  /** The token that opens it, or -1. */
  readonly open: number
  readonly parent?: Frame
  /** How many brackets are open around it. */
  readonly depth: number
  /** How many commas come before the cursor. */
  readonly commas: number
  /** The first token after the last comma. */
  readonly segment: number
}

/** Where the cursor is. */
export type Cursor = {
  readonly code: string
  readonly tokens: ReadonlyArray<Token>
  readonly position: number
  /** The first token of the statement around the cursor. */
  readonly start: number
  /** The first token that is not wholly before the cursor. */
  readonly end: number
  readonly frame: Frame
  /** For each closing bracket of the statement, the one that opens it. */
  readonly opened: ReadonlyMap<number, number>
  /** For the last token of each expression such as `lead.vol(.5)`, the word it starts with. */
  readonly roots: ReadonlyMap<number, number>
  /** The word or number under the cursor, which a completion replaces. */
  readonly from: number
  readonly to: number
  readonly typed: string
}

const OPENING: ReadonlyMap<string, string> = new Map([[')', '('], [']', '['], ['}', '{']])

const frameOf = (tokens: ReadonlyArray<Token>, frame: Frame, bracket: string | undefined): Frame | undefined => {
  if (frame.parent === undefined) return undefined
  return tokens[frame.open]?.text === bracket ? frame : frameOf(tokens, frame.parent, bracket)
}

/** No song nests deeper than this, and text that does is no song. */
const DEEPEST = 100

/** What is open at the end of some tokens. A bracket that was forgotten closes together with the one around it. */
const readFrames = (tokens: ReadonlyArray<Token>, start: number, end: number): Pick<Cursor, 'frame' | 'opened' | 'roots'> => {
  const opened = new Map<number, number>()
  const roots = new Map<number, number>()
  const link = (index: number, root: number | undefined): void => { if (root !== undefined) roots.set(index, root) }
  const close = (frame: Frame, bracket: string | undefined, index: number): Frame => {
    const closed = bracket === undefined ? undefined : frameOf(tokens, frame, bracket)
    if (closed?.parent === undefined) return frame
    opened.set(index, closed.open)
    if (bracket === '(') link(index, roots.get(closed.open - 1))
    return closed.parent
  }
  const read = (frame: Frame, { kind, text }: Token, place: number): Frame => {
    const index = start + place
    if (kind === 'word') link(index, index > start && tokens[index - 1]?.text === '.' ? roots.get(index - 2) : index)
    if (kind !== 'mark') return frame
    if ('([{'.includes(text)) return frame.depth === DEEPEST ? frame : { open: index, parent: frame, depth: frame.depth + 1, commas: 0, segment: index + 1 }
    return text === ',' || text === ';' ? { ...frame, commas: frame.commas + 1, segment: index + 1 } : close(frame, OPENING.get(text), index)
  }
  return { frame: tokens.slice(start, end).reduce(read, { open: -1, depth: 0, commas: 0, segment: start }), opened, roots }
}

/** The first of the tokens that ends after a place. */
const firstAfter = (tokens: ReadonlyArray<Token>, position: number, from = 0, to = tokens.length): number => {
  if (from >= to) return from
  const middle = Math.floor((from + to) / 2)
  return (tokens[middle]?.to ?? 0) < position ? firstAfter(tokens, position, middle + 1, to) : firstAfter(tokens, position, from, middle)
}

const isTyped = (token: Token | undefined, position: number): token is Token =>
  token !== undefined && (token.kind === 'word' || (token.kind === 'number' && token.from < position)) && token.from <= position && token.to >= position

/** The token a completion replaces: the one that ends at the cursor or goes on after it. */
const typedAt = (tokens: ReadonlyArray<Token>, position: number, first: number): number | undefined =>
  [first, first + 1].find(index => isTyped(tokens[index], position))

/** The first token that is not wholly before a place. Text that is still open goes on behind it. */
const endOf = (tokens: ReadonlyArray<Token>, position: number, first: number): number => {
  const token = tokens[first]
  return token !== undefined && token.to <= position && !isInside(token, position) ? first + 1 : first
}

/** A word at the very start of a line begins a statement, whatever the lines before it forgot to close. */
const startOf = (tokens: ReadonlyArray<Token>, last: number): number =>
  Math.max(0, tokens.findLastIndex(({ isFirst, kind }, index) => index <= last && isFirst && kind === 'word'))

/**
 * Find out what is around a place in the code.
 *
 * @param code - The text of the song.
 * @param tokens - The same, in pieces.
 * @param position - The place.
 */
export const cursorAt = (code: string, tokens: ReadonlyArray<Token>, position: number): Cursor => {
  const first = firstAfter(tokens, position)
  const typed = typedAt(tokens, position, first)
  if (typed === undefined) {
    const end = endOf(tokens, position, first)
    const isLineStart = position === 0 || code[position - 1] === '\n'
    // Before a closing bracket the line belongs to what that closes.
    const start = isLineStart && !OPENING.has(tokens[end]?.text ?? '') ? end : startOf(tokens, end - 1)
    return { code, tokens, position, start, end, ...readFrames(tokens, start, end), from: position, to: position, typed: '' }
  }
  const { from, to } = tokens[typed] ?? { from: position, to: position }
  const start = startOf(tokens, typed)
  return { code, tokens, position, start, end: typed, ...readFrames(tokens, start, typed), from, to, typed: code.slice(from, position) }
}
