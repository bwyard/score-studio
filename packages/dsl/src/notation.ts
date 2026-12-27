import { ScoreError } from '@score/core'
import { NEARLY, STEPS_PER_BAR } from '@score/instruments'
import { euclidean } from '@score/pattern'
import { noteName } from './notes.js'
import { readChord } from './theory.js'

/** Something that sounds in a {@link Phrase}. Times are in 16ths from the start of the phrase. */
export type PhraseEvent = {
  readonly at: number
  readonly length: number
  /** `1` for a hit, or text: a note name, a chord such as `'Am'`, or a step of the scale such as `'4'`. */
  readonly value: number | string
  /** How often it plays, from 0 to 1. Always without it. */
  readonly chance?: number
}

/** A pattern written as text, once it has been read. It loops after `bars`. */
export type Phrase = { readonly bars: number; readonly events: ReadonlyArray<PhraseEvent> }

/** The characters of a text that something came from. */
export type TextPlace = { readonly text: string; readonly from: number; readonly to: number }

/** Where events were written. Beside them, because an event is data and two of them that sound the same are the same. */
const written = new WeakMap<PhraseEvent, TextPlace>()

/**
 * Find what a person wrote to get an event, to show it while it sounds.
 *
 * @param event - An event of a phrase.
 * @returns The text and the characters in it, or `undefined` when it was not written as text.
 *
 * @example
 * ```ts
 * placeInText(readPhrase('x ~ a2').events[1]) // → { text: 'x ~ a2', from: 4, to: 6 }
 * ```
 */
export const placeInText = (event: PhraseEvent): TextPlace | undefined => written.get(event)

const writtenAt = (event: PhraseEvent, place: TextPlace | undefined): PhraseEvent => {
  if (place !== undefined) written.set(event, place)
  return event
}

/** The same event with something else about it. It was still written in the same place. */
const changed = (event: PhraseEvent, change: Partial<PhraseEvent>): PhraseEvent => writtenAt({ ...event, ...change }, placeInText(event))

const MOST_EVENTS = 4096
const MOST_BARS = 256
const MOST_REPEATS = 64

const HOW_TO_WRITE = 'Text fills one bar: "x*4" is four hits, "a2 ~ c3 [a2 e3]" is a note, a rest, a note and two quick ones.'

const refuse = (problem: string, received: string): never => {
  throw ScoreError(`pattern — ${problem}. ${HOW_TO_WRITE}`, { received, fix: HOW_TO_WRITE, docs: '' })
}

// ── What text means ───────────────────────────────────────────────────────────

type Span = { readonly at: number; readonly length: number }

/** A piece of a pattern: what it plays in the space it is given. It is the same again after `period` bars. */
type Piece = { readonly period: number; readonly play: (bar: number, span: Span) => ReadonlyArray<PhraseEvent> }

/** A piece and how much room it takes next to the others. */
type Item = { readonly piece: Piece; readonly weight: number }

const range = (length: number): ReadonlyArray<number> => Array.from({ length }, (_, i) => i)

const commonDivisor = (a: number, b: number): number => b === 0 ? a : commonDivisor(b, a % b)
const commonMultiple = (a: number, b: number): number => a / commonDivisor(a, b) * b
const periodOf = (pieces: ReadonlyArray<Piece>): number => pieces.reduce((period, piece) => commonMultiple(period, piece.period), 1)

/** Stands for a rest that is written, until the text has been read. */
const REST = '-'

const rest: Piece = { period: 1, play: () => [] }
const sound = (value: number | string, place: TextPlace): Piece =>
  ({ period: 1, play: (_bar, { at, length }) => [writtenAt({ at, length, value }, place)] })
const writtenRest = (place: TextPlace): Piece => sound(REST, place)

const inOrder = (items: ReadonlyArray<Item>): Piece => {
  const total = items.reduce((sum, { weight }) => sum + weight, 0)
  const starts = items.map((_, i) => items.slice(0, i).reduce((sum, { weight }) => sum + weight, 0))
  return {
    period: periodOf(items.map(({ piece }) => piece)),
    play: (bar, { at, length }) => items.flatMap(({ piece, weight }, i) =>
      piece.play(bar, { at: at + length * (starts[i] ?? 0) / total, length: length * weight / total })),
  }
}

const together = (pieces: ReadonlyArray<Piece>): Piece => ({
  period: periodOf(pieces),
  play: (bar, span) => pieces.flatMap(piece => piece.play(bar, span)),
})

