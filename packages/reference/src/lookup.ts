import { REFERENCE } from './generated.js'
import type { Entry, SongKind } from './types.js'

const BY_ID: ReadonlyMap<string, Entry> = new Map(REFERENCE.map(entry => [entry.id, entry]))

/**
 * Find a word of the language.
 *
 * @param id - As in {@link Entry}: `kick`, `.cut` or `bass.filter`.
 * @returns The entry, or `undefined` when there is none.
 *
 * @example
 * ```ts
 * entryOf('.rev')?.what // → 'Play the pattern backwards.'
 * ```
 */
export const entryOf = (id: string): Entry | undefined => BY_ID.get(id)

const byName = (entries: ReadonlyArray<readonly [string, Entry]>): ReadonlyMap<string, ReadonlyArray<Entry>> => {
  const groups = new Map<string, Entry[]>()
  entries.forEach(([name, entry]) => { groups.set(name, [...(groups.get(name) ?? []), entry]) })
  return groups
}

/** Six commands of `fm6` share an entry. All other names have one of their own. */
export const namesOf = (entry: Entry): ReadonlyArray<string> =>
  entry.name.startsWith('op1') ? [entry.name, ...(entry.others ?? [])] : [entry.name]

/** Every command with each of its names. */
export const COMMANDS: ReadonlyArray<readonly [name: string, entry: Entry]> =
  REFERENCE.filter(({ kind }) => kind === 'command').flatMap(entry => namesOf(entry).map(name => [name, entry] as const))

const COMMANDS_BY_NAME = byName(COMMANDS)

/** What an instrument means by a command. Without an instrument, what most of them mean. */
export const commandOn = (name: string, instrument?: string): Entry | undefined => {
  const entries = COMMANDS_BY_NAME.get(name) ?? []
  const own = instrument === undefined ? undefined : entries.find(({ on }) => on?.includes(instrument))
  return own ?? entries.find(({ on }) => on === undefined) ?? (instrument === undefined ? entries[0] : undefined)
}

/** The instruments that have a command, when not all do. */
export const instrumentsWith = (name: string): ReadonlyArray<string> => (COMMANDS_BY_NAME.get(name) ?? []).flatMap(({ on = [] }) => on)

/** Every word that stands without a dot. */
export const WORDS: ReadonlyArray<Entry> = REFERENCE.filter(({ kind }) => kind !== 'command' && kind !== 'text')

const WORDS_BY_NAME = byName(WORDS.map(entry => [entry.name, entry]))

/** A word without a dot. */
export const wordCalled = (name: string, song: SongKind): Entry | undefined =>
  WORDS_BY_NAME.get(name)?.find(({ songs }) => songs.includes(song))

/** Whether something works, does nothing, or stops the song because the instrument does not have it. */
export type Fit = 'works' | 'silent' | 'missing'

export const fitOf = (entry: Entry, instrument: string | undefined): Fit => {
  if (entry.isSilent) return 'silent'
  if (instrument === undefined) return 'works'
  if (entry.on !== undefined && !entry.on.includes(instrument)) return 'missing'
  return entry.nothingOn?.includes(instrument) ? 'silent' : 'works'
}
