import { completionsAt, REFERENCE } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { tokensOf } from '../src/tokens.js'
import type { Token } from '../src/tokens.js'
import { examples } from './helpers.js'

type Word = { readonly from: number; readonly to: number; readonly sort: 'word' | 'text' | 'number' | 'new' }

const known = new Set(['true', 'false', ...REFERENCE.flatMap(({ kind, name, others = [], takes, options = [] }) =>
  [name, ...(kind === 'command' ? others : []), ...[...options, ...takes.flatMap(({ inside = [] }) => inside)].flatMap(option => option.name.split('.'))])])

const isDeclared = (tokens: ReadonlyArray<Token>, index: number): boolean =>
  ['const', 'let'].includes(tokens[index - 1]?.text ?? '') || (tokens[index + 1]?.text === '=' && tokens[index]?.isFirst === true)

/** Names that are made here, those of a function's own values, and JavaScript cannot be known. */
const sortOf = (tokens: ReadonlyArray<Token>, index: number, made: ReadonlySet<string>): Word['sort'] => {
  const { kind, text } = tokens[index] as Token
  if (kind === 'number') return 'number'
  return !isDeclared(tokens, index) && (known.has(text) || made.has(text)) ? 'word' : 'new'
}

/** Every word, number and piece of text in some code. */
const wordsIn = (code: string): ReadonlyArray<Word> => {
  const tokens = tokensOf(code).filter(({ kind }) => kind !== 'comment')
  const made = new Set(tokens.filter((_, index) => isDeclared(tokens, index)).map(({ text }) => text))
  return tokens.flatMap(({ kind, from, to, text }, index): ReadonlyArray<Word> => {
    if (kind === 'mark') return []
    if (kind !== 'text') return [{ from, to, sort: sortOf(tokens, index, made) }]
    const isWhole = tokens[index - 1]?.text === 'from'
    return Array.from(text.slice(1, -1).matchAll(isWhole ? /.+/g : /[^\s[\]<>,*@!?()|]+/g), piece =>
      ({ from: from + 1 + piece.index, to: from + 1 + piece.index + piece[0].length, sort: 'text' as const }))
  })
}

const isOffered = (code: string, { to }: Word, position: number): boolean => completionsAt(code.slice(0, position), position)
  .some(({ from, insert, label }) => {
    // `C4` and `c4` are the same note, and `.5` is `0.5`.
    const rest = code.slice(from, to).toLowerCase().replace(/^(-?)\./, '$10.')
    return rest !== '' && (insert.toLowerCase().startsWith(rest) || label.toLowerCase() === rest)
  })

type Answer = Word & { readonly code: string; readonly position: number; readonly isRight: boolean }

const answers: ReadonlyArray<Answer> = examples.flatMap(code => wordsIn(code).flatMap(word =>
  Array.from({ length: word.to - word.from }, (_, place) => ({ ...word, code, position: word.from + place, isRight: isOffered(code, word, word.from + place) }))))

const shareOf = (wanted: ReadonlyArray<Answer>): number => wanted.filter(({ isRight }) => isRight).length / wanted.length

const missed = (wanted: ReadonlyArray<Answer>): ReadonlyArray<string> => [...new Set(wanted.filter(({ isRight }) => !isRight)
  .map(({ code, from, to }) => `${code.slice(Math.max(0, from - 40), from).replaceAll('\n', '⏎')}|${code.slice(from, to)}`))]

describe('the examples, cut off at every place', () => {
  if (process.env['SHOW_MISSED'] !== undefined) {
    (['word', 'text', 'number', 'new'] as const).forEach(sort => {
      const all = answers.filter(answer => answer.sort === sort)
      console.log(sort, all.length, shareOf(all), `at the start: ${String(shareOf(all.filter(({ from, position }) => from === position)))}`)
      if (process.env['SHOW_MISSED'] === sort) console.log(missed(all).join('\n'))
    })
  }

  it.each([['word', 0.99], ['text', 0.93], ['number', 0.64]] as const)('offers the %s that follows', (sort, least) => {
    const share = shareOf(answers.filter(answer => answer.sort === sort))
    expect(share).toBeGreaterThan(least)
  })
})
