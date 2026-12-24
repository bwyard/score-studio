import { describe, expect, it } from 'vitest'
import { evenly, inverted, mirroredPhrase, readPhrase, readValues, reversedPhrase, shiftedPhrase, stepsOf, withSteps } from '../src/notation.js'

/** Each event as `value@start+length` in 16ths. */
const read = (text: string): string =>
  readPhrase(text).events.map(({ at, length, value }) => `${String(value)}@${String(Math.round(at * 100) / 100)}+${String(Math.round(length * 100) / 100)}`).join(' ')

describe('readPhrase', () => {
  it.each([
    ['fills the bar evenly',         'a2 c3',            'A2@0+8 C3@8+8'],
    ['takes one note',               'a2',               'A2@0+16'],
    ['takes hits without spaces',    'x-x-',             '1@0+4 1@8+4'],
    ['only reads marks with spaces', 'x--- x---',        '1@0+2 1@8+2'],
    ['ignores bar lines',            'x- | x-',          '1@0+4 1@8+4'],
    ['rests',                        'a2 ~ - . r c3',    'A2@0+2.67 C3@13.33+2.67'],
    ['repeats',                      'x*4',              '1@0+4 1@4+4 1@8+4 1@12+4'],
    ['repeats within a step',        'x x*2',            '1@0+8 1@8+4 1@12+4'],
    ['groups',                       'a2 [c3 e3]',       'A2@0+8 C3@8+4 E3@12+4'],
    ['groups in groups',             '[a2 [c3 e3]] ~',   'A2@0+4 C3@4+2 E3@6+2'],
    ['groups that repeat',           '[a2 e3]*2',        'A2@0+4 E3@4+4 A2@8+4 E3@12+4'],
    ['holds',                        'a2 _ _ c3',        'A2@0+12 C3@12+4'],
    ['gives a step more room',       'a2@3 c3',          'A2@0+12 C3@12+4'],
    ['copies a step',                'a2!3 c3',          'A2@0+4 A2@4+4 A2@8+4 C3@12+4'],
    ['spreads hits',                 'x(3,8)',           '1@0+2 1@6+2 1@12+2'],
    ['turns spread hits',            'x(3,8,2)',         '1@2+2 1@8+2 1@12+2'],
    ['plays chords',                 '[a2,c3 e3]',       'A2@0+16 C3@0+8 E3@8+8'],
    ['plays layers without a group', 'x*2, a2',          '1@0+8 A2@0+16 1@8+8'],
    ['takes turns, one a bar',       '<a2 c3>',          'A2@0+16 C3@16+16'],
    ['takes turns with hits',        '<x-x- xxxx>',      '1@0+4 1@8+4 1@16+4 1@20+4 1@24+4 1@28+4'],
    ['takes turns inside turns',     '<a2 <c3 e3>>',     'A2@0+16 C3@16+16 A2@32+16 E3@48+16'],
    ['takes turns within a bar',     '<a2 c3 e3>*2',     'A2@0+8 C3@8+8 E3@16+8 A2@24+8 C3@32+8 E3@40+8'],
    ['writes sharps and flats',      'f#2 Bb3 c-1',      'F#2@0+5.33 Bb3@5.33+5.33 C-1@10.67+5.33'],
  ])('%s', (_name, text, expected) => { expect(read(text)).toBe(expected) })

  it.each([['x?', 0.5], ['x?0.2', 0.8], ['[x x]?0.2', 0.8], ['[x?]?', 0.25]])('gives %s its chance', (text, chance) => {
    expect(readPhrase(text).events[0]?.chance).toBeCloseTo(chance)
  })

  it('counts the bars it takes', () => {
    expect(['a2', '<a2 c3>', '<a2 c3> <a2 c3 e3>', '<a2 c3 e3 g3>*4'].map(text => readPhrase(text).bars)).toEqual([1, 2, 6, 1])
  })

  it.each([
    ['', 'empty'], ['   ', 'empty'], ['a2 h3', '"h3"'], ['bd*4', '"bd"'], ['[a2 c3', ']'], ['a2]', ']'], ['<a2 c3]', '>'],
    ['*4', '*4'], ['_ a2', '_'], ['a2 $', '$'], ['<a2, c3>', ','], ['x*0', '*0'], ['x*1.5', 'whole'], ['x(9,8)', '(9,8)'], ['[]', 'empty'], ['a2, ', 'empty'],
    ['<a2 _>', '_'], ['x*64*64*64', 'too'], ['<x*3 x>!2 <x x x x x>*7 <x x x x x x x x x x x>*1 <x x x x x x x x x x x x x>', 'too'],
  ])('refuses %j and shows what is wrong', (text, shown) => {
    expect(() => readPhrase(text)).toThrow(shown)
    expect(() => readPhrase(text)).toThrow(/x\*4/)
  })
})

