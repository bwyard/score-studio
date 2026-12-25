import type { Curve, Movement, TrackPlan, Wave } from '@score/bar-plan'
import { WobbleBass } from '@score/dsl'
import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { logisticSequence, lorenzStep } from '@score/math'
import type { LorenzState } from '@score/math'
import { comesIn } from './mix.js'
import { hash, roll } from './random.js'
import { BEATS_PER_BAR } from './steps.js'
import { originsOf, rampKind } from './starts.js'
import type { Origin, Starts } from './starts.js'
import type { Line, SourceTrack } from './tracks.js'

type Written = NonNullable<PartDescriptor['_modulations']>[number]
type Setting = Written['param']
type Source = Written['source']
type Params<Name extends Source['source']> = Extract<Source, { readonly source: Name }>['params']
type Range = Pick<Movement, 'low' | 'high'>

/** Points of a curve in each bar. */
const POINTS = 16

const OCTAVES_EACH_WAY = 2

const LEVELS: Readonly<Record<Setting, Movement['setting']>> = {
  volume: 'level', pan: 'pan', pitch: 'pitch', filter: 'filter', resonance: 'resonance', modIndex: 'index', detune: 'detune', drive: 'drive',
}

const down = (depth: number): Range => ({ low: Math.max(0, 1 - depth), high: 1 })

/** How far a source of some depth moves each setting. Pan, pitch and filter go both ways, the others only down. */
const RANGES: Readonly<Record<Setting, (depth: number) => Range>> = {
  volume: down, resonance: down, modIndex: down, detune: down, drive: down,
  pan:    depth => ({ low: -depth, high: depth }),
  pitch:  depth => ({ low: -depth, high: depth }),
  filter: depth => ({ low: -OCTAVES_EACH_WAY * depth, high: OCTAVES_EACH_WAY * depth }),
}

/** A ramp ends where the setting was written. */
const RAMPS: Readonly<Record<Setting, Range>> = {
  volume: { low: 0, high: 1 }, resonance: { low: 0, high: 1 }, modIndex: { low: 0, high: 1 }, detune: { low: 0, high: 1 }, drive: { low: 0, high: 1 },
  pan:    { low: -1, high: 1 },
  pitch:  { low: -12, high: 0 },
  filter: { low: -2 * OCTAVES_EACH_WAY, high: 0 },
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))
const tidy = (value: number): number => Math.round(clamp(value) * 1e6) / 1e6
const fraction = (value: number): number => value - Math.floor(value)

const curve = (height: (point: number) => number, lines = POINTS): Curve =>
  ({ points: Array.from({ length: lines + 1 }, (_, point) => tidy(height(point))) })

/** From -1 to 1, as from 0 to 1. */
const raised = (value: number): number => (value + 1) / 2

/** The turns before this bar are counted, not remembered, so a wave goes on across bars and edits. */
const wave = (shape: Wave['shape'], turns: number, start: number, bar: number): Wave =>
  ({ shape, phase: fraction(start + turns * bar), turns })

const rising = (bars: number, since: number): Curve => {
  const height = (at: number): number => bars === 0 ? 1 : (since + at) / bars
  const isStraight = Number.isInteger(bars)
  return isStraight ? curve(height, 1) : curve(point => height(point / (4 * POINTS)), 4 * POINTS)
}

/** Shorter steps than this keep the attractor from flying apart. */
const LONGEST_STEP = 0.02
/** `speed` is the time that passes in each 64th of a bar. */
const SPEEDS_PER_POINT = 64 / POINTS

/** Middle and reach of each axis, which grow with `r` as the attractor does. */
const heightOf = ({ r, b, axis }: Params<'lorenz'>): (state: { readonly x: number; readonly y: number; readonly z: number }) => number => {
  const wing = Math.sqrt(b * Math.max(0, r - 1))
  if (wing === 0) return () => 0.5
  const reach = { x: 2.4 * wing, y: 3.2 * wing, z: Math.max(1, r - 1) }[axis]
  return state => raised((axis === 'z' ? state.z - reach : state[axis]) / reach)
}

/** Where the attractor was at the start of a bar. Only there to save time: without it every bar gives the same, but slower. */
const reached = new Map<string, { readonly bar: number; readonly state: LorenzState }>()
const MOST_REACHED = 64

const range = (length: number): ReadonlyArray<number> => Array.from({ length }, (_, i) => i)

const storm = (params: Params<'lorenz'>, bar: number): Curve => {
  const { r, sigma, b, speed } = params
  const time = speed * SPEEDS_PER_POINT
  const steps = Math.max(1, Math.ceil(time / LONGEST_STEP))
  const constants = { rho: r, sigma, beta: b }
  const point = (state: LorenzState): LorenzState => range(steps).reduce(now => lorenzStep(now, time / steps, constants), state)
  const whole = (state: LorenzState): LorenzState => range(POINTS).reduce(point, state)

  const key = [r, sigma, b, speed].join()
  const known = reached.get(key)
  const from = known !== undefined && known.bar <= bar ? known : { bar: 0, state: { x: 0.1, y: 0, z: 0 } }
  const first = range(bar - from.bar).reduce(whole, from.state)
  if (reached.size >= MOST_REACHED) reached.clear()
  reached.set(key, { bar, state: first })

  const states = range(POINTS).reduce<ReadonlyArray<LorenzState>>((all, i) => [...all, point(all[i] ?? first)], [first])
  const height = heightOf(params)
  return curve(i => height(states[i] ?? first))
}

