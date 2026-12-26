// What a value in a song can be, and what the song is told when it is something else.

import { ScoreError } from '@score/core'

/** Whether a value is what a command takes. */
export type Check<T> = (value: unknown) => value is T

/** A number from `least` to `most`. NaN is none. */
export const isNumber = (least = -Infinity, most = Infinity): Check<number> =>
  (value): value is number => typeof value === 'number' && value >= least && value <= most

/** A whole number from `least` to `most`. */
export const isWhole = (least = -Infinity, most = Infinity): Check<number> =>
  (value): value is number => isNumber(least, most)(value) && Number.isInteger(value)

/** Text with something in it. */
export const isText: Check<string> = (value): value is string => typeof value === 'string' && value !== ''

/** One of some words. */
export const isOneOf = <T extends string>(choices: ReadonlyArray<T>): Check<T> =>
  (value): value is T => choices.some(choice => choice === value)

/** Longer values are cut off, so that the error stays readable. */
const LONGEST = 40

/** A value, as an error shows it. */
export const shown = (value: unknown): string => {
  if (typeof value === 'function') return 'a function'
  if (typeof value === 'object' && value !== null) return Array.isArray(value) ? 'a list' : 'an object'
  if (typeof value !== 'string') return String(value)
  return `'${value.length > LONGEST ? `${value.slice(0, LONGEST)}…` : value}'`
}

const refuse = (received: unknown, problem: string, fix: string): never => {
  throw ScoreError(`${problem}. ${fix}`, { received, fix, docs: '' })
}

/**
 * The value, if it is what the command takes.
 *
 * @param check - What it takes.
 * @param value - What the song wrote.
 * @param method - The command, as it was typed.
 * @param fix - How to write it.
 * @throws `ScoreError` that names the command and the value.
 */
export const checked = <T>(check: Check<T>, value: unknown, method: string, fix: string): T =>
  check(value) ? value : refuse(value, `${method}() cannot be ${shown(value)}`, fix)

/**
 * A copy of a list, if it has something in it and every item is what the command takes.
 *
 * @param check - What each item can be.
 * @param value - What the song wrote.
 * @param method - The command, as it was typed.
 * @param fix - How to write it.
 * @throws `ScoreError` that names the command, and the first item that is wrong.
 */
export const checkedList = <T>(check: Check<T>, value: unknown, method: string, fix: string): T[] => {
  if (!Array.isArray(value)) return refuse(value, `${method}() cannot be ${shown(value)}`, fix)
  if (value.length === 0) return refuse(value, `${method}() cannot be an empty list`, fix)
  // A hole in a list is an item too.
  return Array.from<unknown, T>(value, item => check(item) ? item : refuse(value, `${method}() cannot have ${shown(item)} in its list`, fix))
}
