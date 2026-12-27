import { tokensOf } from '@score/reference'
import type { Token } from '@score/reference'

/** Characters of the code, from the first to just behind the last. */
export type Place = { readonly from: number; readonly to: number }

/** A piece of text to put in the place of another. */
export type TextChange = Place & { readonly insert: string }

/** One of the values between the brackets of a call. */
export type Value = Place & { readonly tokens: ReadonlyArray<Token> }

/** A command with its brackets, as `.cut(800)`. */
export type Call = Place & {
  readonly name: string
  /** What is between the brackets. */
  readonly inside: Place
  readonly values: ReadonlyArray<Value>
}

/** An instrument and its commands, as `kick('x*4').vol(.8)`. */
export type Chain = {
  readonly instrument: Call
  readonly commands: ReadonlyArray<Call>
  /** Just behind the last bracket. */
  readonly end: number
}

/** The code in pieces, and how many brackets are open after each. */
type Pieces = { readonly tokens: ReadonlyArray<Token>; readonly depths: ReadonlyArray<number> }

const OPENS = new Set(['(', '[', '{'])
const CLOSES = new Set([')', ']', '}'])
const deeper = ({ kind, text }: Token): number => kind === 'mark' ? Number(OPENS.has(text)) - Number(CLOSES.has(text)) : 0

const piecesOf = (code: string): Pieces => {
  const tokens = tokensOf(code).filter(({ kind }) => kind !== 'comment')
  const depths = new Array<number>()
  tokens.reduce((depth, token) => {
    const now = depth + deeper(token)
    depths.push(now)
    return now
  }, 0)
  return { tokens, depths }
}

const valuesIn = ({ tokens, depths }: Pieces, open: number, close: number): ReadonlyArray<Value> => {
  const commas = tokens.flatMap(({ text }, i) => i > open && i < close && text === ',' && depths[i] === depths[open] ? [i] : [])
  return [open, ...commas].flatMap((before, i) => {
    const own = tokens.slice(before + 1, commas[i] ?? close)
    const [first, last] = [own[0], own.at(-1)]
    return first === undefined || last === undefined ? [] : [{ from: first.from, to: last.to, tokens: own }]
  })
}

type Found = { readonly call: Call; readonly next: number }

/** Read `name(…)` where the name is piece `at`. `next` is the piece behind it. */
const callAt = (pieces: Pieces, at: number): Found | undefined => {
  const { tokens, depths } = pieces
  const [name, bracket] = [tokens[at], tokens[at + 1]]
  if (name?.kind !== 'word' || bracket?.text !== '(') return undefined
  const outside = (depths[at + 1] ?? 0) - 1
  const close = depths.findIndex((depth, i) => i > at + 1 && depth === outside)
  const end = tokens[close]
  if (end?.text !== ')') return undefined
  const values = valuesIn(pieces, at + 1, close)
  return { call: { name: name.text, from: name.from, to: end.to, inside: { from: bracket.to, to: end.from }, values }, next: close + 1 }
}

const commandsFrom = (pieces: Pieces, at: number): { readonly calls: ReadonlyArray<Call>; readonly next: number } => {
  const dot = pieces.tokens[at]
  const found = dot?.text === '.' ? callAt(pieces, at + 1) : undefined
  if (dot === undefined || found === undefined) return { calls: [], next: at }
  const { calls, next } = commandsFrom(pieces, found.next)
  return { calls: [{ ...found.call, from: dot.from }, ...calls], next }
}

const ENDS = new Set([';', ',', ')', ']', '}'])

/** Whether nothing goes on behind the chain, such as a sum. */
const isDone = (code: string, end: number, next: Token | undefined): boolean =>
  next === undefined || ENDS.has(next.text) || (next.kind === 'word' && code.slice(end, next.from).includes('\n'))

/** Whether a line below gives the track commands as well, as `bass.cut(400)`, or puts another in its place. */
const isTouchedLater = (tokens: ReadonlyArray<Token>, at: number): boolean => {
  const name = tokens[at]?.text
  return tokens.some(({ text, isFirst }, i) => i > at && text === name && isFirst && ['.', '='].includes(tokens[i + 1]?.text ?? ''))
}

/**
 * Read the instrument and the commands of a track.
 *
 * @param code - The text of the song. It can have mistakes elsewhere.
 * @param nameAt - Where the name of the track is: `lead` in `lead = synth('a2')`, or `kick` in `kick('x*4')`.
 * @returns The chain, or `undefined` when the track is made in another way, so that no control can write it.
 *
 * @example
 * ```ts
 * chainAt("kick('x*4').vol(.8)", { from: 0, to: 4 })?.commands[0]?.name // → 'vol'
 * ```
 */
export const chainAt = (code: string, nameAt: Place): Chain | undefined => {
  const pieces = piecesOf(code)
  const at = pieces.tokens.findIndex(({ from, kind }) => from === nameAt.from && kind === 'word')
  if (at === -1) return undefined
  const isNamed = pieces.tokens[at + 1]?.text === '='
  if (isNamed && isTouchedLater(pieces.tokens, at)) return undefined
  const first = callAt(pieces, isNamed ? at + 2 : at)
  if (first === undefined) return undefined
  const { calls, next } = commandsFrom(pieces, first.next)
  const end = calls.at(-1)?.to ?? first.call.to
  return isDone(code, end, pieces.tokens[next]) ? { instrument: first.call, commands: calls, end } : undefined
}
