import { shareOf } from '@score/edits'
import type { Control } from '@score/edits'

const THOUSAND = 1000

const short = (value: number): string => String(Number(value.toPrecision(3)))

const WITH_UNIT: Readonly<Record<string, (value: number) => string>> = {
  Hz: value => Math.abs(value) >= THOUSAND ? `${short(value / THOUSAND)} kHz` : `${short(value)} Hz`,
  s: value => value < 1 ? `${short(value * THOUSAND)} ms` : `${short(value)} s`,
  semitones: value => `${value > 0 ? '+' : ''}${short(value)} st`,
}

/**
 * The number of a control in as few letters as there is room for.
 *
 * @param control - The control.
 * @returns The number with its unit, or a dash when nothing says a number.
 */
export const amountOf = ({ reading, unit = '' }: Control): string => {
  if (reading.is === 'code') return 'in code'
  if (reading.value === undefined) return '–'
  return WITH_UNIT[unit]?.(reading.value) ?? short(reading.value)
}

/** A filter that nobody set lets everything through, so it is as good as open. */
const OPEN = new Set(['cut'])

/**
 * How far a control is turned.
 *
 * @param control - The control.
 * @returns From 0 to 1.
 */
export const turnedTo = (control: Control): number => {
  const { reading, command } = control
  if (reading.is === 'code' || reading.value === undefined) return Number(OPEN.has(command))
  return shareOf(control, reading.value)
}

/**
 * The number that a control goes on from.
 *
 * @param control - The control.
 * @returns A number in its range.
 */
export const valueNow = (control: Control): number => {
  const { reading, command, least, most } = control
  if (reading.is !== 'code' && reading.value !== undefined) return reading.value
  return OPEN.has(command) ? most : least
}
