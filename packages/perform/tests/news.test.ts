import { expect, it } from 'vitest'
import { inWords } from '../src/news.js'
import type { News } from '../src/news.js'
import { inOneLine, problemOf } from '../src/reason.js'

it.each<[News, ReadonlyArray<string>]>([
  [{ kind: 'edited', bar: 1 }, ['Edit plays from bar 2.']],
  [{ kind: 'edited', bar: 1, seed: 7 }, ['Edit plays from bar 2 with seed 7.']],
  [{ kind: 'reseeded', bar: 0, seed: 0 }, ['Seed 0 plays from bar 1.']],
  [{ kind: 'refused', change: 'edit', problem: { message: 'no', line: 3 } }, ['Edit not played: line 3: no']],
  [{ kind: 'refused', change: 'seed', problem: { message: 'no' } }, ['Seed not changed: no']],
  [{ kind: 'stuck', problem: { message: 'oops' } }, ['The song failed, so the last bar repeats: oops']],
  [{ kind: 'unheard', lines: ['a', 'b'] }, ['a', 'b']],
])('says %o in words', (news, words) => { expect(inWords(news)).toEqual(words) })

it.each(['line 3: kik is not defined', 'no line', 'at line 3: no'])('takes the line out of "%s" and puts it back', text => {
  const problem = problemOf(new Error(text))
  expect(inOneLine(problem)).toBe(text)
  expect(problem.line).toBe(text.startsWith('line') ? 3 : undefined)
})