const inTurn = (pieces: ReadonlyArray<Piece>): Piece => ({
  period: pieces.length * periodOf(pieces),
  play: (bar, span) => (pieces[bar % pieces.length] ?? rest).play(Math.floor(bar / pieces.length), span),
})

const repeated = (times: number, piece: Piece): Piece => ({
  period: commonMultiple(piece.period, times) / times,
  play: (bar, { at, length }) => range(times).flatMap(i =>
    piece.play(bar * times + i, { at: at + length * i / times, length: length / times })),
})

const sometimes = (chance: number, piece: Piece): Piece => ({
  ...piece,
  play: (bar, span) => piece.play(bar, span).map(event => changed(event, { chance: chance * (event.chance ?? 1) })),
})

// ── Reading ───────────────────────────────────────────────────────────────────

/** An open bracket, with the layers before the last comma and the items after it. */
type Frame = { readonly open: '' | '[' | '<'; readonly layers: ReadonlyArray<Piece>; readonly items: ReadonlyArray<Item> }
/** `place` is where the token is that is being read. */
type Reading = { readonly frame: Frame; readonly outer: ReadonlyArray<Frame>; readonly place: TextPlace }

const TOKEN = /\s+|\||[[\]<>,]|[*@!][\d.]+|\?[\d.]*|\([^)]*\)|[^\s[\]<>,*@!?()|]+|./g
const MARKS = /^[xX10\-.~_]+$/
const CLOSES: Readonly<Record<string, string>> = { '[': ']', '<': '>' }

const newFrame = (open: Frame['open']): Frame => ({ open, layers: [], items: [] })
const append = (reading: Reading, ...items: ReadonlyArray<Item>): Reading =>
  ({ ...reading, frame: { ...reading.frame, items: [...reading.frame.items, ...items] } })

const changeLast = (reading: Reading, token: string, change: (item: Item) => ReadonlyArray<Item>): Reading => {
  const { frame } = reading
  const last = frame.items.at(-1) ?? refuse(`"${token}" needs a step before it`, token)
  return { ...reading, frame: { ...frame, items: [...frame.items.slice(0, -1), ...change(last)] } }
}

const longer = (reading: Reading, token: string, by: (weight: number) => number): Reading => {
  if (reading.frame.open === '<') return refuse(`"${token}" does not work between < and >, where every step is a whole turn`, token)
  return changeLast(reading, token, item => [{ ...item, weight: by(item.weight) }])
}

const HITS = /[xX1]/
const addMark = (reading: Reading, mark: string): Reading =>
  mark === '_' ? longer(reading, '_', weight => weight + 1) : append(reading, { piece: HITS.test(mark) ? sound(1, reading.place) : writtenRest(reading.place), weight: 1 })

/** Each mark in a row has a place of its own. */
const addRow = (reading: Reading, marks: string): Reading => {
  const { text, from } = reading.place
  return Array.from(marks).reduce((sofar, mark, i) => addMark({ ...sofar, place: { text, from: from + i, to: from + i + 1 } }, mark), reading)
}

const addMarks = (reading: Reading, marks: string): Reading => {
  // Between < and > a row of hits is one turn.
  if (reading.frame.open !== '<' || marks.length === 1) return addRow(reading, marks)
  const { frame } = addRow({ frame: newFrame('['), outer: [], place: reading.place }, marks)
  return append(reading, { piece: inOrder(frame.items), weight: 1 })
}

const addWord = (reading: Reading, word: string): Reading => {
  if (MARKS.test(word)) return addMarks(reading, word)
  if (/^r$/i.test(word)) return append(reading, { piece: writtenRest(reading.place), weight: 1 })
  return append(reading, { piece: sound(noteName(word) ?? chordName(word) ?? refuse(`"${word}" is not a step`, word), reading.place), weight: 1 })
}

const chordName = (word: string): string | undefined =>
  readChord(word) === undefined ? undefined : word.charAt(0).toUpperCase() + word.slice(1)

const WHOLE = /^-?\d+$/
/**
 * Numbers are steps of the scale once one of them is more than 1 or below 0. Before that they are rests and hits. `10`
 * and `11` can be both: next to a `0` or `1` that stands alone they are steps.
 */
