import { ScoreError } from '@score/core'
import { noteName } from './notes.js'

const MARKS = /^[xX1\-.~_0]+$|^[rR]$/
const HIT = /[xX1]/

const HOW_TO_WRITE = 'Write a hit as x and a rest as -, or note names with spaces between them: .pattern("x--x --x-") or .pattern("a2 - - d3").'

const wordsOf = (text: string): ReadonlyArray<string> => text.split(/[\s|]+/).filter(word => word !== '')

/**
 * Read a pattern written as text.
 *
 * `x` is a hit. `-`, `.` and `~` are rests. Anything else is a note name and needs a space on both sides.
 * Spaces and `|` only make the text easier to read.
 *
 * @param text - The pattern, e.g. `'x--x --x-'` or `'a2 - - d3'`.
 * @returns One value for each step: `1`, `0` or a note name.
 * @throws `ScoreError` when the text is empty or holds something that is not a step.
 *
 * @example
 * ```ts
 * steps('x--x --x-') // → [1, 0, 0, 1, 0, 0, 1, 0]
 * steps('a2 - - d3') // → ['A2', 0, 0, 'D3']
 * ```
 */
export const steps = (text: string): (string | number)[] => {
  const words = wordsOf(text)
  if (words.length === 0) throw ScoreError(`pattern — there are no steps in "${text}". ${HOW_TO_WRITE}`, { received: text, fix: HOW_TO_WRITE, docs: '' })
  return words.flatMap((word): (string | number)[] => {
    if (MARKS.test(word)) return Array.from(word, mark => HIT.test(mark) ? 1 : 0)
    const note = noteName(word)
    if (note === undefined) throw ScoreError(`pattern — "${word}" in "${text}" is not a step. ${HOW_TO_WRITE}`, { received: word, fix: HOW_TO_WRITE, docs: '' })
    return [note]
  })
}

/** Whether text describes steps. One word that is a note name is just a pitch. */
export const isStepText = (text: string): boolean => wordsOf(text).length > 1 || MARKS.test(text)