/** Terms smaller than this cannot be heard. */
const NEGLIGIBLE = 1e-3
/** Keeps nearly all of the wandering within reach. */
const CALM = 0.4

/**
 * An Ornstein-Uhlenbeck process, written as a sum: every past nudge, less for each step ago. So any bar can be worked
 * out without the ones before it.
 */
const wandering = ({ theta }: Params<'ou'>, seed: number, bar: number): Curve => {
  const kept = Math.exp(-theta)
  const terms = Math.ceil(Math.log(NEGLIGIBLE) / -theta)
  // Nudges between -1 and 1 have a variance of 1/3, and the sum has that times 1 / (1 - kept²).
  const scale = Math.sqrt(3 * (1 - kept * kept)) * CALM
  const nudge = (step: number): number => 2 * roll(seed, step) - 1
  const at = (step: number): number => Array.from({ length: terms }, (_, ago) => kept ** ago * nudge(step - ago)).reduce((a, b) => a + b, 0)
  return curve(point => raised(scale * at(bar * POINTS + point)))
}

const chaos = ({ r, seed }: Params<'logistic'>, bar: number): Curve => {
  const next = logisticSequence(r, seed)
  const values = Array.from({ length: (bar + 1) * POINTS + 1 }, next)
  return curve(point => values[bar * POINTS + point] ?? 0)
}

type Place = { readonly bar: number; readonly bpm: number; readonly since: () => number; readonly seed: number }

const planned = ({ param, source }: Written, { bar, bpm, since, seed }: Place): Range & { readonly source: Movement['source'] } => {
  const ranged = RANGES[param]
  const turnsAt = (rate: number): number => rate * BEATS_PER_BAR * 60 / bpm
  switch (source.source) {
    case 'lfo': {
      const { rate, depth, shape, phase = 0, per } = source.params
      return { ...ranged(depth), source: wave(shape, per === 'bar' ? rate : turnsAt(rate), phase, bar) }
    }
    case 'sine': {
      const { rate, depth, phaseOffset } = source.params
      return { ...ranged(depth), source: wave('sine', turnsAt(rate), phaseOffset / (2 * Math.PI), bar) }
    }
    case 'ramp': {
      const { bars, loop } = source.params
      return { ...RAMPS[param], source: loop ? wave('sawtooth', 1 / bars, 0, bar) : rising(bars, since()) }
    }
    case 'lorenz':   return { ...ranged(1), source: storm(source.params, bar) }
    case 'ou':       return { ...ranged(source.params.sigma), source: wandering(source.params, seed, bar) }
    case 'logistic': return { ...ranged(1), source: chaos(source.params, bar) }
  }
}

/** A wobble bass wobbles twice a beat, unless the song moves its filter in another way. */
const WOBBLING = WobbleBass().wobble(8)._modulations ?? []

const movementsOf = ({ instrumentType, _modulations: written = [] }: PartDescriptor): ReadonlyArray<Written> =>
  instrumentType === 'wobble' && !written.some(({ param }) => param === 'filter') ? [...written, ...WOBBLING] : written

/** The settings of a track that move by themselves in this bar. */
export const movementOf = (
  source: SourceTrack, tracks: ReadonlyArray<SourceTrack>, song: SongDefinition, starts: Starts,
): Pick<TrackPlan, 'movement'> => {
  const { part, moment } = source
  const written = movementsOf(part)
  if (written.every(({ isForLayers }) => isForLayers === true)) return {}
  const { bar, bpm, seed } = moment
  const look = ({ at }: Line): PartDescriptor => at(bar)
  const ramps = originsOf(source, look, rampKind)
  // Counted for each setting and source, so another movement does not send a wandering one along another path.
  const kinds = originsOf(source, look, ({ param, source }) => `${param}/${source.source}`)
  /** The track that a movement counts its bars with. */
  const ownerOf = ({ line }: Origin): SourceTrack =>
    line === source ? source : tracks.find(({ id }) => id === `${line.id}/all`) ?? source
  const since = (origin: Origin | undefined) => (): number =>
    bar - (origin === undefined ? 0 : Math.max(comesIn(song, ownerOf(origin), tracks, bar), starts[origin.key] ?? 0))
  return {
    movement: written.flatMap((one, index) => {
      if (one.isForLayers === true) return []
      const { key = '', line } = kinds[index] ?? {}
      return [{ setting: LEVELS[one.param], ...planned(one, { bar, bpm, since: since(ramps[index]), seed: hash(`${String(line?.moment.seed ?? seed)}/${key}`) }) }]
    }),
  }
}