const hasSteps = (text: string): boolean => {
  const numbers = (text.match(TOKEN) ?? []).filter(word => WHOLE.test(word))
  return numbers.some(word => /^-|[2-9]/.test(word)) || (numbers.some(word => /^1[01]$/.test(word)) && numbers.some(word => word.length === 1))
}

const addStep = (reading: Reading, word: string): Reading =>
  WHOLE.test(word) ? append(reading, { piece: sound(String(Number(word)), reading.place), weight: 1 }) : addWord(reading, word)

const readerFor = (text: string): Read => readToken(hasSteps(text) ? addStep : addWord)

/** Finish what is between two commas. */
const layerOf = ({ open, items }: Frame): Piece => {
  if (items.length === 0) return refuse('a part of it is empty', open)
  return open === '<' ? inTurn(items.map(({ piece }) => piece)) : inOrder(items)
}

const close = (reading: Reading, token: string): Reading => {
  const { frame, outer } = reading
  const parent = outer[0]
  if (parent === undefined) return refuse(`"${token}" closes nothing`, token)
  if (CLOSES[frame.open] !== token) return refuse(`"${frame.open}" needs "${CLOSES[frame.open] ?? ''}", not "${token}"`, token)
  return append({ ...reading, frame: parent, outer: outer.slice(1) }, { piece: together([...frame.layers, layerOf(frame)]), weight: 1 })
}

const nextLayer = (reading: Reading): Reading => {
  if (reading.frame.open === '<') return refuse('"," does not work between < and >. Write chords as "<[a2,c3] [g2,b2]>"', ',')
  return { ...reading, frame: { ...reading.frame, layers: [...reading.frame.layers, layerOf(reading.frame)], items: [] } }
}

const timesIn = (token: string): number => {
  const times = Number(token.slice(1))
  return Number.isInteger(times) && times >= 1 && times <= MOST_REPEATS
    ? times
    : refuse(`"${token}" needs a whole number from 1 to ${String(MOST_REPEATS)}`, token)
}

const spread = (token: string, piece: Piece): Piece => {
  const [hits = NaN, steps = NaN, turn = 0, ...more] = token.slice(1, -1).split(',').map(Number)
  const isPlayable = [hits, steps, turn].every(Number.isInteger) && more.length === 0 && hits >= 1 && steps <= MOST_REPEATS && hits <= steps
  if (!isPlayable) return refuse(`"${token}" is hits, then steps, e.g. "x(3,8)"`, token)
  return inOrder(euclidean(hits, steps, turn).map(hit => ({ piece: hit === 1 ? piece : rest, weight: 1 })))
}

const roomIn = (token: string): number => {
  const room = Number(token.slice(1))
  return room > 0 && room <= MOST_REPEATS ? room : refuse(`"${token}" needs a number above 0`, token)
}

const chanceIn = (token: string): number => {
  const left = token === '?' ? 0.5 : Number(token.slice(1))
  return left >= 0 && left <= 1 ? 1 - left : refuse(`"${token}" needs a number from 0 to 1, e.g. "x?0.2"`, token)
}

type Read = (reading: Reading, token: string) => Reading

const READERS: Readonly<Record<string, Read>> = {
  '[': ({ frame, outer, place }) => ({ frame: newFrame('['), outer: [frame, ...outer], place }),
  '<': ({ frame, outer, place }) => ({ frame: newFrame('<'), outer: [frame, ...outer], place }),
  ']': close,
  '>': close,
  ',': nextLayer,
  '|': reading => reading,
  '*': (reading, token) => changeLast(reading, token, item => [{ ...item, piece: repeated(timesIn(token), item.piece) }]),
  '!': (reading, token) => changeLast(reading, token, item => range(timesIn(token)).map(() => item)),
  '@': (reading, token) => longer(reading, token, () => roomIn(token)),
  '(': (reading, token) => changeLast(reading, token, item => [{ ...item, piece: spread(token, item.piece) }]),
  '?': (reading, token) => changeLast(reading, token, item => [{ ...item, piece: sometimes(chanceIn(token), item.piece) }]),
}

const readToken = (readWord: Read): Read => (reading, token) => {
  if (token.trim() === '') return reading
  return (READERS[token.charAt(0)] ?? readWord)(reading, token)
}

const byTime = (a: PhraseEvent, b: PhraseEvent): number => a.at - b.at
const phraseOf = (bars: number, events: ReadonlyArray<PhraseEvent>): Phrase => ({ bars, events: [...events].sort(byTime) })