describe('any text', () => {
  const PIECES = ['x', 'a2', '~', '-', '_', ' ', ' ', '[', ']', '<', '>', ',', '*2', '*3', '!2', '@3', '?', '(3,8)', '|', '$', 'h', '*', '(', '.5']
  /** The same made-up texts every time. */
  const texts = Array.from({ length: 4000 }, (_, i) => Array.from({ length: 1 + i % 9 }, (_unused, j) =>
    PIECES[Math.floor(Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453)) % PIECES.length] ?? '').join(''))
  const attempt = (text: string) => {
    try { return { phrase: readPhrase(text) } } catch (error) { return { error } }
  }

  it('is either refused with advice, or stays inside its bars', () => {
    const results = texts.map(attempt)
    expect(results.filter(({ phrase }) => phrase !== undefined).length).toBeGreaterThan(200)
    results.forEach(({ phrase, error }) => {
      if (phrase === undefined) expect(String(error)).toContain('Text fills one bar')
      else phrase.events.forEach(({ at, length }) => {
        expect(at).toBeGreaterThanOrEqual(0)
        expect(length).toBeGreaterThan(0)
        expect(at + length).toBeLessThanOrEqual(phrase.bars * 16 + 1e-6)
      })
    })
  })

  it('comes back when it is turned round twice', () => {
    texts.map(attempt).flatMap(({ phrase }) => phrase ?? []).forEach(phrase => {
      const starts = (list: typeof phrase) => list.events.map(({ at }) => Math.round(at * 1e6) + 0).sort((a, b) => a - b)
      expect(starts(reversedPhrase(reversedPhrase(phrase)))).toEqual(starts(phrase))
    })
  })
})

describe('changing a phrase', () => {
  const places = ({ events }: ReturnType<typeof readPhrase>) => events.map(({ at }) => at)

  it('turns each bar round, and keeps notes on their beat', () => {
    expect(places(reversedPhrase(readPhrase('x*4')))).toEqual([0, 4, 8, 12])
    expect(reversedPhrase(readPhrase('a2@3 c3')).events).toEqual([{ at: 0, length: 4, value: 'C3' }, { at: 4, length: 12, value: 'A2' }])
    expect(reversedPhrase(readPhrase('<a2 c3>')).events.map(({ value }) => value)).toEqual(['A2', 'C3'])
  })

  it('plays forwards, then backwards', () => {
    const mirrored = mirroredPhrase(readPhrase('<a2 [c3 e3]>'))
    expect(mirrored.bars).toBe(4)
    expect(mirrored.events.map(({ value }) => value)).toEqual(['A2', 'C3', 'E3', 'E3', 'C3', 'A2'])
  })

  it('moves by 16ths, round the end', () => {
    expect(places(shiftedPhrase(readPhrase('x*4'), 1))).toEqual([1, 5, 9, 13])
    expect(places(shiftedPhrase(readPhrase('x ~'), -1))).toEqual([15])
  })

  it('swaps hits and rests in 16ths', () => {
    expect(places(inverted(readPhrase('x*4')))).toEqual([1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15])
  })

  it('lists its steps, and fills the bars with steps again', () => {
    const phrase = readPhrase('a2 ~ c3 [a2 e3]')
    expect(stepsOf(phrase)).toEqual(['A2', 0, 0, 0, 'C3', 0, 'A2', 'E3'])
    expect(places(evenly(stepsOf(phrase), 1))).toEqual([0, 8, 12, 14])
    expect(stepsOf(readPhrase('x*3 x*4'))).toHaveLength(24)
  })
})

describe('wrapping round the bar', () => {
  const starts = (phrase: ReturnType<typeof readPhrase>) => phrase.events.map(({ at }) => at).sort((a, b) => a - b)

  it('keeps every hit inside the phrase', () => {
    const late = shiftedPhrase(readPhrase('x*4'), 2)
    expect(starts(late)).toEqual([2, 6, 10, 14])
    expect(starts(reversedPhrase(late))).toEqual([2, 6, 10, 14].map(at => (28 - at) % 16).sort((a, b) => a - b))
    expect(starts(mirroredPhrase(late)).every(at => at >= 0 && at < 32)).toBe(true)
    expect(starts(mirroredPhrase(late))).toHaveLength(8)
  })
})

describe('withSteps', () => {
  it('leaves a phrase alone when nothing changes', () => {
    const phrase = readPhrase('[a2,c3]? _ e3')
    expect(withSteps(phrase, steps => steps)).toBe(phrase)
  })
  it('spreads new steps over the same bars', () => {
    expect(withSteps(readPhrase('x ~'), steps => [...steps].reverse()).events).toMatchObject([{ at: 8, length: 8, value: 1 }])
  })
})

describe('the number after ?', () => {
  it.each([['x?1', 0], ['x?0', 1]])('%s', (text, chance) => { expect(readPhrase(text).events[0]?.chance ?? 1).toBe(chance) })
  it.each(['x?1.5', 'x?2', 'x?1.2.3'])('refuses %s', text => { expect(() => readPhrase(text)).toThrow('from 0 to 1') })
})

describe('numbers', () => {
  it('are steps of the scale once one is below 0', () => {
    expect(readPhrase('0 -1').events.map(({ value }) => value)).toEqual(['0', '-1'])
    expect(readPhrase('0 1').events.map(({ value }) => value)).toEqual([1])
    expect(readPhrase('0 1 10 11').events.map(({ value }) => value)).toEqual(['0', '1', '10', '11'])
    expect(readPhrase('1010 11').events.map(({ value }) => value)).toEqual([1, 1, 1, 1])
  })
})

describe('mistakes in the text of a setting', () => {
  it.each(['1?', '1 .5?0.2', '1 loud', '[1 2'])('%s is explained as a setting', text => {
    expect(() => readValues(text)).toThrow(/^values — .*Text for a setting/)
  })
})
