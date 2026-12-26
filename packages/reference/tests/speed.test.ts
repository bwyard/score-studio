import { completionsAt, helpAt } from '@score/reference'
import { describe, expect, it } from 'vitest'

/** Four lines of a live song that is written close together. */
const verse = (index: number): string => `let size${String(index)} = ${String(index % 9)}
lead${String(index)} = synth('a2 c3 <e3 g3>*2', { wave: 'square', filter: { type: 'lowpass' } }).cut('<400 900>').vol(.5).duck('hat')
hat('x*8').every(4, p => p.fast(2).pan(-.2)).swing(.2) // more
lead${String(index)}.echo('8.', .4).every(8, rev)`

const song = (lines: number, make = verse): string => Array.from({ length: lines / 4 }, (_, index) => make(index)).join('\n')

const ENDS = ["\nkick('x*4').", "\nsynth('a4 ", "\nsynth('a4', { ", "\nsynth('a4').duck('", '\nx = ', '\nk', "\nsynth('a4').cut("]

type Ask = (code: string, position: number) => unknown

const timeOf = (ask: Ask, code: string): number => {
  const start = performance.now()
  ask(code, code.length)
  return performance.now() - start
}

const middleOf = (times: ReadonlyArray<number>): number => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? Infinity

/** The usual times for two songs that are new each time, as they are while somebody types. Taken in turns, because the computer has other work too. */
const compare = (ask: Ask, songs: readonly [string, string], rounds = 49): readonly [number, number] => {
  const times = Array.from({ length: rounds }, (_, index) => songs.map(code => timeOf(ask, `${code}${' '.repeat(index)}${ENDS[index % ENDS.length] ?? ''}`)))
  return [middleOf(times.map(([short]) => short ?? Infinity)), middleOf(times.map(([, long]) => long ?? Infinity))]
}

/** Four times the song takes four times as long. Sixteen times would mean that each line looks at all others. */
const MOST = 9

describe.each<readonly [string, Ask]>([['completions', completionsAt], ['help', helpAt]])('%s', (_name, ask) => {
  it('takes as many times longer as a dense song is', () => {
    const [short, long] = compare(ask, [song(1000), song(4000)])
    expect(long / short).toBeLessThan(MOST)
    // Far more than it takes, so that only a computer that stands still fails.
    expect(short).toBeLessThan(100)
  })

  it.each([
    ['one name again and again', (index: number): string => `a = ${String(index)}\nb = a\na = b\na.vol(b)`], ['the same track again and again', (): string => "kick('x')\nlow = bass('a2')\nlow.vol(1)\nhat(low)"],
  ])('takes as many times longer for %s', (_song, make) => {
    const [short, long] = compare(ask, [song(4000, make), song(16_000, make)], 9)
    expect(long / short).toBeLessThan(MOST)
  })

  it.each<readonly [name: string, piece: string, end?: string]>([['steps without a space', 'x'], ['one long word before another', 'x', ' x'], ['notes', 'a2 '], ['marks', '*4'], ['open brackets', '['], ['numbers', '1']])('takes as many times longer for a long text of %s', (_text, piece, end = '') => {
    const [short, long] = [8000, 32_000].map(length => middleOf(Array.from({ length: 5 }, (_, index) => {
      const code = `${' '.repeat(index)}\nkick('${piece.repeat(length / piece.length)}${end}`
      return timeOf(ask, code)
    })))
    // Short times say little, so nothing under 30 ms is too long.
    expect((long ?? Infinity) / Math.max(short ?? 0, 30 / MOST)).toBeLessThan(MOST)
  })
})
