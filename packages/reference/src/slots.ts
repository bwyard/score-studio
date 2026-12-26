import type { Cursor, Frame } from './cursor.js'
import { defined } from './defined.js'
import { commandOn, wordCalled } from './lookup.js'
import { isPlayed, PART_MAKERS, receiverFrom, variableCalled } from './song.js'
import type { Receiver, Song } from './song.js'
import type { Token } from './tokens.js'
import type { Entry, Setting } from './types.js'

/** A song, and a place in it. */
export type Place = { readonly song: Song; readonly cursor: Cursor }

/** What a place in the code is for. */
export type Slot = {
  /** The word that the brackets belong to. */
  readonly owner?: Entry
  /** What it plays on. */
  readonly instrument?: string
  /** Which of the values of the owner it is. */
  readonly index?: number
  readonly setting?: Setting
  /** The options that an object in this place can have. */
  readonly options?: ReadonlyArray<Setting>
  /** It is one of a list. */
  readonly isListed?: true
}

const textAt = ({ cursor }: Place, index: number): string => cursor.tokens[index]?.text ?? ''
const isMark = ({ cursor }: Place, index: number, text: string): boolean =>
  cursor.tokens[index]?.kind === 'mark' && cursor.tokens[index].text === text

// ── What comes before a dot ──────────────────────────────────────────────────

/** A piece of a statement: some brackets, up to a token. */
type Scope = { readonly frame: Frame | undefined; readonly to: number }

const instrumentOf = ({ instrument }: Receiver): { readonly instrument?: string } => defined({ instrument })

/** The word that the expression ending with a token starts with. */
const rootOf = (place: Place, last: number): number | undefined =>
  isMark(place, last, ')') || place.cursor.tokens[last]?.kind === 'word' ? place.cursor.roots.get(last) : undefined

/** What the expression that ends with a token is. */
export const receiverBefore = (place: Place, last: number, scope: Scope = { frame: place.cursor.frame, to: place.cursor.end }): Receiver => {
  const { song } = place
  const root = rootOf(place, last)
  if (root === undefined) return { kind: 'other' }
  const name = textAt(place, root)
  if (!isMark(place, root + 1, '(')) return parameterCalled(place, name, scope) ?? variableCalled(song, name, { before: root })
  const made = receiverFrom(song, root)
  // In `.every(4, fast(2).` the commands are for the part that has the `.every`.
  return made.kind === 'sound' ? { ...made, ...instrumentOf(around(place, scope.frame)) } : made
}

/** The part whose brackets are around some code. */
const around = (place: Place, frame: Frame | undefined): Receiver => {
  if (frame === undefined || frame.open === -1) return { kind: 'other' }
  const isCall = textAt(place, frame.open) === '('
  const { instrument } = isCall ? callAt(place, frame) : {}
  if (instrument !== undefined) return { kind: 'part', instrument }
  // What a command is called on has looked further out already.
  return isCall && isMark(place, frame.open - 2, '.') ? { kind: 'other' } : around(place, frame.parent)
}

// ── Functions ─────────────────────────────────────────────────────────────────

const isName = ({ kind }: Token): boolean => kind === 'word'

/** The last `=>` between two tokens, or -1. One in brackets that are closed again belongs to a function that is over. */
const arrowIn = ({ cursor: { tokens, opened } }: Place, from: number, to: number): number => {
  const within = tokens.slice(from, to)
  if (!within.some(({ text }) => text === '=>')) return -1
  const closed = within.flatMap((_, offset) => {
    const open = opened.get(from + offset) ?? -1
    return open < from ? [] : [{ open: open - from, close: offset }]
  })
  const arrow = within.findLastIndex(({ text }, index) => text === '=>' && !closed.some(({ open, close }) => open < index && index < close))
  return arrow === -1 ? -1 : from + arrow
}

/** The end of the names in `function (p) {`, when that is what comes before a token. */
const endOfNames = ({ cursor: { tokens, opened } }: Place, to: number): number => {
  const open = tokens[to]?.text === '{' ? opened.get(to - 1) : undefined
  return open !== undefined && [tokens[open - 1], tokens[open - 2]].some(token => token?.text === 'function') ? to - 1 : -1
}

