// percussion.ts — Percussion instrument factories for @score/dsl
//
// All factories return ChainablePart via createPart().
// Model aliases (Kick808, Kick909, etc.) are thin wrappers: Kick().model('808').

import { createPart } from './chain.js'
import { euclidean }          from '@score/pattern'
import type { ChainablePart } from './chain.js'
import { fromProps }          from './fromProps.js'
import { patternFields }      from './shape.js'
import type {
  KickProps, SnareProps, HiHatProps,
  Kick808DSLProps, Kick909DSLProps, Hihat808DSLProps, HihatOpen808DSLProps, Snare909DSLProps,
  Clap909Props, Cowbell808Props, KickHardstyleProps, KickHardcoreProps,
} from './types.js'

const drum = (instrumentType: string, hits: number | string | object | undefined): ChainablePart =>
  createPart({
    instrumentType,
    ...(typeof hits === 'object' ? fromProps(hits) : {}),
    ...(typeof hits === 'string' ? patternFields(hits, instrumentType) : {}),
    ...(typeof hits === 'number' ? { _pattern: euclidean(hits, 16) } : {}),
  })

// ── Kick ──────────────────────────────────────────────────────────────────────

/**
 * A short, round kick.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Kick(4)
 * Kick('x--- x--- x--- x-x-')
 * ```
 */
export const Kick = (hits?: number | string | KickProps): ChainablePart =>
  drum('kick', hits)

// ── Snare ─────────────────────────────────────────────────────────────────────

/**
 * A snare.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Snare('---- x--- ---- x-x-').vol(0.7)
 * ```
 */
export const Snare = (hits?: number | string | SnareProps): ChainablePart =>
  drum('snare', hits)

// ── HiHat ─────────────────────────────────────────────────────────────────────

/**
 * A closed hi-hat, or an open one with `{ open: true }`.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * HiHat(8).vol(0.4)
 * HiHat({ pattern: [0, 0, 1, 0], open: true })
 * ```
 */
export const HiHat = (hits?: number | string | HiHatProps): ChainablePart =>
  drum('hihat', hits)

// ── Model aliases ─────────────────────────────────────────────────────────────

/**
 * A deep kick that rings, like a TR-808.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Kick808('x--- --x- --x- ----').decay(0.8)
 * ```
 */
export const Kick808 = (hits?: number | string | Kick808DSLProps): ChainablePart => Kick(hits).model('808')

/**
 * A hard kick with a click, like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Kick909(4).vol(0.85)
 * Kick909({ pattern: [1, 0, 0, 0], clickLevel: 0.6 })
 * ```
 */
export const Kick909 = (hits?: number | string | Kick909DSLProps): ChainablePart => Kick(hits).model('909')

/**
 * A closed hi-hat like a TR-808.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Hihat808(8).vol(0.5).chokeGroup('hats')
 * ```
 */
export const Hihat808 = (hits?: number | string | Hihat808DSLProps): ChainablePart => HiHat(hits).model('808')

/**
 * An open hi-hat like a TR-808.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * HihatOpen808('--x- --x- --x- --x-').vol(0.3)
 * ```
 */
export const HihatOpen808 = (hits?: number | string | HihatOpen808DSLProps): ChainablePart => HiHat(hits).model('808').open()

/**
 * A snare with a lot of rattle, like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Snare909('- x - x').vol(0.75)
 * Snare909({ toneNoiseRatio: 0.8 })
 * ```
 */
export const Snare909 = (hits?: number | string | Snare909DSLProps): ChainablePart => Snare(hits).model('909')

// ── Clap909 ───────────────────────────────────────────────────────────────────

/**
 * A clap like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Clap909('- x - x').vol(0.8)
 * ```
 */
export const Clap909 = (hits?: number | string | Clap909Props): ChainablePart =>
  drum('clap909', hits)

// ── Cowbell808 ────────────────────────────────────────────────────────────────

/**
 * A cowbell like a TR-808.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Cowbell808('x-x- -x-x').decay(0.4)
 * ```
 */
export const Cowbell808 = (hits?: number | string | Cowbell808Props): ChainablePart =>
  drum('cowbell808', hits)

// ── KickHardstyle ─────────────────────────────────────────────────────────────

/**
 * A distorted kick with a long tail, for hardstyle.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * KickHardstyle('x*4')
 * KickHardstyle({ drive: 12, decay: 0.6 })
 * ```
 */
export const KickHardstyle = (hits?: number | string | KickHardstyleProps): ChainablePart =>
  drum('kickHardstyle', hits)

// ── KickHardcore ─────────────────────────────────────────────────────────────

/**
 * A shorter kick with more distortion, for hardcore at 160 BPM and up.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * KickHardcore('x*4').vol(0.9)
 * ```
 */
export const KickHardcore = (hits?: number | string | KickHardcoreProps): ChainablePart =>
  drum('kickHardcore', hits)
