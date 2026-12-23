import { Validator } from '@cfworker/json-schema'
import { ScoreError } from '@score/core'
import { barPlanSchema } from './generated.js'
import type { BarPlan } from './generated.js'

const validator = new Validator(barPlanSchema, '7')

/** `#/tracks/0/gain` becomes `gain of kick909-1`. */
const describePlace = (plan: BarPlan, location: string): string => {
  const [field = 'the plan', track, ...rest] = location.split('/').slice(1)
  if (field !== 'tracks' || track === undefined) return field
  return `${rest.join(' ') || 'the settings'} of ${plan.tracks[Number(track)]?.id ?? track}`
}

/**
 * Check a plan against the schema both languages share, so a mistake is found while the song is
 * being edited and never reaches the engine.
 *
 * @param plan - The plan to check.
 * @returns The same plan.
 * @throws `ScoreError` that names the first setting the engine could not play.
 *
 * @example
 * ```ts
 * checkPlan({ ...plan, bpm: 5000 }) // → throws "The engine cannot play this bpm"
 * ```
 */
export const checkPlan = (plan: BarPlan): BarPlan => {
  // What the engine receives: JSON turns NaN and Infinity into null.
  const sent: unknown = JSON.parse(JSON.stringify(plan))
  const { valid, errors } = validator.validate(sent)
  if (valid) return plan
  const problem = errors.reduce((deepest, error) =>
    error.instanceLocation.split('/').length > deepest.instanceLocation.split('/').length ? error : deepest)
  throw ScoreError(`The engine cannot play this ${describePlace(plan, problem.instanceLocation)}`, {
    received: problem.error,
    fix: 'Check that value in the song.',
    docs: 'https://score.dev/docs/dsl/song',
  })
}