/** The names a function takes, as `p` in `p => p.fast(2)`, for the last function that starts between two tokens. */
const parametersIn = (place: Place, from: number, to: number): ReadonlyArray<string> => {
  const { tokens, opened } = place.cursor
  const arrow = arrowIn(place, from, to)
  const last = arrow === -1 ? endOfNames(place, to) : arrow - 1
  if (last < from) return []
  return tokens.slice(opened.get(last) ?? last, last + 1).filter(isName).map(({ text }) => text)
}

const framesFrom = (frame: Frame | undefined): ReadonlyArray<Frame> => frame === undefined ? [] : [frame, ...framesFrom(frame.parent)]

/** The parameters of every function around the cursor. */
export const parametersAround = (place: Place): ReadonlyArray<string> => [...new Set(framesFrom(place.cursor.frame).flatMap((frame, depth, frames) =>
  parametersIn(place, frame.segment, frames[depth - 1]?.open ?? place.cursor.end)))]

const parameterCalled = (place: Place, name: string, { frame, to }: Scope): Receiver | undefined => {
  if (frame === undefined) return undefined
  if (!parametersIn(place, frame.segment, to).includes(name)) return parameterCalled(place, name, { frame: frame.parent, to: frame.open })
  const { owner, setting, instrument } = slotIn(place, frame)
  if (owner === undefined) return { kind: 'part' }
  return setting?.takes.includes('change') || PART_MAKERS.has(owner.name) ? { kind: 'part', ...defined({ instrument }) } : { kind: 'other' }
}

/** Whether the cursor is in a function that starts in this piece, as in `p => |`. */
export const isInFunction = (place: Place): boolean =>
  arrowIn(place, place.cursor.frame.segment, place.cursor.end) !== -1

// ── Names that are being made ─────────────────────────────────────────────────

/** Whether some code between two tokens is in brackets that open after the first of them. */
const isBracketed = ({ cursor: { opened, frame } }: Place, from: number, index: number): boolean =>
  framesFrom(frame).some(({ open }) => open >= from && open < index) || [...opened].some(([close, open]) => open >= from && open < index && index <= close)

/** Without an operator or a dot, a new line begins a new statement. */
const beginsStatement = ({ cursor: { code, tokens, end, from } }: Place, index: number): boolean => {
  const previous = tokens[index - 1]
  const isGoingOn = previous?.kind === 'mark' && !')]}'.includes(previous.text)
  if (previous === undefined || isGoingOn || (index < end && tokens[index]?.kind === 'mark')) return false
  return code.slice(previous.to, index < end ? tokens[index]?.from : from).includes('\n')
}

/** Whether the cursor is in the value that starts with a token. */
const isInValue = (place: Place, first: number): boolean => {
  const { end, frame, opened } = place.cursor
  const segment = framesFrom(frame).find(({ open }) => open < first)?.segment ?? end
  if (first > end || segment > first || [...opened].some(([close, open]) => open < first && first <= close)) return false
  return !Array.from({ length: end - first }, (_, offset) => first + offset + 1).some(index => beginsStatement(place, index) && !isBracketed(place, first, index))
}

/** Whether the cursor is in the first value of a name, which has nothing to stand for yet. */
export const isBeingMade = (place: Place, name: string): boolean => {
  const [first] = place.song.values.get(name) ?? []
  return first !== undefined && isInValue(place, first)
}

// ── What brackets are for ─────────────────────────────────────────────────────

/** The word before a bracket, and what it is called on. */
export const callAt = (place: Place, { open, parent }: Frame): { readonly owner?: Entry; readonly instrument?: string } => {
  const word = place.cursor.tokens[open - 1]
  if (word?.kind !== 'word') return {}
  if (!isMark(place, open - 2, '.')) return wordOf(place, word.text)
  const receiver = receiverBefore(place, open - 3, { frame: parent, to: open })
  const owner = !isPlayed(receiver) ? undefined : commandOn(word.text, receiver.instrument)
  return { ...defined({ owner }), ...instrumentOf(receiver) }
}

/** A word without a dot. In a live song that can be a command without its instrument. */
const wordOf = ({ song }: Place, name: string): { readonly owner?: Entry; readonly instrument?: string } => {
  const owner = wordCalled(name, song.kind)
  if (owner !== undefined) return { owner, ...defined({ instrument: owner.live }) }
  return defined({ owner: song.kind === 'live' && !song.names.has(name) ? commandOn(name) : undefined })
}

/** Options that every instrument has in `.set()`. */
const ALWAYS_SET: ReadonlyArray<Setting> = commandOn('set')?.takes[0]?.inside ?? []

