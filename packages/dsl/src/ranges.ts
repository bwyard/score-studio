// The range of a setting, in one place for every way to write it.

import { ScoreError } from '@score/core'

/** The numbers that a setting takes. */
export type Range = {
  readonly least: number
  readonly most: number
  /** What the numbers count, as in `beats a minute`. Nothing without it. */
  readonly unit?: string
  /** Where the engine stops: outside of this a number sounds like the nearest end. All of the range without it. */
  readonly heard?: readonly [least: number, most: number]
}

/** The range of each setting that several commands or lines share. */
export const RANGES = {
  /** The engine plays no other tempo. */
  tempo:    { least: 10, most: 1000, unit: 'beats a minute' },
  /** A clap and a cowbell play less than 100 as 100, and a snare all of it. */
  tone:     { least: 20, most: 20_000, unit: 'Hz' },
  echoTime: { least: 0, most: 10, unit: 'seconds', heard: [0, 5] },
  feedback: { least: 0, most: 0.99, heard: [0, 0.95] },
} as const satisfies Readonly<Record<string, Range>>

/** Longer values are cut off, so that the error stays readable. */
const LONGEST = 40

const shown = (value: unknown): string => {
  if (typeof value === 'function') return 'a function'
  if (typeof value === 'object' && value !== null) return 'a list or an object'
  if (typeof value !== 'string') return String(value)
  return `'${value.length > LONGEST ? `${value.slice(0, LONGEST)}…` : value}'`
}

const pastTheEnd = ({ most, heard }: Range): string =>
  heard === undefined || heard[1] === most ? '' : ` More than ${String(heard[1])} sounds the same.`

/** How an error calls a setting. */
type Wording = {
  /** What the song calls it. */
  readonly setting: string
  /** How to write it. */
  readonly example: string
  /** What it takes instead of a number. Nothing without it. */
  readonly or?: string
}

/**
 * Check a number against the range of its setting.
 *
 * @param range - The range, one of {@link RANGES}.
 * @param value - What the song wrote.
 * @param wording - How the error calls the setting, and how to write it.
 * @returns The number, as it was.
 * @throws `ScoreError` that names the setting, the value and the range.
 */
export const inRange = (range: Range, value: unknown, { setting, example, or }: Wording): number => {
  const { least, most, unit } = range
  if (typeof value === 'number' && value >= least && value <= most) return value
  const numbers = `${String(least)} to ${String(most)}${unit === undefined ? '' : ` ${unit}`}`
  const fix = `Use a number from ${numbers}${or === undefined ? '' : `, or ${or}`}, e.g. ${example}.${pastTheEnd(range)}`
  throw ScoreError(`${setting} cannot be ${shown(value)}. ${fix}`, { received: value, fix, docs: '' })
}
