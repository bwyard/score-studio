import { ScoreError } from '@score/core'
import { STEPS_PER_BAR } from '@score/instruments'
import { resolvePattern } from '@score/pattern'
import type { PatternInput } from '@score/pattern'
import type { ChainablePart, PartDescriptor, Variation } from './chain.types.js'
import { isPhrase, stepsOf, withSteps } from './notation.js'
import { isMelody, ownPattern } from './shape.js'

type Step = string | number
type Rebuild = (part: PartDescriptor) => PartDescriptor
type ChangeSteps = (steps: Step[]) => PatternInput<Step>

const FIX = 'Pass a function that changes the part or its steps, e.g. .every(4, p => p.fast(2)) or .often(rev).'

/** Whether something is an instrument with commands. */
export const isPart = (value: unknown): value is PartDescriptor =>
  typeof value === 'object' && value !== null && (value as { _type?: unknown })._type === 'ChainablePart'

const isPattern = (value: unknown): boolean => Array.isArray(value) || typeof value === 'function'

const patternOf = (part: PartDescriptor): PatternInput<Step> => {
  if (isMelody(part)) return [...part._notes ?? []]
  const pattern = part._pattern ?? ownPattern(part.instrumentType)
  return isPhrase(pattern) ? stepsOf(pattern) : pattern
}

/** A function pattern is a different list in every bar, so it is changed when the bar is known. */
const changed = (change: ChangeSteps, pattern: PatternInput<Step>): PatternInput<Step> =>
  Array.isArray(pattern)
    ? change([...pattern])
    : (step, bar, seed) => {
        const steps = resolvePattern(change(resolvePattern(pattern, STEPS_PER_BAR, bar, seed)), STEPS_PER_BAR, bar, seed)
        return steps[step % steps.length] ?? 0
      }

/** Text fills its bars again with the new steps. */
const patternAfter = (change: ChangeSteps, part: PartDescriptor): NonNullable<PartDescriptor['_pattern']> =>
  isPhrase(part._pattern)
    ? withSteps(part._pattern, steps => resolvePattern(change(steps), steps.length))
    : changed(change, patternOf(part)) as PatternInput

const onSteps = (change: ChangeSteps, rebuild: Rebuild): Rebuild => part =>
  rebuild({
    ...part,
    _pattern: patternAfter(change, part),
    // The steps are the notes now.
    ...(isMelody(part) ? { _notes: [] } : {}),
  })

const onPart = (method: string, change: (part: PartDescriptor) => unknown): Rebuild => part => {
  const result = change(part)
  if (isPart(result)) return result
  throw ScoreError(`${method}() — its function did not return a part. ${FIX}`, { received: result, fix: FIX, docs: '' })
}

const USE_FIX = 'Pass commands to add, e.g. .use(it => it.cut(400).res(5)).'

/**
 * Put a change on a part, for `.use()`.
 *
 * @param change - A function from the song.
 * @param part   - The part it is used on.
 * @returns The changed part.
 * @throws `ScoreError` when it is not a function, or does not return a part.
 */
export const applied = (change: unknown, part: ChainablePart): ChainablePart => {
  const result: unknown = typeof change === 'function' ? (change as (it: ChainablePart) => unknown)(part) : undefined
  if (isPart(result)) return result as ChainablePart
  throw ScoreError(`use() — that does not change a part. ${USE_FIX}`, { received: change, fix: USE_FIX, docs: '' })
}

type Attempt = { readonly value?: unknown; readonly error?: string }

const attempt = (run: () => unknown): Attempt => {
  try {
    return { value: run() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

const TRIES = 16
const GOLDEN = 0.618034

/**
 * Run a function of the song with numbers of its own for `Math.random()`, spread evenly from a first one.
 *
 * BOUNDARY — replaces a global for as long as `run` takes. The song's own numbers go on as if it had never run.
 */
const withNumbersFrom = <T>(first: number, run: () => T): T => {
  const original = Math.random
  const next = { value: first }
  Math.random = () => {
    const { value } = next
    next.value = (value + GOLDEN) % 1
    return value
  }
  try {
    return run()
  } finally {
    Math.random = original
  }
}

const isSame = (steps: ReadonlyArray<Step>, value: unknown): boolean =>
  Array.isArray(value) && value.length === steps.length && steps.every((step, i) => step === value[i])

/** Whether a function that left the steps alone changes the part with other luck, like `p => Math.random() < 0.5 ? p.fast(2) : p`. */
const changesPart = (run: (input: unknown) => unknown, part: ChainablePart): boolean =>
  Array.from({ length: TRIES }, (_, i) => i / TRIES).some(first => {
    // A change of the steps in place must not reach the part.
    const given = Object.freeze({ ...part })
    const { value } = attempt(() => withNumbersFrom(first, () => run(given)))
    return isPart(value) && value !== given
  })

const BROKEN = 'its function does not work'

type Asked = { readonly rebuild: Rebuild; readonly method: string }

/**
 * Turn the function given to `.every()`, `.often()` and the like into a change of the whole part.
 *
 * It may work on steps, like `rev` and `steps => [...steps].reverse()`, or on the part, like
 * `p => p.fast(2)`. Trying it now tells the two apart, and finds a mistake while the song is being
 * read instead of bars later. One that gives the steps back unchanged may only have been unlucky, so it is
 * tried on the part with other luck.
 *
 * @param change  - The function from the song.
 * @param part    - The part it is used on.
 * @param asked   - The command, for error messages, and what makes a full part from changed fields.
 * @returns The change, ready to be applied to the part in the bars that play it.
 * @throws `ScoreError` when the function fails, or returns neither steps nor a part.
 */
export const variation = (change: unknown, part: ChainablePart, { rebuild, method }: Asked): Variation['change'] => {
  if (typeof change !== 'function') throw ScoreError(`${method}() — that is not a function. ${FIX}`, { received: change, fix: FIX, docs: '' })
  const { _type: type, word } = change as { readonly _type?: unknown; readonly word?: string }
  if (type === 'Word') {
    const fix = `Write what it needs between them, e.g. .every(4, fast(2)).`
    throw ScoreError(`${method}() — ${word ?? 'that'} needs brackets. ${fix}`, { received: word, fix, docs: '' })
  }
  const run = change as (input: unknown) => unknown
  const steps = resolvePattern(patternOf(part), STEPS_PER_BAR)
  const { value: after } = attempt(() => run([...steps]))
  if (isPattern(after)) return isSame(steps, after) && changesPart(run, part) ? onPart(method, run) : onSteps(run as ChangeSteps, rebuild)

  const { value, error } = attempt(() => run(part))
  if (isPart(value)) return onPart(method, run)
  const problem = error ?? 'it returned neither a part nor steps'
  // A change inside a change has explained it already.
  const message = problem.includes(BROKEN) ? problem : `${method}() — ${BROKEN}: ${problem}. ${FIX}`
  throw ScoreError(message, { received: value, fix: FIX, docs: '' })
}