const lengthOf = (piece: Piece, text: string): number =>
  piece.period <= MOST_BARS ? piece.period : refuse(`"${text}" takes too many bars before it repeats`, text)

const isSound = ({ value }: PhraseEvent): boolean => value !== REST

const readText = (text: string, read: Read, isKept = isSound): Phrase => {
  const nowhere: TextPlace = { text, from: 0, to: 0 }
  const { frame, outer } = Array.from(text.matchAll(TOKEN)).reduce<Reading>(
    (reading, { 0: token, index }) => read({ ...reading, place: { text, from: index, to: index + token.length } }, token),
    { frame: newFrame(''), outer: [], place: nowhere })
  if (outer.length > 0) return refuse(`"${frame.open}" needs "${CLOSES[frame.open] ?? ''}"`, text)
  const piece = together([...frame.layers, layerOf(frame)])
  const bars = lengthOf(piece, text)
  const events = range(bars).reduce<ReadonlyArray<PhraseEvent>>((all, bar) => {
    const more = [...all, ...piece.play(bar, { at: bar * STEPS_PER_BAR, length: STEPS_PER_BAR }).filter(isKept)]
    return more.length <= MOST_EVENTS ? more : refuse(`"${text}" has too many notes`, text)
  }, [])
  return phraseOf(bars, events)
}

/**
 * Read a pattern written as text. It fills one bar, however many steps it has.
 *
 * `x` is a hit, `a2` a note, `am` a chord, and `~`, `-`, `.` or `r` a rest. Numbers are steps of the scale from `0`,
 * unless there are only `0` and `1`, which are a rest and a hit. Next to one of those, `10` and `11` are steps too. `-1` is the step below. `[a2 c3]` fits two into one step, `<a2 c3>` plays
 * one in each bar in turn, and `[a2,c3]` both at once. After a step, `*2` plays it twice in the same time, `!2`
 * gives it two steps, `@2` one step twice as long, `_` holds it, `(3,8)` spreads three hits over eight steps
 * and `?` plays it half of the time. Hits can stand together, so `'x--x'` has four steps. `|` is only for reading.
 *
 * @param text - The pattern, e.g. `'x*4'` or `'a2 ~ c3 [a2 e3]'`.
 * @returns What sounds and when, in 16ths.
 * @throws `ScoreError` when something in the text has no meaning.
 *
 * @example
 * ```ts
 * readPhrase('x ~').events        // → [{ at: 0, length: 8, value: 1 }]
 * readPhrase('<a2 c3 e3>').bars   // → 3
 * ```
 */
export const readPhrase = (text: string): Phrase => readText(text, readerFor(text))

const overlaps = (a: PhraseEvent, b: PhraseEvent): boolean => a.at < b.at + b.length - NEARLY && b.at < a.at + a.length - NEARLY

/**
 * The notes, chords and steps in text, in order, with `'-'` for every rest that is written. A rest next to a note at the
 * same time is none, and the gaps of `(3,8)` are not written.
 */
export const notesIn = (text: string): string[] => {
  const { events } = readText(text, readerFor(text), () => true)
  return events
    .filter((event, i) => isSound(event) || !events.some((other, j) => (isSound(other) || j < i) && overlaps(event, other)))
    .flatMap(({ value }) => typeof value === 'string' ? [value] : [])
}

const HOW_TO_SET = 'Text for a setting has a value for each piece of the bar: ".5 1" is two halves, "<400 900>" one value for each bar, "~" leaves it as it is.'

/** A setting always has one value, so a chance has no meaning, and neither have two at once. */
const oneAtATime = (read: Read): Read => (reading, token) => {
  if (token.startsWith('?')) return refuse(`"${token}" does not work for a setting, which always has a value`, token)
  return token === ',' ? refuse('"," does not work for a setting, which has one value at a time', token) : read(reading, token)
}

/** The same mistakes, explained for settings. */
const forSettings = (error: unknown, text: string): Error => {
  const problem = error instanceof Error ? error.message.replace('pattern — ', 'values — ').replace(HOW_TO_WRITE, HOW_TO_SET) : String(error)
  return ScoreError(problem, { received: text, fix: HOW_TO_SET, docs: '' })
}

