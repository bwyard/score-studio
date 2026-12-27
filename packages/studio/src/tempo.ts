import { hasSwitches } from './switches.js'
import type { TextChange } from './switches.js'

/** The tempos that the window lets somebody pick. A song can say others. */
export const SLOWEST = 20
/** The other end. */
export const FASTEST = 400

/** What `bpm()` is when a live song does not say it. */
const USUAL = 120

const HIDDEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g
const LIVE = /(^[ \t]*bpm\(\s*)(\d+(?:\.\d+)?)\s*\)/gm
const IMPORTS = /(\bSong\(\s*\{[^{}[\]()]*?\bbpm\s*:\s*)(\d+(?:\.\d+)?)(?=\s*[,}])/g

/** The code without its comments and texts, with everything else in its place. */
const bare = (code: string): string => code.replace(HIDDEN, text => text.replace(/[^\n]/g, ' '))

type Written = { readonly bpm: number; readonly from: number; readonly to: number }

/** The last one counts, as when the song runs. */
const writtenIn = (code: string): Written | undefined => {
  const match = Array.from(bare(code).matchAll(hasSwitches(code) ? LIVE : IMPORTS)).at(-1)
  if (match === undefined) return undefined
  const [, before = '', number = ''] = match
  const from = match.index + before.length
  return { bpm: Number(number), from, to: from + number.length }
}

const canStart = (code: string): boolean => hasSwitches(code) && !/\bbpm\b/.test(bare(code))

/**
 * The tempo a song says.
 *
 * @param code - The text of the song. It can have mistakes.
 * @returns Beats per minute, or `undefined` when the song works it out itself.
 */
export const tempoIn = (code: string): number | undefined => writtenIn(code)?.bpm ?? (canStart(code) ? USUAL : undefined)

/** Above the first line that does something, so a comment on top stays there. */
const topOf = (code: string): number => {
  const first = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, text => text.replace(/[^\n]/g, ' ')).search(/\S/)
  return first === -1 ? code.length : code.lastIndexOf('\n', first) + 1
}

/**
 * Write a tempo in a song.
 *
 * @param code - The text of the song. It can have mistakes.
 * @param bpm - Beats per minute.
 * @returns What to change in the text. Nothing when it says that already, or when the song works its tempo out itself.
 *
 * @example
 * ```ts
 * withTempo("bpm(120)\n", 128) // → [{ from: 4, to: 7, insert: '128' }]
 * ```
 */
export const withTempo = (code: string, bpm: number): ReadonlyArray<TextChange> => {
  const written = writtenIn(code)
  if (written !== undefined) return written.bpm === bpm ? [] : [{ from: written.from, to: written.to, insert: String(bpm) }]
  if (!canStart(code) || bpm === USUAL) return []
  const at = topOf(code)
  return [{ from: at, to: at, insert: `${at === code.length && code !== '' && !code.endsWith('\n') ? '\n' : ''}bpm(${String(bpm)})\n` }]
}

/**
 * Read a tempo that somebody typed.
 *
 * @param text - What is in the field.
 * @returns Beats per minute, or `undefined` when it is no tempo from {@link SLOWEST} to {@link FASTEST}.
 */
export const readTempo = (text: string): number | undefined => {
  const tidy = text.trim().replace(',', '.')
  const bpm = /^\d+(\.\d+)?$/.test(tidy) ? Number(Number(tidy).toFixed(2)) : 0
  return bpm >= SLOWEST && bpm <= FASTEST ? bpm : undefined
}
