import { isPhrase, isRest, placeInText, shiftedPhrase, withSteps } from '@score/dsl'
import type { PartDescriptor, Phrase, TextPlace, Variation } from '@score/dsl'
import { resolvePattern } from '@score/pattern'
import type { PatternInput } from '@score/pattern'
import { chanceFrom, roll, withChance } from './random.js'
import { STEPS_PER_BAR } from './time.js'
import { panOf, partAtFirst, volumeOf } from './values.js'

export const BEATS_PER_BAR = 4
const STEPS_PER_BEAT = 4

/** What a pattern holds at one step: a hit, a rest, a pitch in Hz or a note name. */
export type StepValue = number | string

/** What a part plays: a list or function of steps, or text that has been read. */
export type Source = PatternInput<StepValue> | Phrase

/** Where and when a part is being resolved. */
export type Moment = {
  readonly track: string
  readonly bar: number
  readonly bpm: number
  readonly seed: number
  /** The key of the song, if it has one. */
  readonly key?: string
  /** How many milliseconds after the beat an unmoved note plays, so that others can come before it. */
  readonly lead: number
  /** Whose chances it follows, when that is not its own. */
  readonly chances?: string
}

/** The track whose chances a part follows. */
export const chancesOf = ({ track, chances = track }: Moment): string => chances

/** What `Math.random` follows inside a song's functions: the same bar of the same track always gets the same chances. */
export const chanceKey = (moment: Moment): string => `${String(moment.seed)}/${chancesOf(moment)}/${String(moment.bar)}`

/** One step that sounds. */
export type Hit = {
  readonly value: StepValue
  /** Step number within the pattern. */
  readonly step: number
  /** How many hits come before this one in the pattern. */
  readonly order: number
  /** When it is written, in 16ths from the start of the song. */
  readonly place: number
  /** Start times in beats. More than one when the step stutters. */
  readonly beats: ReadonlyArray<number>
  /** How many beats it lasts, when the text says so. */
  readonly length?: number
  /** Where it was written, if that is known. */
  readonly origin?: Origin
}

/** What somebody wrote to get a note: characters in a text, or a step of a list. */
export type Origin = TextPlace | { readonly list: ReadonlyArray<StepValue>; readonly step: number }

type Pattern = ReadonlyArray<StepValue>
type Transform = (pattern: Pattern) => Pattern

const range = (length: number): ReadonlyArray<number> => Array.from({ length }, (_, i) => i)

export const isHit = (value: StepValue | undefined): value is StepValue => !isRest(value)

/** The list that a function of a song gave back. */
export const listFrom = <T>(word: string, given: ReadonlyArray<T>): ReadonlyArray<T> => {
  const isList: boolean = Array.isArray(given)
  if (!isList) throw new TypeError(`${word} has to give back a list, and gave ${String(given)}`)
  return given
}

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
      listFrom('.apply()', apply(pattern as number[], { bar, bpm, steps: pattern.length, seed }))) satisfies Transform]),
  ]
  return transforms.reduce<Pattern>((pattern, transform) => transform(pattern), written)
}

/** Whether a change is for a bar. `index` gives every change of a part chances of its own. */
const isFor = ({ bars }: Variation, index: string, moment: Moment): boolean => {
  if ('chance' in bars) return chanceFrom(`${chanceKey(moment)}/change-${index}`).random() < bars.chance
  const { n, last = false } = bars
  return moment.bar % n === (last ? n - 1 : 0)
}

/** A function that uses itself in its own change would never end. */
const DEEPEST = 8

const added = <T>(before: ReadonlyArray<T> = [], after: ReadonlyArray<T> = []): ReadonlyArray<T> => after.slice(before.length)

/** One change of a part. The layers it adds remember it, so they keep their track in every bar. */
const changedBy = ({ change }: Pick<Variation, 'change'>, part: PartDescriptor, path: string): PartDescriptor => {
  const next = change(part)
  const { _layers: layers } = next
  const known = part._layers?.length ?? 0
  if (layers === undefined || layers.length <= known) return next
  const marked = layers.map((layer, i) => i < known ? layer : layer._as?.({ _origin: path }) ?? { ...layer, _origin: path })
  return next._as?.({ _layers: marked }) ?? { ...next, _layers: marked }
}

