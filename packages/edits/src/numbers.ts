/** The numbers that a control can write. */
export type Span = {
  readonly least: number
  readonly most: number
  readonly unit?: string
  readonly isWhole?: boolean
}

/** Times get this much finer at the short end, where most of them are. */
const TIMES = 4
/** From this many times as much as the least, people hear steps as parts and not as amounts. */
const WIDE = 100

type Curve = { readonly isEven: boolean; readonly up: (share: number) => number; readonly down: (value: number) => number }

const curveOf = ({ least, most, unit }: Span): Curve => {
  if (least > 0 && most / least >= WIDE) {
    return { isEven: false, up: share => least * (most / least) ** share, down: value => Math.log(value / least) / Math.log(most / least) }
  }
  const [room, isTime] = [most - least, unit === 's' && least === 0]
  const power = isTime ? TIMES : 1
  return { isEven: !isTime, up: share => least + room * share ** power, down: value => ((value - least) / room) ** (1 / power) }
}

const within = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value))

/** As many digits as somebody would write: 3 when the first is a 1, or else 2. */
const short = (value: number): number => Number(value.toPrecision(/^[0.]*1/.test(String(value)) ? 3 : 2))

/** The largest range that gets two decimals, and the largest that gets one. */
const [FINE, COARSE] = [2, 50]

const decimalsFor = ({ least, most }: Span): number => {
  if (most - least <= FINE) return 2
  return most - least <= COARSE ? 1 : 0
}

const tidy = (span: Span, value: number): number => {
  if (span.isWhole === true) return Math.round(value)
  return curveOf(span).isEven ? Number(value.toFixed(decimalsFor(span))) : short(value)
}

/**
 * The number at a place of a control.
 *
 * Low notes and short times get as much room as high and long ones, because that is how they are heard.
 *
 * @param span - What the control can write.
 * @param share - How far it is turned, from 0 to 1.
 * @returns The number, as short as somebody would write it.
 *
 * @example
 * ```ts
 * valueAt({ least: 20, most: 20000, unit: 'Hz' }, 0.5) // → 630
 * ```
 */
export const valueAt = (span: Span, share: number): number =>
  within(span.least, span.most, tidy(span, curveOf(span).up(within(0, 1, share))))

/**
 * How far a control is turned for a number.
 *
 * @param span - What the control can write.
 * @param value - The number.
 * @returns From 0 to 1.
 */
export const shareOf = (span: Span, value: number): number =>
  within(0, 1, curveOf(span).down(within(span.least, span.most, value)))

/** How many steps the arrow keys take from one end to the other. */
const KEY_STEPS = 100

/**
 * The next number up or down, for the arrow keys.
 *
 * @param span - What the control can write.
 * @param value - The number it has now.
 * @param by - How many steps, up when it is above 0.
 * @returns Another number, unless this one is at the end already.
 */
export const stepFrom = (span: Span, value: number, by: number): number => {
  const direction = Math.sign(by)
  const from = shareOf(span, value)
  const further = Array.from({ length: KEY_STEPS }, (_, i) => valueAt(span, from + (by + i * direction) / KEY_STEPS))
  return further.find(one => Math.sign(one - value) === direction) ?? within(span.least, span.most, value)
}

/**
 * Write a number as the rest of the song does.
 *
 * @param value - The number.
 * @param code - The text around it. When that has numbers such as `.8`, this one has no 0 in front either.
 * @returns The number as code.
 */
export const written = (value: number, code: string): string =>
  /[(,\s]-?\.\d/.test(code) ? String(value).replace(/^(-?)0\./, '$1.') : String(value)
