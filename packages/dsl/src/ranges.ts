// The range of a setting, in one place for every way to write it.

import { ScoreError } from '@score/core'

/** The numbers that a setting takes. */
export type Range = {
  readonly least: number
  readonly most: number
  /** What the numbers count, as in `beats a minute`. */
  readonly unit: string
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
  feedback: { least: 0, most: 0.99, unit: 'as a share of each echo', heard: [0, 0.95] },
} as const satisfies Readonly<Record<string, Range>>

const shown = (value: unknown): string => {
  if (typeof value === 'string') return `'${value}'`
  return typeof value === 'object' && value !== null ? 'a list or an object' : String(value)
}

const pastTheEnd = ({ most, heard }: Range): string =>
  heard === undefined || heard[1] === most ? '' : ` More than ${String(heard[1])} sounds the same.`

/**
 * Check a number against the range of its setting.
 *
 * @param setting - What the song calls it.
 * @param value - What the song wrote.
 * @param range - Its range, one of {@link RANGES}.
 * @param example - How to write it.
 * @returns The number, as it was.
 * @throws `ScoreError` that names the setting, the value and the range.
 */
export const inRange = (setting: string, value: unknown, range: Range, example: string): number => {
  const { least, most, unit } = range
  if (typeof value === 'number' && value >= least && value <= most) return value
  const fix = `Use a number from ${String(least)} to ${String(most)}, ${unit}, e.g. ${example}.${pastTheEnd(range)}`
  throw ScoreError(`${setting} cannot be ${shown(value)}. ${fix}`, { received: value, fix, docs: '' })
}
