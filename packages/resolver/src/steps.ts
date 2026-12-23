import type { PartDescriptor } from '@score/dsl'
import { resolvePattern } from '@score/pattern'
import type { PatternInput } from '@score/pattern'
import { roll, withChance } from './random.js'

export const BEATS_PER_BAR = 4
const STEPS_PER_BEAT = 4
const STEPS_PER_BAR = BEATS_PER_BAR * STEPS_PER_BEAT

/** What a pattern holds at one step: a hit, a rest, a pitch in Hz or a note name. */
export type StepValue = number | string

/** Where and when a part is being resolved. */
export type Moment = { readonly track: string; readonly bar: number; readonly bpm: number; readonly seed: number }

/** What `Math.random` follows inside a song's functions: the same bar of the same track always gets the same chances. */
export const chanceKey = ({ seed, track, bar }: Moment): string => `${String(seed)}/${track}/${String(bar)}`

/** One step that sounds. */
export type Hit = {
  readonly value: StepValue
  /** Step number within the pattern. */
  readonly step: number
  /** How many hits come before this one in the pattern. */
  readonly order: number
  /** Start times in beats. More than one when the step stutters. */
  readonly beats: ReadonlyArray<number>
}

type Pattern = ReadonlyArray<StepValue>
type Transform = (pattern: Pattern) => Pattern

const range = (length: number): ReadonlyArray<number> => Array.from({ length }, (_, i) => i)

export const isHit = (value: StepValue | undefined): value is StepValue =>
  typeof value === 'string' ? value !== '' && value !== 'R' : value !== undefined && value > 0

// ── The pattern for one bar ───────────────────────────────────────────────────

const rotate = (amount: number): Transform => pattern => {
  const offset = Math.round(amount * pattern.length) % pattern.length
  return [...pattern.slice(offset), ...pattern.slice(0, offset)]
}

const repeat = (times: number): Transform => pattern =>
  pattern.flatMap(value => range(Math.max(1, Math.round(times))).map(() => value))

const patternFor = (part: PartDescriptor, source: PatternInput<StepValue>, { bar, bpm, seed }: Moment): Pattern => {
  const written = resolvePattern(source, STEPS_PER_BAR, bar, seed)
  if (written.length === 0) return []
  const { _phase: phase, _repeat: times, _applyFn: apply } = part
  const transforms: ReadonlyArray<Transform> = [
    ...(phase === undefined ? [] : [rotate(phase)]),
    ...(times === undefined ? [] : [repeat(times)]),
    ...(apply === undefined ? [] : [((pattern: Pattern) =>
      apply(pattern as number[], { bar, bpm, steps: pattern.length, seed })) satisfies Transform]),
  ]
  return transforms.reduce<Pattern>((pattern, transform) => transform(pattern), written)
}

/** `every(n)` builds on its own last result, so cycle `c` has had the transform applied `c / n` times. */
const patternsByCycle = (part: PartDescriptor, pattern: Pattern, first: number, last: number): ReadonlyArray<Pattern> => {
  const every = part._every
  if (every === undefined) return range(last - first + 1).map(() => pattern)
  const applied = (cycle: number): number => Math.floor(cycle / every.n)
  const advance = (from: Pattern, times: number): Pattern =>
    range(times).reduce<Pattern>(current => every.fn(current as number[]), from)
  return range(last - first).reduce<ReadonlyArray<Pattern>>(
    (patterns, i) => [...patterns, advance(patterns[i] ?? pattern, applied(first + i + 1) - applied(first + i))],
    [advance(pattern, applied(first))],
  )
}

// ── Which steps sound ─────────────────────────────────────────────────────────

const survivesDegrade = (part: PartDescriptor, step: number, { bar, seed }: Moment): boolean =>
  part._degrade === undefined || roll(((step * 1237 + bar * 4567) ^ seed) >>> 0) >= part._degrade

const passesMask = (part: PartDescriptor, step: number, { bar, seed }: Moment): boolean => {
  const mask = part._mask
  if (mask === undefined) return true
  return Boolean(Array.isArray(mask) ? mask[step % mask.length] : mask(step, bar, seed))
}

const passesChance = (part: PartDescriptor, step: number, stepInSong: number, { seed }: Moment): boolean => {
  const chances = part._stepProb
  return chances === undefined || roll(seed, stepInSong) < (chances[step % chances.length] ?? 1)
}

// ── When they sound ───────────────────────────────────────────────────────────

const jitter = (part: PartDescriptor, step: number, { bar, bpm, seed }: Moment): number => {
  if (part._humanize === undefined) return 0
  const random = roll(((step * 7919 + bar * 3571) ^ (step << 4) ^ seed) >>> 0)
  return (random * 2 - 1) * part._humanize * bpm / 60
}

const swing = (part: PartDescriptor, step: number): number =>
  step % 2 === 1 ? (part._swing ?? 0) * 0.5 / STEPS_PER_BEAT : 0

type Place = { readonly tick: number; readonly step: number; readonly stretch: number }

/** A bar cannot change the one before it, so jitter never moves a hit earlier than the bar line. */
const startTimes = (part: PartDescriptor, { tick, step, stretch }: Place, moment: Moment): ReadonlyArray<number> => {
  const start = tick / STEPS_PER_BEAT + swing(part, step) + jitter(part, step, moment)
  const times = Math.max(1, part._stutter ?? 1)
  return range(times).map(i => Math.max(0, start + stretch / STEPS_PER_BEAT * i / times))
}

const findHits = (part: PartDescriptor, source: PatternInput<StepValue>, moment: Moment): ReadonlyArray<Hit> => {
  const base = patternFor(part, source, moment)
  if (base.length === 0) return []

  const stretch = Math.max(1, Math.round(part._stretch ?? 1))
  const firstTick = moment.bar * STEPS_PER_BAR
  const played = range(STEPS_PER_BAR)
    .filter(tick => (firstTick + tick) % stretch === 0)
    .map(tick => ({ tick, stepInSong: (firstTick + tick) / stretch }))
  const cycleOf = (stepInSong: number): number => Math.floor(stepInSong / base.length)
  const firstCycle = cycleOf(played[0]?.stepInSong ?? 0)
  const patterns = patternsByCycle(part, base, firstCycle, cycleOf(played.at(-1)?.stepInSong ?? 0))

  return played.flatMap(({ tick, stepInSong }) => {
    const step = stepInSong % base.length
    const pattern = patterns[cycleOf(stepInSong) - firstCycle] ?? base
    const index = step % pattern.length
    const value = pattern[index]
    const sounds = isHit(value)
      && survivesDegrade(part, step, moment)
      && passesMask(part, step, moment)
      && passesChance(part, step, stepInSong, moment)
    if (!sounds) return []
    return [{ value, step, order: pattern.slice(0, index).filter(isHit).length, beats: startTimes(part, { tick, step, stretch }, moment) }]
  })
}

/**
 * Work out which steps of a part sound in one bar, and when.
 *
 * @param part   - The part to play.
 * @param source - Its pattern, or the instrument's default.
 * @param moment - Track, bar, tempo and seed.
 * @returns The hits in playing order.
 */
export const hitsInBar = (part: PartDescriptor, source: PatternInput<StepValue>, moment: Moment): ReadonlyArray<Hit> =>
  withChance(chanceKey(moment), () => findHits(part, source, moment))
