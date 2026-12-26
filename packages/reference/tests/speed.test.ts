import { completionsAt, helpAt } from '@score/reference'
import { expect, it } from 'vitest'
import { songs } from './helpers.js'

const lines = songs.join('\n').split('\n')
const long = Array.from({ length: 1000 }, (_, index) => lines[index % lines.length]).join('\n')

const ENDS = ["\nkick('x*4').", "\nsynth('a4 ", "\nsynth('a4', { ", "\nsynth('a4').duck('", '\nx = ', '\nk', "\nsynth('a4').cut("]

/** The usual time for a song that is new each time, as it is while somebody types. */
const milliseconds = (ask: (code: string, position: number) => unknown): number => {
  const times = Array.from({ length: 140 }, (_, index) => {
    const code = `${long}${' '.repeat(index)}${ENDS[index % ENDS.length] ?? ''}`
    const start = performance.now()
    ask(code, code.length)
    return performance.now() - start
  })
  return times.sort((a, b) => a - b)[70] ?? Infinity
}

it.each([['completions', completionsAt], ['help', helpAt]])('gives %s within 5 milliseconds in a song of 1,000 lines', (_name, ask) => {
  expect(milliseconds(ask)).toBeLessThan(5)
})
