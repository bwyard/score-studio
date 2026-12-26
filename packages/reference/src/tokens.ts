/** A piece of code. A mark is a bracket, a comma or an operator. */
export type Token = {
  readonly kind: 'comment' | 'text' | 'word' | 'number' | 'mark'
  readonly from: number
  readonly to: number
  readonly text: string
  /** It stands at the very start of a line. */
  readonly isFirst: boolean
}

const COMMENT = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`
// Text that was not closed yet ends with its line, so the lines below keep their meaning.
const TEXT = String.raw`'(?:[^'\\\n]|\\[\s\S])*'?|"(?:[^"\\\n]|\\[\s\S])*"?|` + '`(?:[^`\\\\]|\\\\[\\s\\S])*`|`[^\\n]*'
const WORD = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$]*`
const NUMBER = String.raw`\d[\w.]*|\.\d\w*`
const TOKEN = new RegExp(`\\s+|${COMMENT}|${TEXT}|${WORD}|${NUMBER}|=>|\\.\\.\\.|\\S`, 'gu')

const STARTS: ReadonlyArray<readonly [kind: Token['kind'] | 'space', start: RegExp]> = [
  ['word', /^[\p{ID_Start}$_]/u], ['space', /^\s/], ['text', /^['"`]/], ['number', /^\.?\d/], ['comment', /^\/[/*]/],
]

const kindByPattern = (text: string): Token['kind'] | 'space' => STARTS.find(([, start]) => start.test(text))?.[0] ?? 'mark'

/** Some editors put it before the first letter of a file. */
const MARK_OF_ORDER = '\uFEFF'

/** What most letters start. A slash and a dot can start two things. */
const BY_LETTER: ReadonlyMap<string, Token['kind'] | 'space'> = new Map(
  Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)).filter(letter => letter !== '/' && letter !== '.').map(letter => [letter, kindByPattern(letter)]))

/** A song has thousands of pieces, and this is ten times as fast as asking the patterns for each. */
const kindOf = (text: string): Token['kind'] | 'space' => BY_LETTER.get(text.charAt(0)) ?? kindByPattern(text)

/**
 * Cut code into pieces. It reads any text, also when it is no JavaScript.
 *
 * @param code - The text of a song.
 * @returns The pieces, in order, without the spaces.
 */
export const tokensOf = (code: string): ReadonlyArray<Token> => {
  const tokens = new Array<Token>()
  code.match(TOKEN)?.reduce((from, text) => {
    const to = from + text.length
    const kind = kindOf(text)
    if (kind !== 'space') tokens.push({ kind, from, to, text, isFirst: from === 0 || code[from - 1] === '\n' || code[from - 1] === MARK_OF_ORDER })
    return to
  }, 0)
  return tokens
}

const CLOSED_TEXT = /^(['"`])(?:[^\\]|\\[\s\S])*\1$/

/** Whether a place is inside a comment or text, and not just behind it. */
export const isInside = ({ kind, from, to, text }: Token, position: number): boolean => {
  if (position <= from || position > to) return false
  if (position < to) return true
  if (kind === 'comment') return !(text.startsWith('/*') && text.length > 3 && text.endsWith('*/'))
  return kind === 'text' && !CLOSED_TEXT.test(text)
}