const addNumber = (reading: Reading, word: string): Reading => {
  if (word === '_') return longer(reading, word, weight => weight + 1)
  if (/^[~r]$/i.test(word)) return append(reading, { piece: rest, weight: 1 })
  const value = Number(word)
  return append(reading, { piece: sound(Number.isFinite(value) ? value : refuse(`"${word}" is not a number`, word), reading.place), weight: 1 })
}

/**
 * Read values written as text, for a setting that changes from note to note. The same as {@link readPhrase}, with
 * numbers for steps and without `?`. `~` leaves the setting as it is.
 *
 * @param text - The values, e.g. `'400 900'` or `'<1 .5>'`.
 * @returns The values and when each one holds, in 16ths.
 * @throws `ScoreError` when something in the text is not a number.
 *
 * @example
 * ```ts
 * readValues('.5 1').events // → [{ at: 0, length: 8, value: 0.5 }, { at: 8, length: 8, value: 1 }]
 * ```
 */
export const readValues = (text: string): Phrase => {
  try {
    return readText(text, oneAtATime(readToken(addNumber)))
  } catch (error) {
    throw forSettings(error, text)
  }
}

const addSetting = (reading: Reading, word: string): Reading =>
  /^[a-z]{2,}$/i.test(word) ? append(reading, { piece: sound(word, reading.place), weight: 1 }) : addNumber(reading, word)

/**
 * Read text for a setting of an instrument, which can also have words. Otherwise the same as {@link readValues}.
 *
 * @param text - The values, e.g. `'1 4 8'` or `'saw [square saw]'`.
 * @returns The values and when each one holds, in 16ths.
 * @throws `ScoreError` when something in the text has no meaning.
 *
 * @example
 * ```ts
 * readSetting('saw square').events // → [{ at: 0, length: 8, value: 'saw' }, { at: 8, length: 8, value: 'square' }]
 * ```
 */
export const readSetting = (text: string): Phrase => {
  try {
    return readText(text, oneAtATime(readToken(addSetting)))
  } catch (error) {
    throw forSettings(error, text)
  }
}

/**
 * Whether a pattern was written as text.
 *
 * @param pattern - Anything that can be a pattern.
 * @returns `true` for text that has been read.
 *
 * @example
 * ```ts
 * isPhrase(readPhrase('x*4')) // → true
 * isPhrase([1, 0, 0, 0])      // → false
 * ```
 */
export const isPhrase = (pattern: unknown): pattern is Phrase =>
  typeof pattern === 'object' && pattern !== null && 'events' in pattern

const RESTS: ReadonlyArray<string> = ['', 'R', 'r', '-', '.', '~']

/**
 * Whether a step or a note in a list is a rest.
 *
 * @param value - A note, a hit, or one of `'~'`, `'-'`, `'.'`, `'r'`, `''` and `0`, which are rests.
 * @returns `true` for a rest.
 *
 * @example
 * ```ts
 * ['a3', '-', 'e4', 0].filter(note => !isRest(note)) // → ['a3', 'e4']
 * ```
 */
export const isRest = (value: unknown): boolean => typeof value === 'string' ? RESTS.includes(value) : !(Number(value) > 0)

/** Whether text is just a pitch, such as `'a2'`. */
export const isPitch = (text: string): boolean => noteName(text.trim()) !== undefined

// ── Changing a phrase ─────────────────────────────────────────────────────────

/** Round the end of a loop. Rounding must not leave a note just before the start. */
const around = (at: number, total: number): number => {
  const place = ((at % total) + total) % total
  return total - place < NEARLY ? 0 : place
}

/** Turn every bar round. A note starts where it used to end, so it stays on its beat. */
export const reversedPhrase = ({ bars, events }: Phrase): Phrase => phraseOf(bars, events.map(event => {
  const bar = Math.floor(event.at / STEPS_PER_BAR) * STEPS_PER_BAR
  return changed(event, { at: bar + around(bar - event.at - event.length, STEPS_PER_BAR) })
}))

/** Forwards, then backwards. */
export const mirroredPhrase = ({ bars, events }: Phrase): Phrase => {
  const total = bars * STEPS_PER_BAR
  return phraseOf(2 * bars, [...events, ...events.map(event => changed(event, { at: total + around(-event.at - event.length, total) }))])
}

/**
 * Move a phrase later by a number of 16ths. What falls off the end comes back at the start.
 *
 * @param phrase - What to move.
 * @param by - 16ths. Negative moves earlier.
 * @returns The moved phrase.
 *
 * @example
 * ```ts
 * shiftedPhrase(readPhrase('x ~'), 4).events // → [{ at: 4, length: 8, value: 1 }]
 * ```
 */
