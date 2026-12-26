import { defined } from './defined.js'
import { entryOf, fitOf, instrumentsWith, namesOf } from './lookup.js'
import type { Fit } from './lookup.js'
import type { Entry, Kind, Setting } from './types.js'

/** What sort of completion it is: a word of the language, a name of the song, an option, or a value. */
export type CompletionKind = Kind | 'name' | 'option' | 'value'

/** Something that could be typed at the cursor. */
export type Candidate = {
  readonly label: string
  readonly insert: string
  /** Where the cursor goes, counted from the start of `insert`. At its end without it. */
  readonly cursor?: number
  readonly kind: CompletionKind
  readonly detail: string
  readonly id: string
  readonly fit: Fit
  /** The package it has to be imported from first. */
  readonly importFrom?: string
  /** Lower ones come first. */
  readonly rank: number
  readonly uses: number
}

/** How well something fits. What the place is made for comes first, and what does nothing comes last. */
export const RANK = { best: 0, good: 1, fair: 2, silent: 3, missing: 4 } as const

export const quoted = (text: string): string => `'${text}'`

/** A value the way it stands in code. */
export const inCode = (value: unknown): string => typeof value === 'string' ? quoted(value) : String(value)

const isPlain = (value: unknown): boolean => ['string', 'number', 'boolean'].includes(typeof value)

const rangeText = ({ range, unit, isWhole }: Setting): ReadonlyArray<string> => {
  const inUnit = unit === undefined ? '' : ` ${unit}`
  if (range !== undefined) return [`${isWhole ? 'Whole, from' : 'From'} ${String(range[0])} to ${String(range[1])}${inUnit}.`]
  return unit === undefined ? [] : [`In ${unit}.`]
}

const usualText = ({ usual }: Setting): ReadonlyArray<string> => isPlain(usual) ? [`${inCode(usual)} without it.`] : []

/**
 * Say the range, the unit and the default of a value in one line.
 *
 * @param setting - A value or an option of an entry.
 * @returns The line, which is empty when none of them is known.
 *
 * @example
 * ```ts
 * factsOf(entryOf('.wide').takes[0]) // → 'From 0 to 1. 0.5 without it.'
 * ```
 */
export const factsOf = (setting: Setting): string => [...rangeText(setting), ...usualText(setting)].join(' ')

const isWithin = ({ range }: Setting, number: number): boolean => range === undefined || (number >= range[0] && number <= range[1])

/** Numbers that people choose, by the unit. */
const COMMON: Readonly<Record<string, ReadonlyArray<number>>> = {
  semitones: [0, 12, -12, 7, 5, 3, 4], BPM: [120, 128, 140, 174, 90, 100], s: [0.01, 0.1, 0.3, 1, 2], Hz: [100, 400, 1000, 4000, 10_000],
  'per bar': [1, 2, 4, 0.5, 8], bars: [4, 8, 16, 1, 2], dB: [-12, -6, -24, 6], octaves: [1, -1, 2, 0], cents: [10, 25, 50],
}
const EVERY_SECOND_STEP = [0, 4, 8, 12, 2, 6, 10, 14]
const AROUND_ONE = [2, 0.5, 4, 1.5, 8, 3]

const isWide = ([least, most]: readonly [number, number]): boolean => most - least > 2

const commonFor = ({ unit = '', name, range }: Setting): ReadonlyArray<number> => {
  if (name === 'steps') return EVERY_SECOND_STEP
  return COMMON[unit] ?? (range !== undefined && isWide(range) ? AROUND_ONE : [])
}

/** A share is easy to cut in pieces of a twentieth. */
const partsOf = ([least, most]: readonly [number, number]): ReadonlyArray<number> =>
  [...[0.25, 0.5, 0.75].map(part => Math.round(20 * (least + part * (most - least))) / 20), least, most]

