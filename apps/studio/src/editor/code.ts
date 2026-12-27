import { javascriptLanguage } from '@codemirror/lang-javascript'
import type { syntaxTree } from '@codemirror/language'

/** What the code is made of. */
export type Tree = ReturnType<typeof syntaxTree>
/** A piece of the code. */
export type Piece = ReturnType<Tree['resolveInner']>

/** Take the text of a song apart, also when it is not finished. */
export const readCode = (code: string): Tree => javascriptLanguage.parser.parse(code)

/**
 * Look for a piece among one and everything around it.
 *
 * @param piece - Where to start.
 * @param isWanted - Whether it is the one.
 * @returns The smallest one, if there is one.
 */
export const around = (piece: Piece | null, isWanted: (piece: Piece) => boolean): Piece | undefined => {
  if (piece === null) return undefined
  return isWanted(piece) ? piece : around(piece.parent, isWanted)
}

/**
 * Find the call that ends at a place, also with spaces between. In `kick('x').vol(.5)|` that is `vol`.
 *
 * @param code - The text of the song.
 * @param at - The place.
 * @returns Where the name of what is called starts, or `undefined` when there is no such call on the line.
 */
export const callBefore = (code: string, at: number): number | undefined => {
  const line = code.slice(code.lastIndexOf('\n', at - 1) + 1, at)
  const end = at - line.length + line.replace(/[\s;]+$/, '').length
  if (code[end - 1] !== ')') return undefined
  const call = around(readCode(code).resolveInner(end, -1), ({ name, to }) => name === 'CallExpression' && to === end)
  const called = call?.firstChild
  return called?.name === 'MemberExpression' ? called.lastChild?.from : called?.from
}
