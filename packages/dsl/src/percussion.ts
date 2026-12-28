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
  Hihat909Props, HihatOpen909Props, CrashProps, RideProps, TomProps, CongaProps, RimshotProps, ShakerProps, TambourineProps,
  Clap909Props, Cowbell808Props, KickHardstyleProps, KickHardcoreProps,
  Snare808Props, Clap808Props, Tom808Props, Conga808Props, Rimshot808Props, Claves808Props, Maracas808Props, Cymbal808Props,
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

// ── TR-808 ────────────────────────────────────────────────────────────────────

/**
 * A snare like a TR-808: two tones and the rattle of the wires.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Snare808('- x - x').snappy(0.7)
 * Snare808({ brightness: 0.8, decay: 0.3 })
 * ```
 */
export const Snare808 = (hits?: number | string | Snare808Props): ChainablePart => Snare(hits).model('808')

/**
 * A clap like a TR-808.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Clap808('- x - x').room(0.2)
 * ```
 */
export const Clap808 = (hits?: number | string | Clap808Props): ChainablePart => drum('clap808', hits)

/**
 * A tom like a TR-808: low, middle or high. It plays notes too.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Tom808('---- ---- --x- x-x-').sound('low')
 * Tom808('x*3').sound('high mid low')
 * ```
 */
export const Tom808 = (hits?: number | string | Tom808Props): ChainablePart => drum('tom808', hits)

/**
 * A conga like a TR-808: low, middle or high. It plays notes too. `Conga` starts higher and falls to its pitch.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Conga808('x--x --x-').sound('high')
 * Conga808('x x*2').sound('low high')
 * ```
 */
export const Conga808 = (hits?: number | string | Conga808Props): ChainablePart => drum('conga808', hits)

/**
 * The edge of a snare hit by a stick, like a TR-808: a short, hard click.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Rimshot808('---x --x- ---x --x-')
 * ```
 */
export const Rimshot808 = (hits?: number | string | Rimshot808Props): ChainablePart => drum('rimshot808', hits)

/**
 * Two sticks of wood hit together, like a TR-808.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Claves808('x--x --x- --x- x---')
 * ```
 */
export const Claves808 = (hits?: number | string | Claves808Props): ChainablePart => drum('claves808', hits)

/**
 * Maracas like a TR-808: a very short hiss.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Maracas808('x*16').vel('1 .4')
 * ```
 */
export const Maracas808 = (hits?: number | string | Maracas808Props): ChainablePart => drum('maracas808', hits)

/**
 * A cymbal like a TR-808, which rings for a few seconds.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Cymbal808('x').decay(3)
 * Cymbal808({ brightness: 0.9 })
 * ```
 */
export const Cymbal808 = (hits?: number | string | Cymbal808Props): ChainablePart => drum('cymbal808', hits)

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

// ── Hihat909 ───────────────────────────────────────────────────────────────────

/**
 * A closed hi-hat like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Hihat909(8).vol(0.5).chokeGroup('hats')
 * ```
 */
export const Hihat909 = (hits?: number | string | Hihat909Props): ChainablePart => HiHat(hits).model('909')

// ── HihatOpen909 ───────────────────────────────────────────────────────────────

/**
 * An open hi-hat like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * HihatOpen909('--x- --x- --x- --x-').vol(0.4)
 * ```
 */
export const HihatOpen909 = (hits?: number | string | HihatOpen909Props): ChainablePart => HiHat(hits).model('909').open()

// ── Crash ──────────────────────────────────────────────────────────────────────

/**
 * A crash cymbal like a TR-909, for the first beat of a part.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Crash('x').vol(0.5)
 * Crash({ decay: 2 })
 * ```
 */
export const Crash = (hits?: number | string | CrashProps): ChainablePart =>
  drum('crash', hits)

// ── Ride ───────────────────────────────────────────────────────────────────────

/**
 * A ride cymbal like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Ride('--x- --x- --x- --x-').vol(0.4)
 * Ride({ bell: 0.8 })
 * ```
 */
export const Ride = (hits?: number | string | RideProps): ChainablePart =>
  drum('ride', hits)

// ── Tom ────────────────────────────────────────────────────────────────────────

/**
 * A tom like a TR-909. It plays notes too, for low, middle and high ones.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Tom('---- ---- --x- x-x-')
 * Tom('c3 a2 f2')
 * ```
 */
export const Tom = (hits?: number | string | TomProps): ChainablePart =>
  drum('tom', hits)

// ── Conga ──────────────────────────────────────────────────────────────────────

/**
 * A conga like a TR-808. It plays notes too, for low, middle and high ones.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Conga('x--x --x-')
 * Conga('g3 c4 g#4')
 * ```
 */
export const Conga = (hits?: number | string | CongaProps): ChainablePart =>
  drum('conga', hits)

// ── Rimshot ────────────────────────────────────────────────────────────────────

/**
 * The edge of a snare hit by a stick, like a TR-909.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Rimshot('---x --x- ---x --x-')
 * ```
 */
export const Rimshot = (hits?: number | string | RimshotProps): ChainablePart =>
  drum('rimshot', hits)

// ── Shaker ─────────────────────────────────────────────────────────────────────

/**
 * A shaker: soft at first, and over in no time.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Shaker(16).vol(0.4)
 * ```
 */
export const Shaker = (hits?: number | string | ShakerProps): ChainablePart =>
  drum('shaker', hits)

// ── Tambourine ─────────────────────────────────────────────────────────────────

/**
 * A tambourine.
 *
 * @param hits - Its hits as text, e.g. `'x--- x---'`, or how many to spread over the bar, or its options. Its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Tambourine('---- x--- ---- x---')
 * ```
 */
export const Tambourine = (hits?: number | string | TambourineProps): ChainablePart =>
  drum('tambourine', hits)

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
