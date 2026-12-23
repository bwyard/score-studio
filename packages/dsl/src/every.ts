import { ScoreError } from '@score/core'
import { resolvePattern } from '@score/pattern'
import type { PatternInput } from '@score/pattern'
import type { ChainablePart, PartDescriptor, Variation } from './chain.types.js'
import { isMelody, ownPattern } from './shape.js'

type Step = string | number
type Rebuild = (part: PartDescriptor) => PartDescriptor
type ChangeSteps = (steps: Step[]) => PatternInput<Step>

const STEPS_PER_BAR = 16

const FIX = 'Pass a function that changes the part or its steps, e.g. .every(4, p => p.fast(2)) or .every(4, rev).'

const isPart = (value: unknown): value is PartDescriptor =>
  typeof value === 'object' && value !== null && (value as { _type?: unknown })._type === 'ChainablePart'

const isPattern = (value: unknown): boolean => Array.isArray(value) || typeof value === 'function'

const patternOf = (part: PartDescriptor): PatternInput<Step> =>
  isMelody(part) ? [...part._notes ?? []] : (part._pattern ?? ownPattern(part.instrumentType))

/** A function pattern is a different list in every bar, so it is changed when the bar is known. */
const changed = (change: ChangeSteps, pattern: PatternInput<Step>): PatternInput<Step> =>
  Array.isArray(pattern)
    ? change([...pattern])
    : (step, bar, seed) => {
        const steps = resolvePattern(change(resolvePattern(pattern, STEPS_PER_BAR, bar, seed)), STEPS_PER_BAR, bar, seed)
        return steps[step % steps.length] ?? 0
      }

const onSteps = (change: ChangeSteps, rebuild: Rebuild): Rebuild => part =>
  rebuild({
    ...part,
    _pattern: changed(change, patternOf(part)) as PatternInput,
    // The steps are the notes now.
    ...(isMelody(part) ? { _notes: [] } : {}),
  })

const onPart = (change: (part: PartDescriptor) => unknown): Rebuild => part => {
  const result = change(part)
  if (isPart(result)) return result
  throw ScoreError(`every() — its function did not return a part. ${FIX}`, { received: result, fix: FIX, docs: '' })
}

type Attempt = { readonly value?: unknown; readonly error?: string }

const attempt = (run: () => unknown): Attempt => {
  try {
    return { value: run() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Turn the function given to `.every()` into a change of the whole part.
 *
 * It may work on steps, like `rev` and `steps => [...steps].reverse()`, or on the part, like
 * `p => p.fast(2)`. Trying it now tells the two apart, and finds a mistake while the song is being
 * read instead of bars later.
 *
 * @param change  - The function from the song.
 * @param part    - The part it is used on.
 * @param rebuild - Makes a full part from changed fields.
 * @returns The change, ready to be applied to the part in the bars that play it.
 * @throws `ScoreError` when the function fails, or returns neither steps nor a part.
 */
export const variation = (change: unknown, part: ChainablePart, rebuild: Rebuild): Variation['change'] => {
  if (typeof change !== 'function') throw ScoreError(`every() — that is not a function. ${FIX}`, { received: change, fix: FIX, docs: '' })
  const run = change as (input: unknown) => unknown
  const steps = resolvePattern(patternOf(part), STEPS_PER_BAR)
  if (isPattern(attempt(() => run([...steps])).value)) return onSteps(run as ChangeSteps, rebuild)

  const { value, error } = attempt(() => run(part))
  if (isPart(value)) return onPart(run)
  const problem = error ?? 'it returned neither a part nor steps'
  throw ScoreError(`every() — its function does not work: ${problem}. ${FIX}`, { received: value, fix: FIX, docs: '' })
}