/** The options of what plays, for a command such as `.set()`. */
const optionsOn = (owner: Entry, instrument: string | undefined): ReadonlyArray<Setting> => {
  const live = instrument === undefined ? undefined : wordCalled(instrument, 'live')
  // The options after the notes of a live song are the same as those of `.set()`.
  if (owner.id === '.set' || owner.id === owner.live) return [...(live?.options ?? []), ...ALWAYS_SET]
  return owner.options ?? []
}

const settingAt = ({ takes }: Entry, index: number): Setting | undefined => {
  const last = takes.at(-1)
  return takes[index] ?? (last?.isRest ? last : undefined)
}

/** What a command takes on an instrument, which can have a default and choices of its own. */
const settingOn = (owner: Entry, instrument: string | undefined, index: number): Setting | undefined => {
  const setting = settingAt(owner, index)
  const live = owner.takes.length === 1 && instrument !== undefined ? wordCalled(instrument, 'live') : undefined
  const own = owner.kind === 'command' ? live?.options?.find(({ command }) => command === owner.name) : undefined
  if (setting === undefined || own === undefined) return setting
  return { ...setting, ...defined({ usual: own.usual, choices: own.choices }) }
}

const slotOfCall = (place: Place, frame: Frame): Slot => {
  const { owner, instrument } = callAt(place, frame)
  // The instrument has no such command.
  if (owner === undefined) return instrument === undefined ? {} : { index: frame.commas }
  const setting = settingOn(owner, instrument, frame.commas)
  return {
    owner, index: frame.commas,
    ...defined({ instrument, setting }),
    options: owner.id === '.set' ? optionsOn(owner, instrument) : setting?.inside ?? optionsOn(owner, instrument),
  }
}

const unquoted = (text: string): string => text.replace(/^['"]|['"]$/g, '')

/** The name before the colon, as `wave` in `{ wave: | }`. */
const keyIn = (place: Place, { segment }: Frame): string | undefined =>
  isMark(place, segment + 1, ':') ? unquoted(textAt(place, segment)) : undefined

const slotOfOption = (place: Place, frame: Frame): Slot => {
  const { options = [], owner, instrument } = frame.parent === undefined ? {} : slotIn(place, frame.parent)
  const key = keyIn(place, frame)
  if (key === undefined) return { ...defined({ owner, instrument }), options: [] }
  const setting = options.find(({ name }) => name === key) ?? options.find(({ command }) => command === key)
  // The six waves of `fm6` have the same options, which are written for the first.
  const group = `${key.replace(/^op[2-6]$/, 'op1')}.`
  const inGroup = options.filter(({ name }) => name.startsWith(group)).map(option => ({ ...option, name: option.name.slice(group.length) }))
  return { ...defined({ owner, instrument, setting }), options: inGroup.length > 0 ? inGroup : setting?.inside ?? [] }
}

/**
 * What goes between two brackets, at the place of the cursor.
 *
 * @param place - The song and the cursor.
 * @param frame - The brackets.
 * @returns What fits, which is empty when the reference does not know.
 */
export const slotIn = (place: Place, frame: Frame): Slot => {
  if (frame.open === -1 || frame.parent === undefined) return {}
  const bracket = textAt(place, frame.open)
  if (bracket === '{') return slotOfOption(place, frame)
  if (bracket === '[') return { ...slotIn(place, frame.parent), isListed: true }
  return place.cursor.tokens[frame.open - 1]?.kind === 'word' ? slotOfCall(place, frame) : slotIn(place, frame.parent)
}

/** The names that an object already has, before and after the cursor. */
export const keysIn = ({ cursor: { tokens, end } }: Place, { open }: Frame): ReadonlySet<string> => {
  const next = tokens.findIndex(({ isFirst, kind }, index) => index > end && isFirst && kind === 'word')
  const keys = new Set<string>()
  tokens.slice(open + 1, next === -1 ? undefined : next).reduce((depth, { kind, text }, place) => {
    const index = open + 1 + place
    if (depth === 0 && index !== end && kind !== 'mark' && tokens[index + 1]?.text === ':') keys.add(unquoted(text))
    // Once the object is closed, nothing more belongs to it.
    if (depth < 0 || kind !== 'mark') return depth
    return depth + ('([{'.includes(text) ? 1 : ')]}'.includes(text) ? -1 : 0)
  }, 0)
  return keys
}