/** Put changes on a part, and then those that they bring with them. `path` tells every change from the others. */
const withChanges = (
  part: PartDescriptor, variations: ReadonlyArray<Variation>, isWanted: (variation: Variation, path: string) => boolean, path: ReadonlyArray<number> = [],
): PartDescriptor =>
  path.length >= DEEPEST ? part : variations.reduce((current, variation, i) => {
    const here = [...path, i]
    if (!isWanted(variation, here.join('.'))) return current
    const next = changedBy(variation, current, here.join('.'))
    return withChanges(next, added(current._every, next._every), isWanted, here)
  }, part)

/** Give the settings that have a value for each bar the one of this bar. It comes last, so a change can replace them all. */
const inItsTurn = (part: PartDescriptor, bar: number): PartDescriptor => {
  if (part._turns === undefined) return part
  const changed = Object.values(part._turns).reduce((current, { values, fields }) => ({ ...current, ...fields(current, values[bar % values.length]) }), part)
  return part._as?.(changed) ?? changed
}

/** The part as it plays in one bar, with every `.every()` that changes this bar applied in the order written. */
export const partInBar = (part: PartDescriptor, moment: Moment): PartDescriptor =>
  withChance(`${chanceKey(moment)}/every`, () =>
    inItsTurn(withChanges(part, part._every ?? [], (variation, path) => isFor(variation, path, moment)), moment.bar))

/** A part with every change at once: whatever a song asks of it in any bar. */
export const withEveryChange = (part: PartDescriptor): PartDescriptor =>
  withChance('variants', () => withChanges(part, part._every ?? [], () => true))

/** What a change made of a part, with every change that it added. */
export const withAddedChanges = (before: PartDescriptor, after: PartDescriptor): PartDescriptor =>
  withChanges(after, added(before._every, after._every), () => true)

const variantsFrom = (part: PartDescriptor, variations: ReadonlyArray<Variation>, path: ReadonlyArray<number> = []): ReadonlyArray<PartDescriptor> =>
  path.length >= DEEPEST ? [] : variations.flatMap((variation, i) => {
    const here = [...path, i]
    const next = changedBy(variation, part, here.join('.'))
    return [next, ...variantsFrom(next, added(part._every, next._every), here)]
  })

/** A part as it is written, and as each `.every()` makes it: whatever some bar may ask for. */
export const variantsOf = (part: PartDescriptor): ReadonlyArray<PartDescriptor> =>
  withChance('variants', () => [part, ...variantsFrom(part, part._every ?? [])])

/** How the notes of a piece differ from what the track has: their level and velocity are multiplied, their place added. */
export type Shift = { readonly level: number; readonly pan: number; readonly velocity: number }

/** What the track has while the notes make the difference, where that is not what its part says. */
type Held = { readonly volume?: number; readonly pan?: number }

/** Notes and rests that a part takes in turn. */
export type Notes = ReadonlyArray<StepValue>

/** A part that a layer goes along with, and the notes it has in this bar. */
export type Lead = {
  readonly part: PartDescriptor
  readonly notes: Notes
  /** Whether it takes its notes one after another, on each hit since the start of the song. */
  readonly takesTurns: boolean
}

/** A piece of a bar, in 16ths from the bar line, and the part as it plays there. */
export type Piece = {
  readonly from: number
  readonly to: number
  readonly part: PartDescriptor
  /** Whether `.mute()` in a chunk keeps it quiet. */
  readonly silent: boolean
  /** For a note that is written at a place, in 16ths from the start of the song. */
  readonly shift: (place: number) => Shift
  /** How many semitones higher the track it is a layer of plays there. */
  readonly bend: (place: number) => number
  /** The same for every piece of a bar. */
  readonly held: Held
  /** For a layer without a rhythm of its own: it only sounds where all of these do. */
  readonly leads: ReadonlyArray<Lead>
}

const NO_SHIFT = (): Shift => ({ level: 1, pan: 0, velocity: 1 })
export const NO_BEND = (): number => 0

/** The engine lets a note be this many times as loud as its track. */
const MOST_ABOVE = 16

/** The level the track has while its pieces have some of their own: its usual one, if every piece can be reached from there. */
const levelFor = (main: number, levels: ReadonlyArray<number>): number => {
  const loudest = Math.max(...levels)
  return loudest > main * MOST_ABOVE ? loudest : main
}

