import { completionsAt, helpAt, search } from '@score/reference'
import type { Completion } from '@score/reference'
import { parse } from 'acorn'
import { describe, expect, it } from 'vitest'
import { tokensOf } from '../src/tokens.js'
import { examples } from './helpers.js'

/** Numbers from 0 to 1 that are the same in every run. */
const randoms = (seed: number, length: number): ReadonlyArray<number> => Array.from({ length }, (_, index) => {
  const mixed = Math.imul(seed * 7919 + index * 104729 + 1, 2654435761) >>> 0
  const more = Math.imul(mixed ^ (mixed >>> 15), 2246822519) >>> 0
  return ((more ^ (more >>> 13)) >>> 0) / 2 ** 32
})

const pick = <Item>(items: ReadonlyArray<Item>, random: number): Item => items[Math.floor(random * items.length)] as Item

const PIECES = ['', "'", '"', '`', '(', ')', '{', '}', '[', ']', '<', '>', '.', ',', ':', ';', '=', '=>', '*', '-', '/', '//', '/*', '*/', '\\', '\n', '\r\n', ' ', '\0', '${', '🥁', 'é', '\ud800', '.5', '1e9', 'kick(', "synth('a4').", '{ wave: ', 'p => p.', 'import { ', 'const ', 'function ', '__proto__', 'constructor.', 'toString(']

/** An example with some of it taken out and something else put in, and a place in it. */
const broken = (seed: number): { readonly code: string; readonly position: number } => {
  const [which = 0, start = 0, length = 0, first = 0, second = 0, place = 0, isNear = 0] = randoms(seed, 7)
  const code = pick(examples, which)
  const from = Math.floor(start * code.length)
  const added = pick(PIECES, first) + pick(PIECES, second)
  const text = code.slice(0, from) + added + code.slice(from + Math.floor(length * 30))
  return { code: text, position: isNear < 0.7 ? Math.min(from + added.length, text.length) : Math.floor(place * (text.length + 1)) }
}

const parses = (code: string): boolean => {
  try { return parse(code, { ecmaVersion: 'latest', sourceType: 'module' }).type === 'Program' } catch { return false }
}

const apply = (code: string, { from, to, insert, kind }: Completion): string => {
  // The value of an option is typed next.
  const isOpen = kind === 'option' && insert.endsWith(': ')
  return `${code.slice(0, from)}${insert}${isOpen ? '0' : ''}${code.slice(to)}`
}

const breaking = (code: string, position: number): ReadonlyArray<string> =>
  completionsAt(code, position).map(completion => apply(code, completion)).filter(text => !parses(text))

const isSound = (code: string, position: number) => ({ from, to, insert, cursor, label, detail }: Completion): boolean =>
  from >= 0 && from <= position && position <= to && to <= code.length && cursor >= 0 && cursor <= insert.length && label !== '' && !detail.includes('undefined')

/** One place for each thing that a word, a number or text can stand between, and with each kind of word around it. */
const places = [...new Map(examples.filter(parses).flatMap(code => {
  const tokens = tokensOf(code)
  const shapeOf = (index: number): string => {
    const token = tokens[index]
    return token === undefined || token.kind === 'mark' ? token?.text ?? '' : token.kind === 'word' && /^(?:import|from|const|let|export|default|return|function)$/.test(token.text) ? token.text : token.kind
  }
  return tokens.flatMap(({ kind, from }, index) => kind === 'mark' || kind === 'comment' ? []
    : [[[-2, -1, 0, 1, 2].map(step => shapeOf(index + step)).join(' '), { code, position: kind === 'text' ? from + 1 : from }] as const])
})).values()]

const SEEDS = Array.from({ length: 4000 }, (_, index) => index)

describe('any text and any place', () => {
  it('gives an answer that fits in the text', () => {
    const wrong = SEEDS.map(broken).filter(({ code, position }) => {
      const help = helpAt(code, position)
      return !completionsAt(code, position).every(isSound(code, position)) || (help !== undefined && !(help.from <= position && position <= help.to))
    })
    expect(wrong).toEqual([])
  })

  it('gives each label once, and the same answer again', () => {
    SEEDS.slice(0, 400).map(broken).forEach(({ code, position }) => {
      const labels = completionsAt(code, position).map(({ label }) => label)
      expect(new Set(labels).size).toBe(labels.length)
      expect(completionsAt(code, position).map(({ label }) => label)).toEqual(labels)
    })
  })

  it.each([['brackets', '('], ['objects', '{'], ['lists', '['], ['calls', 'kick('], ['functions', 'p => ('], ['dots', 'a.'], ['quotes', "'"], ['variables', 'a = a\n'], ['changes', "kick('x').every(4, p => p."]])(
    'reads thousands of %s', (_name, piece) => {
      const code = piece.repeat(3000)
      expect(() => [completionsAt(code, code.length), helpAt(code, code.length)]).not.toThrow()
    })

  it('finds something or nothing for any question', () => {
    SEEDS.slice(0, 60).map(broken).forEach(({ code }) => { expect(() => search(code.slice(0, 60))).not.toThrow() })
  })

  it('leaves code that parses as good as it was, when a completion takes the place of a word', () => {
    expect(places.length).toBeGreaterThan(300)
    expect(places.flatMap(({ code, position }) => breaking(code, position).slice(0, 1))).toEqual([])
  })

  it('leaves broken code that still parses as good as it was', () => {
    const wrong = SEEDS.map(broken).filter(({ code }) => parses(code)).flatMap(({ code, position }) => breaking(code, position).slice(0, 1).map(text => [code, position, text]))
    expect(wrong).toEqual([])
  })

  it.each([
    ["kick('x*4').vol(|)"], ["kick('x*4').every(4, |)"], ["synth('a4', { | })"], ["synth('a4', { wave: 'sine', | })"], ["synth('|')"], ["synth('a4 |')"], ['|'], ['lead = |'], ["kick('x').|"], ["synth('a4', { wave: | })"], ["kick('x').layer(|)"],
    ["import { Song } from '@score/dsl'\nexport default Song(120, [|])"], ["import { | } from '@score/dsl'"],
  ])('gives code that parses for every completion at %s', marked => {
    const position = marked.indexOf('|')
    const code = marked.replace('|', '')
    expect(completionsAt(code, position).length).toBeGreaterThan(0)
    expect(breaking(code, position)).toEqual([])
  })
})
