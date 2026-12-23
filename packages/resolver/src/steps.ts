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

const RESTS: ReadonlyArray<string> = ['', 'R', 'r', '-', '.', '~']

export const isHit = (value: StepValue | undefined): value is StepValue =>
  typeof value === 'string' ? !RESTS.includes(value) : value !== undefined && value > 0

// ── The pattern for one bar ───────────────────────────────────────────────────

const rotate = (amount: number): Transform => pattern => {
  const offset = Math.round(amount * pattern.length) % pattern.length
  return [...pattern.slice(offset), ...pattern.slice(0, offset)]
}

/** The pattern as it is written, `barInPattern` bars into it. */
const patternFor = (part: PartDescriptor, source: PatternInput<StepValue>, { bar, bpm, seed }: Moment, barInPattern: number): Pattern => {
  const written = resolvePattern(source, STEPS_PER_BAR, barInPattern, seed)
  if (written.length === 0) return []
  const { _phase: phase, _applyFn: apply } = part
  const transforms: ReadonlyArray<Transform> = [
    ...(phase === undefined ? [] : [rotate(phase)]),
    ...(apply === undefined ? [] : [((pattern: Pattern) =>
      apply(pattern as number[], { bar, bpm, steps: pattern.length, seed })) satisfies Transform]),
  ]
  return transforms.reduce<Pattern>((pattern, transform) => transform(pattern), written)
}

/** The part as it plays in one bar, with every `.every()` that changes this bar applied in the order written. */
export const partInBar = (part: PartDescriptor, moment: Moment): PartDescriptor =>
  withChance(`${chanceKey(moment)}/every`, () =>
    (part._every ?? []).reduce((current, { n, change }) => moment.bar % n === 0 ? change(current) : current, part))

// ── Where the pattern is ──────────────────────────────────────────────────────

/** Rounding would drop or double a hit on a bar line. A billionth of a 16th is far too short to hear. */
const TINY = 1e-9
const tidy = (tick: number): number => Math.max(0, Math.round(tick * 1e9) / 1e9)

/** One step of the pattern, counted from the start of the song, and when it plays in 16ths from the bar line. */
type Place = { readonly position: number; readonly tick: number }

/** Pattern steps for each 16th note. `.stretch()` picks the speed that makes the pattern fit. */
const speedOf = (part: PartDescriptor, length: number): number =>
  (part._speed ?? 1) * (part._stretch === undefined ? 1 : length / (part._stretch * STEPS_PER_BAR))

/** The first step at or after a bar line. A bar ends where the next one starts, so no step is lost or played twice. */
const firstAt = (bar: number, speed: number): number => Math.ceil(bar * STEPS_PER_BAR * speed - TINY)

const placesIn = (bar: number, speed: number): ReadonlyArray<Place> => {
  const first = firstAt(bar, speed)
  return range(firstAt(bar + 1, speed) - first)
    .map(i => ({ position: first + i, tick: tidy((first + i) / speed - bar * STEPS_PER_BAR) }))
}

// ── Which steps sound ─────────────────────────────────────────────────────────

/** `count` is how many steps into the bar this one is, so the repeats of a short pattern get chances of their own. */
const survivesDegrade = (part: PartDescriptor, count: number, { bar, seed }: Moment): boolean =>
  part._degrade === undefined || roll(((count * 1237 + bar * 4567) ^ seed) >>> 0) >= part._degrade

/** A mask is laid over the bar, not over the pattern. */
const passesMask = (part: PartDescriptor, tick: number, { bar, seed }: Moment): boolean => {
  const mask = part._mask
  if (mask === undefined) return true
  const sixteenth = Math.floor(tick)
  return Boolean(Array.isArray(mask) ? mask[sixteenth % mask.length] : mask(sixteenth, bar, seed))
}

const passesChance = (part: PartDescriptor, step: number, position: number, { seed }: Moment): boolean => {
  const chances = part._stepProb
  return chances === undefined || roll(seed, position) < (chances[step % chances.length] ?? 1)
}

// ── When they sound ───────────────────────────────────────────────────────────

const jitter = (part: PartDescriptor, count: number, { bar, bpm, seed }: Moment): number => {
  if (part._humanize === undefined) return 0
  const random = roll(((count * 7919 + bar * 3571) ^ (count << 4) ^ seed) >>> 0)
  return (random * 2 - 1) * part._humanize * bpm / 60
}

/** Only the 16ths between the 8ths move. */
const swing = (part: PartDescriptor, tick: number): number =>
  tick % 2 === 1 ? (part._swing ?? 0) * 0.5 / STEPS_PER_BEAT : 0

type Start = { readonly tick: number; readonly count: number; readonly speed: number }

/** A bar cannot change the one before it, so jitter never moves a hit earlier than the bar line. */
const startTimes = (part: PartDescriptor, { tick, count, speed }: Start, moment: Moment): ReadonlyArray<number> => {
  const start = tick / STEPS_PER_BEAT + swing(part, tick) + jitter(part, count, moment)
  const times = Math.max(1, part._stutter ?? 1)
  return range(times).map(i => Math.max(0, start + i / (times * speed * STEPS_PER_BEAT)))
}

const findHits = (part: PartDescriptor, source: PatternInput<StepValue>, moment: Moment): ReadonlyArray<Hit> => {
  const patternAt = (barInPattern: number): Pattern => patternFor(part, source, moment, barInPattern)
  const here = patternAt(moment.bar)
  if (here.length === 0) return []

  const speed = speedOf(part, here.length)
  const places = placesIn(moment.bar, speed)
  const barOf = (position: number): number => Math.floor(position / STEPS_PER_BAR)
  // Only a function gives another pattern further on.
  const isFixed = (bar: number): boolean => Array.isArray(source) || bar === moment.bar
  const bars = [...new Set(places.map(({ position }) => barOf(position)))]
  const patterns = new Map(bars.map(bar => [bar, isFixed(bar) ? here : patternAt(bar)]))

  return places.flatMap(({ position, tick }, count) => {
    const pattern = patterns.get(barOf(position)) ?? []
    const step = position % pattern.length
    const value = pattern[step]
    const sounds = isHit(value)
      && survivesDegrade(part, count, moment)
      && passesMask(part, tick, moment)
      && passesChance(part, step, position, moment)
    if (!sounds) return []
    return [{ value, step, order: pattern.slice(0, step).filter(isHit).length, beats: startTimes(part, { tick, count, speed }, moment) }]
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