export const shiftedPhrase = (phrase: Phrase, by: number): Phrase => {
  const { bars, events } = phrase
  const total = bars * STEPS_PER_BAR
  return phraseOf(bars, events.map(event => changed(event, { at: around(event.at + by, total) })))
}

/** Hits where nothing started, in 16ths. */
export const inverted = ({ bars, events }: Phrase): Phrase => {
  const taken = new Set(events.map(({ at }) => Math.floor(at)))
  return phraseOf(bars, range(bars * STEPS_PER_BAR).filter(at => !taken.has(at)).map(at => ({ at, length: 1, value: 1 })))
}

/** The notes, chords and steps in a phrase, in order. */
export const namesIn = ({ events }: Phrase): ReadonlyArray<string> =>
  events.flatMap(({ value }) => typeof value === 'string' ? [value] : [])

/**
 * The same rhythm as plain hits, for notes that come from somewhere else.
 *
 * @param phrase - Text that has been read.
 * @returns A phrase without pitches.
 *
 * @example
 * ```ts
 * onlyHits(readPhrase('a2 c3')).events.map(({ value }) => value)  // → [1, 1]
 * ```
 */
export const onlyHits = (phrase: Phrase): Phrase => ({ bars: phrase.bars, events: phrase.events.map(event => changed(event, { value: 1 })) })

/** The most steps in a bar that a list can have. */
const FINEST = 192

/**
 * List a phrase as steps of the same length, for functions that work on lists. Of a chord, the first note stays.
 *
 * @param phrase - What to list.
 * @returns A hit, a note name or `0` for each step, with as few steps as the rhythm needs.
 *
 * @example
 * ```ts
 * stepsOf(readPhrase('a2 ~ c3 ~')) // → ['A2', 0, 'C3', 0]
 * ```
 */
export const stepsOf = (phrase: Phrase): (number | string)[] => {
  const { bars, events } = phrase
  const isStep = (at: number, grid: number): boolean => {
    const step = at * grid / STEPS_PER_BAR
    return Math.abs(step - Math.round(step)) < NEARLY
  }
  const fits = (grid: number): boolean => events.every(({ at, length }) => isStep(at, grid) && isStep(at + length, grid))
  const grid = range(FINEST).map(i => i + 1).find(fits) ?? FINEST
  const values = new Map([...events].reverse().map(({ at, value }) => [Math.round(at * grid / STEPS_PER_BAR), value]))
  return range(bars * grid).map(step => values.get(step) ?? 0)
}

/** For each 16th, whether something in the phrase sounds then. */
export const stepsWithin = ({ bars, events }: Phrase): number[] =>
  range(bars * STEPS_PER_BAR).map(step => events.some(({ at, length }) => step >= at - NEARLY && step < at + length - NEARLY) ? 1 : 0)

/**
 * Fill a number of bars with steps of the same length.
 *
 * @param steps - Hits, note names and `0` for rests.
 * @param bars - How many bars they fill.
 * @returns The phrase.
 *
 * @example
 * ```ts
 * evenly([1, 0], 1).events // → [{ at: 0, length: 8, value: 1 }]
 * ```
 */
export const evenly = (steps: ReadonlyArray<number | string>, bars: number): Phrase => {
  const length = bars * STEPS_PER_BAR / steps.length
  return phraseOf(bars, steps.flatMap((value, i) => value === 0 || value === '' ? [] : [{ at: i * length, length, value }]))
}

/**
 * Change a phrase with a function that works on a list of steps.
 *
 * A list has no chords, held notes or chances, so they are lost when the function changes something.
 *
 * @param phrase - What to change.
 * @param change - Gets the steps and returns new ones.
 * @returns The phrase as it was when the steps are the same, or the new steps spread over its bars.
 *
 * @example
 * ```ts
 * withSteps(readPhrase('x ~'), steps => [...steps].reverse()).events // → [{ at: 8, length: 8, value: 1 }]
 * ```
 */
export const withSteps = (phrase: Phrase, change: (steps: (number | string)[]) => ReadonlyArray<number | string>): Phrase => {
  const steps = stepsOf(phrase)
  const next = change([...steps])
  const isSame = next.length === steps.length && next.every((value, i) => value === steps[i])
  return isSame ? phrase : evenly(next, phrase.bars)
}
