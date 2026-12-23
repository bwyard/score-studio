import { ScoreError } from '@score/core'

/**
 * Split a line of note names into a list, with `null` for every `.`.
 *
 * To play a line like this, give it to an instrument: `Bass303('a1 . c2 . g1')`.
 *
 * @param notation - Note names and dots with spaces between them.
 * @returns The names, and `null` for rests.
 *
 * @example
 * ```ts
 * Sequence('A1 . C2 . G1') // → ['A1', null, 'C2', null, 'G1']
 * ```
 */
export const Sequence = (notation: string): (string | null)[] => {
  if (typeof notation !== 'string') {
    throw ScoreError('Sequence notation must be a string', {
      received: notation,
      fix: "Pass a space-separated note string — e.g. Sequence('A1 . C2 . G1')",
      docs: 'https://score.dev/docs/dsl/sequence',
    })
  }
  const trimmed = notation.trim()
  if (trimmed === '') return []
  return trimmed.split(/\s+/).map(token => (token === '.' ? null : token))
}
