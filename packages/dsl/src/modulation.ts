// Sources of movement. Each one is plain data that names a function of the time in the song.
// The resolver works out what it does in a bar (packages/resolver/src/movement.ts).

import { validateAxis, validateShape, validateWithin } from './validators.js'

/** A source of movement, made by `lfo()`, `sine()`, `ramp()`, `lorenz()`, `ou()` or `logistic()`. */
export type ModulationDescriptor =
  | Moving<'lfo', { readonly rate: number; readonly depth: number; readonly shape: 'sine' | 'triangle' | 'square' | 'sawtooth'; readonly phase?: number; readonly per?: 'bar' }>
  | Moving<'sine', { readonly rate: number; readonly depth: number; readonly phaseOffset: number }>
  | Moving<'ramp', { readonly bars: number; readonly loop: boolean }>
  | Moving<'lorenz', { readonly r: number; readonly sigma: number; readonly b: number; readonly speed: number; readonly axis: 'x' | 'y' | 'z' }>
  | Moving<'ou', { readonly theta: number; readonly sigma: number }>
  | Moving<'logistic', { readonly r: number; readonly seed: number }>

type Moving<Source extends string, Params> = {
  readonly _type: 'ModulationDescriptor'
  /** Which function it is. */
  readonly source: Source
  /** The settings of the function. */
  readonly params: Params
}

const mod = <Source extends string, Params>(source: Source, params: Params): Moving<Source, Params> =>
  ({ _type: 'ModulationDescriptor', source, params })

const RATE = [0.01, 50] as const
const DEPTH = [0, 24] as const

/**
 * A wave that goes up and down. It does not follow the tempo. A sine and a triangle start in the middle, a square
 * starts high, and a sawtooth rises from low.
 *
 * @param rate - Times a second, from 0.01 to 50. 1 without it.
 * @param depth - How far it goes. In semitones for pitch, up to 24, and from 0 to 1 for everything else. 1 without it.
 * @param shape - `'sine'`, `'triangle'`, `'square'` or `'sawtooth'`. A sine without it.
 *
 * @example
 * ```ts
 * Bass303('C2').modulate('filter', lfo(0.25))
 * Synth('saw', 'A3').modulate('pan', lfo(0.5, 0.8, 'triangle'))
 * ```
 */
export const lfo = (
  rate = 1,
  depth = 1,
  shape: 'sine' | 'triangle' | 'square' | 'sawtooth' = 'sine',
): ModulationDescriptor => mod('lfo', {
  rate: validateWithin('lfo', rate, RATE), depth: validateWithin('lfo', depth, DEPTH), shape: validateShape(shape),
})

/**
 * The same as `lfo()` with a sine, and a place to start.
 *
 * @param rate - Times a second, from 0.01 to 50. 1 without it.
 * @param depth - How far it goes, as in `lfo()`. 1 without it.
 * @param phaseOffset - Where it starts, in radians, from -1000 to 1000. 0 without it, which is the middle.
 *
 * @example
 * ```ts
 * Synth('saw', 'C3').modulate('pitch', sine(0.1, 12))
 * ```
 */
export const sine = (rate = 1, depth = 1, phaseOffset = 0): ModulationDescriptor => mod('sine', {
  rate: validateWithin('sine', rate, RATE), depth: validateWithin('sine', depth, DEPTH),
  phaseOffset: validateWithin('sine', phaseOffset, [-1000, 1000]),
})

/**
 * Rise over a number of bars, then stay. Volume rises from silence, the filter from four octaves down, and pitch from
 * one octave down, all to where they were set. Pan goes from left to right.
 *
 * @param bars - How long it takes, counted from the bar where the part comes in, from 0 to 10000. 8 without it.
 * @param loop - `true` starts again each time, counted from the start of the song, and needs at least 0.01 bars. `false` without it.
 *
 * @example
 * ```ts
 * Bass303('a2').modulate('filter', ramp(16))
 * ```
 */
export const ramp = (bars = 8, loop = false): ModulationDescriptor =>
  mod('ramp', { bars: validateWithin('ramp', bars, loop ? [0.01, 10_000] : [0, 10_000]), loop })

/**
 * Chaos that never repeats, and is still the same every time the song plays: the Lorenz attractor.
 * `axis` picks one of its three outputs. They move together, so two settings can follow the same storm.
 *
 * @param opts - `speed`: how fast, from 0 to 0.1. 0.01 without it, about one turn a bar. `axis`: `'x'`, `'y'` or `'z'`. `'x'` without it.
 *   The constants of the attractor are `r`: from 0 to 100, 28 without it, `sigma`: from 0 to 50, 10 without it, and `b`: from 0 to 10, 2.667 without it.
 *
 * @example
 * ```ts
 * Bass303('C2').modulate('filter', lorenz({ speed: 0.02 }))
 * Synth('saw', 'a3').modulate('volume', lorenz({ axis: 'y' }))
 * ```
 */
export const lorenz = (opts: { r?: number; sigma?: number; b?: number; speed?: number; axis?: 'x' | 'y' | 'z' } = {}): ModulationDescriptor => {
  const { r = 28, sigma = 10, b = 2.667, speed = 0.01, axis = 'x' } = opts
  return mod('lorenz', {
    r: validateWithin('lorenz', r, [0, 100]), sigma: validateWithin('lorenz', sigma, [0, 50]), b: validateWithin('lorenz', b, [0, 10]),
    speed: validateWithin('lorenz', speed, [0, 0.1]), axis: validateAxis(axis),
  })
}

/**
 * Wander at random, but always back towards the middle: an Ornstein-Uhlenbeck process. It follows the song's seed.
 *
 * @param theta - How quickly it turns back, for each 16th note. `0.05` is lazy, `1` is nervous. From 0.01 to 10. 0.3 without it.
 * @param sigma - The furthest it goes, as the depth of `lfo()`. 1 without it.
 *
 * @example
 * ```ts
 * Synth('saw', 'C3').modulate('pan', ou(0.3))
 * ```
 */
export const ou = (theta = 0.3, sigma = 1): ModulationDescriptor =>
  mod('ou', { theta: validateWithin('ou', theta, [0.01, 10]), sigma: validateWithin('ou', sigma, DEPTH) })

/**
 * A new value on every 16th note from the logistic map, `x → r·x·(1-x)`, with straight lines in between.
 *
 * @param r - From 0 to 3.99. Below 3 it settles, from 3.57 it is chaos. 3.9 without it.
 * @param seed - The first value, from 0.01 to 0.99. 0.5 without it.
 *
 * @example
 * ```ts
 * Kick(4).modulate('volume', logistic(3.9))
 * ```
 */
export const logistic = (r = 3.9, seed = 0.5): ModulationDescriptor =>
  mod('logistic', { r: validateWithin('logistic', r, [0, 3.99]), seed: validateWithin('logistic', seed, [0.01, 0.99]) })
