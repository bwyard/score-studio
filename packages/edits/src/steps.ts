import { readPhrase } from '@score/dsl'
import type { Phrase } from '@score/dsl'
import { REFERENCE } from '@score/reference'
import type { Token } from '@score/reference'
import { chainAt } from './chain.js'
import type { Chain, Place, TextChange, Value } from './chain.js'

/** A bar has this many places for a hit, as on a drum machine. */
export const STEPS = 16

const DRUMS: ReadonlySet<string> = new Set(REFERENCE.filter(({ plays }) => plays === 'hits').flatMap(({ name, live }) => [name, live ?? name]))

/** Words that take something else before what they play. */
const SECOND = new Set(['sample'])

/** What a track plays, where it is written. */
const rhythmOf = ({ instrument, commands }: Chain): Value | undefined => {
  const played = commands.findLast(({ name }) => name === 'play')
  return played === undefined ? instrument.values[SECOND.has(instrument.name) ? 1 : 0] : played.values[0]
}

/** A rhythm that can be switched: the steps it hits, and how to write it with one step on or off. */
type Rhythm = { readonly hits: ReadonlySet<number>; readonly switched: (step: number, isOn: boolean) => TextChange }

const allSteps = (hits: ReadonlySet<number>, step: number, isOn: boolean): string =>
  Array.from({ length: STEPS }, (_, i) => (i === step ? isOn : hits.has(i)) ? 'x' : '~').join(' ')

/** Steps next to each other, each of one character: `x ~ x ~`. */
const PLAIN = /^\s*[xX1~\-.0](\s+[xX1~\-.0])*\s*$/

const phraseIn = (text: string): Phrase | undefined => { try { return readPhrase(text) } catch { return undefined } }

/** The steps that a text hits, or `undefined` when it is more than hits on sixteenths that are the same in every bar. */
const hitsIn = (text: string): ReadonlySet<number> | undefined => {
  const phrase = phraseIn(text)
  const isPlain = phrase?.bars === 1 && phrase.events.every(({ at, value, chance }) => value === 1 && Number.isInteger(at) && chance === undefined)
  return isPlain ? new Set(phrase.events.map(({ at }) => at)) : undefined
}

/** One character of a row, when it has one for this step. */
const switchedMark = (text: string, step: number, isOn: boolean): TextChange | undefined => {
  const places = PLAIN.test(text) ? Array.from(text.matchAll(/\S/g), ({ index }) => index) : []
  const at = STEPS % places.length === 0 ? places[step * places.length / STEPS] : undefined
  if (at === undefined) return undefined
  const [hit = 'x'] = /[xX1]/.exec(text) ?? []
  const [rest = '~'] = /[~\-.0]/.exec(text) ?? []
  return { from: at, to: at + 1, insert: isOn ? hit : rest }
}

const ofText = ({ text: quoted, from, to }: Token): Rhythm | undefined => {
  const [quote, text] = [quoted.charAt(0), quoted.slice(1, -1)]
  const hits = /\\|\$\{/.test(text) ? undefined : hitsIn(text)
  if (hits === undefined) return undefined
  return {
    hits,
    switched: (step, isOn) => {
      const mark = switchedMark(text, step, isOn)
      if (mark === undefined) return { from, to, insert: `${quote}${allSteps(hits, step, isOn)}${quote}` }
      const start = from + quote.length
      return { from: start + mark.from, to: start + mark.to, insert: mark.insert }
    },
  }
}

/** A number is that many hits, evenly spread. */
const ofNumber = ({ text, from, to }: Token): Rhythm | undefined => {
  const every = STEPS / Number(text)
  if (!Number.isInteger(every)) return undefined
  const hits = new Set(Array.from({ length: Number(text) }, (_, i) => i * every))
  return { hits, switched: (step, isOn) => ({ from, to, insert: `'${allSteps(hits, step, isOn)}'` }) }
}

/** A list of sixteen ones and zeros. */
const ofList = (tokens: ReadonlyArray<Token>): Rhythm | undefined => {
  const steps = tokens.slice(1, -1).filter(({ text }) => text !== ',')
  if (tokens[0]?.text !== '[' || steps.length !== STEPS || !steps.every(({ text }) => text === '0' || text === '1')) return undefined
  return {
    hits: new Set(steps.flatMap(({ text }, i) => text === '1' ? [i] : [])),
    switched: (step, isOn) => {
      const { from, to } = steps[step] ?? { from: 0, to: 0 }
      return { from, to, insert: isOn ? '1' : '0' }
    },
  }
}

const rhythmIn = ({ tokens }: Value): Rhythm | undefined => {
  const [first, ...more] = tokens
  if (first === undefined) return undefined
  if (more.length > 0) return ofList(tokens)
  if (first.kind === 'text') return ofText(first)
  return first.kind === 'number' ? ofNumber(first) : undefined
}

const isSame = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every(one => b.has(one))

/**
 * Switch a step of a drum on or off.
 *
 * It only does so when the bar on the screen is exactly what is written, so a click never writes over a rhythm that
 * changes from bar to bar.
 *
 * @param code - The text of the song. It can have mistakes elsewhere.
 * @param nameAt - Where the name of the track is.
 * @param step - Which sixteenth of the bar, counted from 0.
 * @param shown - The steps that the screen shows as hits.
 * @returns What to change in the text. Nothing when a click cannot write this rhythm.
 *
 * @example
 * ```ts
 * switchStep("snare('~ x ~ x')", { from: 0, to: 5 }, 0, [4, 12]) // → [{ from: 7, to: 8, insert: 'x' }]
 * ```
 */
export const switchStep = (code: string, nameAt: Place, step: number, shown: ReadonlyArray<number>): ReadonlyArray<TextChange> => {
  const chain = chainAt(code, nameAt)
  if (chain === undefined || !DRUMS.has(chain.instrument.name) || step < 0 || step >= STEPS) return []
  const value = rhythmOf(chain)
  const rhythm = value === undefined ? undefined : rhythmIn(value)
  if (rhythm === undefined || !isSame(rhythm.hits, new Set(shown))) return []
  return [rhythm.switched(step, !rhythm.hits.has(step))]
}
