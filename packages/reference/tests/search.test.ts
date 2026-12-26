import { entryOf, search } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { MUSICIANS } from '../src/musicians.js'

const found = (text: string): ReadonlyArray<string> => search(text).map(({ id }) => id)

describe('search', () => {
  it.each([
    ['its name', 'kick', 'kick'],
    ['its name in capitals', 'KICK', 'kick'],
    ['the start of its name', 'pali', '.palindrome'],
    ['its name in two words', 'swell with', '.swellWith'],
    ['its name with a dot', '.cut', '.cut'],
    ['its name with brackets', 'cut()', '.cut'],
    ['what it does', 'backwards', '.rev'],
    ['words from its sentence', 'comb filter jet', '.flange'],
    ['what musicians call it', 'louder', '.vol'],
    ['two words of musicians', 'filter sweep', '.cut'],
    ['four words of musicians', 'four on the floor', 'kick'],
    ['words of musicians between others', 'how do i make a filter sweep', '.cut'],
    ['a machine', '909', 'kick909'],
    ['a word in another form', 'echoes', '.echo'],
    ['a missing letter', 'snre', 'snare'],
    ['a swapped letter', 'snaer', 'snare'],
    ['another letter', 'krash', 'crash'],
    ['a letter too many', 'reverbb', '.reverb'],
    ['two mistakes in a long word', 'compresor', '.compressor'],
    ['a mistake in what musicians say', 'portamneto', '.glide'],
    ['text notation', 'chance', '.stepProb'],
  ])('finds a word by %s', (_name, text, first) => { expect(found(text)[0]).toBe(first) })

  it.each(['louder', 'echo', 'filter sweep', 'kick', 'faster', 'side chain', 'pan'])('has the best for %s in the first three', text => {
    const best = { louder: '.vol', echo: '.echo', 'filter sweep': '.cut', kick: 'kick', faster: '.fast', 'side chain': '.duck', pan: '.pan' }[text]
    expect(found(text).slice(0, 3)).toContain(best)
  })

  it.each([['ohat09', 'ohat909'], ['kick99', 'kick909'], ['bas808', 'bass808']])('takes %s for the nearest word, %s', (text, first) => { expect(found(text)[0]).toBe(first) })

  it.each([['crash', 'Crash'], ['ride', 'Ride'], ['snare909', 'Snare909']])('puts %s of live songs before %s of songs with imports, which examples use more', (live, imported) => {
    expect(entryOf(imported)?.uses ?? 0).toBeGreaterThan(entryOf(live)?.uses ?? 0)
    expect(found(live).slice(0, 2)).toEqual([live, imported])
  })

  it.each(['', '   ', '?!', 'xqzwvk'])('finds nothing for %j', text => { expect(search(text)).toEqual([]) })

  it('puts what fits every word before what fits one', () => {
    const ids = found('slow chords')
    expect(ids[0]).toBe('pad')
    expect(ids).toContain('.slow')
  })

  it('finds each entry once', () => {
    const ids = found('the pattern')
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('finds small words when there is nothing else', () => { expect(found('to')[0]).toBe('.to') })

  it.each([...MUSICIANS])('knows %s', (words, ids) => {
    expect(ids.filter(id => entryOf(id) === undefined)).toEqual([])
    expect(found(words)).toEqual(expect.arrayContaining([...ids]))
  })
})