/** The track has one level and one place for the whole bar, so the notes make the difference. */
const carried = (main: PartDescriptor, parts: ReadonlyArray<PartDescriptor>): { readonly held: Held; readonly shiftOf: (part: PartDescriptor) => Shift } => {
  const levels = parts.map(volumeOf)
  const usual = volumeOf(main)
  const isLevelled = levels.some(level => level !== usual)
  const isPlaced = parts.some(part => panOf(part) !== panOf(main))
  const volume = levelFor(usual, levels)
  return {
    held: { ...(isLevelled ? { volume } : {}), ...(isPlaced ? { pan: 0 } : {}) },
    shiftOf: part => ({ level: isLevelled ? volumeOf(part) / volume : 1, pan: isPlaced ? panOf(part) : 0, velocity: 1 }),
  }
}

/** The pieces that `.chunk()` cuts a bar into, with its changes where they are in this bar. */
export const piecesOf = (part: PartDescriptor, moment: Moment): ReadonlyArray<Piece> => {
  const { _chunks: chunks = [] } = part
  if (chunks.length === 0) return [{ from: 0, to: STEPS_PER_BAR, part, silent: false, shift: NO_SHIFT, bend: NO_BEND, held: {}, leads: [] }]
  const windows = chunks.map(({ n, change }, index) => {
    const edge = (piece: number): number => tidy(piece * STEPS_PER_BAR / n)
    return { from: edge(moment.bar % n), to: edge(moment.bar % n + 1), change, path: `chunk-${String(index)}` }
  })
  const edges = [...new Set([0, STEPS_PER_BAR, ...windows.flatMap(({ from, to }) => [from, to])])].sort((a, b) => a - b)
  return withChance(`${chanceKey(moment)}/chunk`, () => {
    const parts = edges.slice(0, -1).map(from => windows.filter(window => window.from <= from && from < window.to).reduce((current, { change, path }) => {
      const next = change(current)
      return inItsTurn(withChanges(next, added(current._every, next._every), (variation, inside) => isFor(variation, `${path}.${inside}`, moment)), moment.bar)
    }, part))
    const { held, shiftOf } = carried(part, parts)
    return parts.map((changed, i) => {
      const shift = shiftOf(changed)
      return { from: edges[i] ?? 0, to: edges[i + 1] ?? STEPS_PER_BAR, part: changed, silent: changed._mute === true && part._mute !== true, shift: () => shift, bend: NO_BEND, held, leads: [] }
    })
  })
}

// ── Where the pattern is ──────────────────────────────────────────────────────

/** Rounding would drop or double a hit on a bar line. A billionth of a 16th is far too short to hear. */
const TINY = 1e-9
const tidy = (tick: number): number => Math.max(0, Math.round(tick * 1e9) / 1e9)

/** One step of the pattern, counted from the start of the song, and when it plays in 16ths from the bar line. */
type Place = { readonly position: number; readonly tick: number }

/** The bars that a sample without a pattern fits. It starts again after them. The rate stays within what the engine plays, and the first one in text counts. */
export const fittedBars = (part: PartDescriptor): number | undefined => {
  const { _pattern, instrumentType } = part
  const { fit, rate = 1 } = partAtFirst(part).props as { readonly fit?: number; readonly rate?: number }
  return instrumentType === 'sample' && _pattern === undefined && fit !== undefined ? fit / Math.min(Math.max(rate, 0.01), 100) : undefined
}

/** The bars one round of the pattern takes, when the song says so. */
export const barsOf = (part: PartDescriptor): number | undefined => part._stretch ?? fittedBars(part)

/** Pattern steps for each 16th note. `.stretch()` picks the speed that makes the pattern fit. */
const speedOf = (part: PartDescriptor, length: number): number => {
  const bars = barsOf(part)
  return (part._speed ?? 1) * (bars === undefined ? 1 : length / (bars * STEPS_PER_BAR))
}

/** The first step at or after a bar line. A bar ends where the next one starts, so no step is lost or played twice. */
const firstAt = (bar: number, speed: number): number => Math.ceil(bar * STEPS_PER_BAR * speed - TINY)

const placesIn = (bar: number, speed: number): ReadonlyArray<Place> => {
  const first = firstAt(bar, speed)
  return range(firstAt(bar + 1, speed) - first)
    .map(i => ({ position: first + i, tick: tidy((first + i) / speed - bar * STEPS_PER_BAR) }))
}