/** Numbers to choose from: the default first, then what the examples use, then some from the whole range. The ends of a wide range say little. */
export const numbersFor = (setting: Setting): ReadonlyArray<number> => {
  const { usual, seen = [], range, choices = [], most = Infinity } = setting
  const parts = range === undefined || isWide(range) ? [] : partsOf([range[0], Math.min(range[1], most)])
  return [...new Set([usual, ...seen, ...choices, ...commonFor(setting), ...parts])]
    .filter(number => typeof number === 'number').filter(number => number <= most && isWithin(setting, number) && (!setting.isWhole || Number.isInteger(number)))
}

/** What a value is for, in one line. The default can differ from one instrument to another. */
export const lineAbout = (setting: Setting): string => {
  const line = setting.line ?? setting.about
  return [line, ...(line.includes(' without ') ? [] : usualText(setting))].join(' ')
}

/** What goes after the name of a word: brackets, with quotes when text comes first. */
const bracketsOf = ({ takes: [first], isConstant }: Entry): { readonly after: string; readonly back: number } => {
  if (isConstant) return { after: '', back: 0 }
  if (first === undefined) return { after: '()', back: 0 }
  const isText = first.takes[0] === 'text' && first.text !== 'values'
  return isText ? { after: "('')", back: 2 } : { after: '()', back: 1 }
}

/** Commands that also work without brackets, as in `.every(4, rev)`. */
const isBare = ({ kind, takes, id }: Entry): boolean => kind === 'command' && (takes.length === 0 || id === '.open')

type Written = {
  readonly name: string
  readonly rank: number
  readonly detail?: string
  readonly fit?: Fit
  readonly importFrom?: string | undefined
  /** Its brackets are there already. */
  readonly isCalled: boolean
  /** It stands for a change, where some commands need no brackets. */
  readonly isChange?: boolean
}

/** A word of the language as something to type. */
export const wordCandidate = (entry: Entry, { name, rank, detail = entry.what, fit = 'works', importFrom, isCalled, isChange = false }: Written): Candidate => {
  const { after, back } = isCalled || (isChange && isBare(entry)) ? { after: '', back: 0 } : bracketsOf(entry)
  const insert = `${name}${after}`
  return { label: name, insert, cursor: insert.length - back, kind: entry.kind, detail, id: entry.id, fit, ...defined({ importFrom }), rank, uses: entry.uses }
}

const inWords = (names: ReadonlyArray<string>): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`

const WHY = {
  works: ({ what }: Entry): string => what,
  silent: ({ isSilent, what }: Entry, instrument: string | undefined): string => `Does nothing ${isSilent ? 'yet' : `on ${instrument ?? 'this'}`}. ${what}`,
  missing: ({ name, what }: Entry): string => {
    const on = instrumentsWith(name)
    return `Only on ${inWords(on.slice(0, 4))}${on.length > 4 ? ' and others' : ''}. ${what}`
  },
}

/** A command after the dot of an instrument. Those that have no use there say so. */
export const commandCandidates = (entry: Entry, instrument: string | undefined, isCalled: boolean): ReadonlyArray<Candidate> => {
  const fit = fitOf(entry, instrument)
  // Without an instrument, a command that only some have may not be there.
  const isEverywhere = entry.on === undefined || instrument !== undefined
  const rank = { ...RANK, works: isEverywhere ? RANK.best : RANK.good }[fit]
  const names = fit === 'missing' ? [entry.name] : namesOf(entry)
  return names.map(name => wordCandidate(entry, { name, rank, detail: WHY[fit](entry, instrument), fit, isCalled }))
}

export const nameCandidate = (name: string, { detail, rank, id = '' }: { readonly detail: string; readonly rank: number; readonly id?: string }): Candidate =>
  ({ label: name, insert: name, kind: 'name', detail, id, fit: 'works', rank, uses: 0 })

/** What a piece of text is explained by. */
export const textCandidate = (label: string, { id, rank, uses = 0, insert = label, cursor = insert.length, detail = entryOf(id)?.what ?? '' }: {
  readonly id: string
  readonly rank: number
  readonly uses?: number
  readonly insert?: string
  readonly cursor?: number
  readonly detail?: string
}): Candidate => ({ label, insert, cursor, kind: 'text', detail, id, fit: 'works', rank, uses })
