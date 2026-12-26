/** A piece of a text. */
export type Piece = { readonly text: string; readonly isCode: boolean }

/**
 * Take a text of the reference apart. It marks code with backticks, as in `x`.
 *
 * @param text - The text.
 * @returns Its paragraphs, each in pieces.
 */
export const paragraphsOf = (text: string): ReadonlyArray<ReadonlyArray<Piece>> => text.split(/\n{2,}/)
  .map(paragraph => paragraph.replace(/\n(?!- )/g, ' ').replaceAll('**', '').split('`')
    .map((piece, i) => ({ text: piece, isCode: i % 2 === 1 })).filter(piece => piece.text !== ''))
  .filter(pieces => pieces.length > 0)