/** A step that may sound, before chance and masks have had their say. */
type Candidate = Place & Pick<Hit, 'value' | 'step' | 'order' | 'length' | 'origin'> & {
  /** How many steps into the bar it is, so the repeats of a short pattern get chances of their own. */
  readonly count: number
  readonly chance?: number
}

// ── Which steps sound ─────────────────────────────────────────────────────────

const survivesDegrade = (part: PartDescriptor, count: number, { bar, seed }: Moment): boolean =>
  part._degrade === undefined || roll(((count * 1237 + bar * 4567) ^ seed) >>> 0) >= part._degrade

/** A mask is laid over the bar, not over the pattern. */
const passesMask = (part: PartDescriptor, tick: number, { bar, seed }: Moment): boolean => {
  const mask = part._mask
  if (mask === undefined) return true
  const sixteenth = Math.floor(tick)
  return Boolean(Array.isArray(mask) ? mask[sixteenth % mask.length] : mask(sixteenth, bar, seed))
}

const survivesOwnChance = ({ chance, position }: Candidate, { seed }: Moment): boolean =>
  chance === undefined || roll(seed ^ 0x5bd1e995, position) < chance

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

/** Every second step moves. Steps are 16ths, or 8ths when nothing is faster. */
const swing = (part: PartDescriptor, tick: number, step: number): number =>
  (tick / step) % 2 === 1 ? (part._swing ?? 0) * 0.5 * step / STEPS_PER_BEAT : 0

/** How many beats a part plays after its written time. */
export const nudge = (part: PartDescriptor, { bpm, lead }: Moment): number => ((part._nudge ?? 0) + lead) * bpm / 60_000

/** How a part moves in one bar. */
type Pace = { readonly speed: number; readonly swung: number }

/** A bar cannot change the one before it, so nothing moves a hit earlier than the bar line. */
const startTimes = (part: PartDescriptor, { tick, count, length }: Candidate, { speed, swung }: Pace, moment: Moment): ReadonlyArray<number> => {
  const start = tick / STEPS_PER_BEAT + swing(part, tick, swung) + jitter(part, count, moment) + nudge(part, moment)
  const times = Math.max(1, part._stutter ?? 1)
  const space = length ?? 1 / (speed * STEPS_PER_BEAT)
  return range(times).map(i => Math.max(0, start + i * space / times))
}

const listCandidates = (part: PartDescriptor, source: PatternInput<StepValue>, moment: Moment): ReadonlyArray<Candidate> => {
  const patternAt = (barInPattern: number): Pattern => patternFor(part, source, moment, barInPattern)
  const here = patternAt(moment.bar)
  if (here.length === 0) return []

  const places = placesIn(moment.bar, speedOf(part, here.length))
  const barOf = (position: number): number => Math.floor(position / STEPS_PER_BAR)
  // Only a function gives another pattern further on.
  const isFixed = (bar: number): boolean => Array.isArray(source) || bar === moment.bar
  const bars = [...new Set(places.map(({ position }) => barOf(position)))]
  const patterns = new Map(bars.map(bar => [bar, isFixed(bar) ? here : patternAt(bar)]))

  // A command that made another list out of it leaves no step to point at.
  const originIn = (pattern: Pattern, step: number): Pick<Hit, 'origin'> => pattern === source ? { origin: { list: pattern, step } } : {}

  return places.flatMap(({ position, tick }, count) => {
    const pattern = patterns.get(barOf(position)) ?? []
    const step = position % pattern.length
    const value = pattern[step]
    return isHit(value) ? [{ value, step, position, tick, count, order: pattern.slice(0, step).filter(isHit).length, ...originIn(pattern, step) }] : []
  })
}

/** Text with the commands that work on its steps applied. */
const phraseFor = ({ _phase: phase, _applyFn: apply }: PartDescriptor, phrase: Phrase, { bar, bpm, seed }: Moment): Phrase => {
  const turned = phase === undefined ? phrase : shiftedPhrase(phrase, -phase * phrase.bars * STEPS_PER_BAR)
  if (apply === undefined) return turned
  return withSteps(turned, steps => listFrom('.apply()', apply(steps as number[], { bar, bpm, steps: steps.length, seed })))
}

/** Fine enough to give every common division a whole number, which chances need. */
const POSITIONS_PER_STEP = 12

