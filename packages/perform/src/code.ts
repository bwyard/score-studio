import { parse } from 'acorn'
import type { Options, Program } from 'acorn'
import { reason } from './reason.js'

/** The line of a place in the code, counted from 1. */
export const lineAt = (code: string, position: number): number => code.slice(0, position).split('\n').length

const syntaxError = (code: string, error: unknown): Error => {
  const { pos } = error as { readonly pos?: number }
  const problem = reason(error).replace(/ \(\d+:\d+\)$/, '')
  return new Error(pos === undefined ? problem : `line ${String(lineAt(code, pos))}: ${problem}`)
}

/**
 * Read the code of a song without running it.
 *
 * @param code - The text of the song.
 * @param options - What the parser should do otherwise.
 * @returns Its syntax tree.
 * @throws An error that starts with the line it is about.
 */
export const readCode = (code: string, options: Partial<Options> = {}): Program => {
  try {
    return parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, ...options })
  } catch (error) {
    throw syntaxError(code, error)
  }
}

/**
 * Whether a song imports what it uses. Any other song is a live one, where every line is a track.
 *
 * @param program - The syntax tree of the song.
 * @returns `true` when there is an `import` or `export` in it.
 */
export const isModule = ({ body }: Program): boolean => body.some(({ type }) => /^(Import|Export)/.test(type))