const phraseCandidates = (part: PartDescriptor, source: Phrase, moment: Moment): ReadonlyArray<Candidate> => {
  const phrase = phraseFor(part, source, moment)
  const total = phrase.bars * STEPS_PER_BAR
  const speed = speedOf(part, total)
  const from = moment.bar * STEPS_PER_BAR * speed - TINY
  const to = from + STEPS_PER_BAR * speed
  const first = Math.floor(from / total)
  const found = range(Math.floor(to / total) - first + 1)
    .flatMap(i => phrase.events.map((event, order) => ({ ...event, order, place: (first + i) * total + event.at, origin: placeInText(event) })))
    .filter(({ place }) => place >= from && place < to)
  // The notes of a chord count as one step, so chance and jitter treat them alike.
  const places = [...new Set(found.map(({ place }) => tidy(place)))]
  return found.map(({ value, at, length, chance, order, place, origin }) => ({
    value,
    step: Math.floor(at + TINY),
    position: Math.round(place * POSITIONS_PER_STEP),
    tick: tidy(place / speed - moment.bar * STEPS_PER_BAR),
    count: places.indexOf(tidy(place)),
    order,
    length: tidy(length / speed) / STEPS_PER_BEAT,
    ...(chance === undefined ? {} : { chance }),
    ...(origin === undefined ? {} : { origin }),
  }))
}

/** A row of 8ths swings in 8ths. Lists always swing in 16ths. */
const swungStep = (source: Source, candidates: ReadonlyArray<Candidate>): number =>
  isPhrase(source) && candidates.every(({ tick }) => tick % 2 === 0) ? 2 : 1

const findHits = (part: PartDescriptor, source: Source, moment: Moment): ReadonlyArray<Hit> => {
  const candidates = isPhrase(source) ? phraseCandidates(part, source, moment) : listCandidates(part, source, moment)
  const pace = { speed: part._speed ?? 1, swung: swungStep(source, candidates) }
  return candidates.filter(candidate => {
    const { step, position, tick, count } = candidate
    return survivesDegrade(part, count, moment)
      && survivesOwnChance(candidate, moment)
      && passesMask(part, tick, moment)
      && passesChance(part, step, position, moment)
  }).map(candidate => {
    const { value, step, order, tick, length, origin } = candidate
    return {
      value, step, order, place: moment.bar * STEPS_PER_BAR + tick, beats: startTimes(part, candidate, pace, moment),
      ...(length === undefined ? {} : { length }), ...(origin === undefined ? {} : { origin }),
    }
  })
}

/** Whether a pattern has the same hits each time it comes round, so that nobody has to go through the bars to count them. */
const isRegular = (part: PartDescriptor, source: Source): boolean =>
  [part._degrade, part._stepProb, part._mask, part._applyFn].every(chance => chance === undefined)
  && (isPhrase(source) ? source.events.every(({ chance }) => chance === undefined) : Array.isArray(source))

/** How many hits a part has before a bar. `undefined` when only playing every bar can tell. */
export const hitsUntil = (part: PartDescriptor, source: Source, moment: Moment): number | undefined => {
  if (!isRegular(part, source)) return undefined
  if (isPhrase(source)) {
    const { bars, events } = phraseFor(part, source, moment)
    const total = bars * STEPS_PER_BAR
    const until = moment.bar * STEPS_PER_BAR * speedOf(part, total) - TINY
    const rounds = Math.floor(until / total)
    return rounds * events.length + events.filter(({ at }) => at < until - rounds * total).length
  }
  const hits = patternFor(part, source, moment, 0).map(isHit)
  if (hits.length === 0) return 0
  const steps = firstAt(moment.bar, speedOf(part, hits.length))
  const count = (some: ReadonlyArray<boolean>): number => some.filter(Boolean).length
  return Math.floor(steps / hits.length) * count(hits) + count(hits.slice(0, steps % hits.length))
}

/**
 * Work out which steps of a part sound in one bar, and when.
 *
 * @param part   - The part to play.
 * @param source - Its pattern, or the instrument's default.
 * @param moment - Track, bar, tempo and seed.
 * @returns The hits in playing order.
 */
export const hitsInBar = (part: PartDescriptor, source: Source, moment: Moment): ReadonlyArray<Hit> =>
  withChance(chanceKey(moment), () => findHits(part, source, moment))
