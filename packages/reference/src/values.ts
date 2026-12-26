import { missingAfter } from './missing.js'
import { inCode, lineAbout, nameCandidate, numbersFor, quoted, RANK, wordCandidate } from './candidates.js'
import type { Candidate } from './candidates.js'
import { defined } from './defined.js'
import { LENGTHS, tracksFor } from './inside-text.js'
import { commandOn, COMMANDS, entryOf, fitOf, wordCalled, WORDS } from './lookup.js'
import { isBeingMade, parametersAround } from './slots.js'
import type { Place, Slot } from './slots.js'
import { variableCalled } from './song.js'
import type { Receiver } from './song.js'
import type { Entry, Setting, Takes } from './types.js'

type Value = Pick<Candidate, 'label' | 'rank'> & Partial<Candidate>

const value = (slot: Slot, { label, insert = label, ...fields }: Value): Candidate => ({
  label, insert, cursor: insert.length, kind: 'value', id: slot.owner?.id ?? '', fit: 'works', uses: 0,
  detail: slot.setting === undefined ? '' : lineAbout(slot.setting), ...fields,
})

const numbers = (_place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { setting } = slot
  if (setting === undefined) return []
  const known = numbersFor(setting)
  return known.map((number, index) => value(slot, { label: String(number), rank: setting.text === 'length' ? RANK.good : RANK.best, uses: known.length - index }))
}

/** Text in its quotes. The empty one is for text of your own. */
const texts = (place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { text, choices = [], seen = [] } = slot.setting ?? {}
  if (text === 'track' || text === 'tracks' || text === 'bus') {
    return tracksFor(place, text).map(track => ({ ...track, label: quoted(track.label), insert: quoted(track.insert), cursor: track.insert.length + 2 }))
  }
  const known = [...new Set([...choices, ...seen, ...(text === 'length' ? LENGTHS : [])])].filter(one => typeof one === 'string')
  const { after, back } = missingAfter(place, slot, "'")
  return [
    ...known.map((one, index) => value(slot, { label: quoted(one), insert: `${quoted(one)}${after}`, cursor: quoted(one).length + after.length - back, rank: RANK.best, uses: known.length - index })),
    value(slot, { label: "''", cursor: 1, rank: RANK.good }),
  ]
}

const switches = (_place: Place, slot: Slot): ReadonlyArray<Candidate> =>
  [true, false].map(state => value(slot, { label: inCode(state), rank: RANK.best, uses: slot.setting?.usual === state ? 0 : state ? 2 : 1 }))

const inBrackets = (label: string, insert: string) => (_place: Place, slot: Slot): ReadonlyArray<Candidate> =>
  [value(slot, { label, insert, cursor: insert.length / 2, rank: RANK.good })]

/** What people change now and then: when a pattern plays and how high. */
const TIMED = new Set(['Rhythm', 'Speed', 'Feel', 'Pitch'])
const isTimed = ({ group, others = [] }: Entry): boolean => TIMED.has(group) || others.some(name => TIMED.has(commandOn(name)?.group ?? ''))

/** Commands without an instrument, and a function for everything else. A song with imports only has the function. */
const changes = (place: Place, slot: Slot): ReadonlyArray<Candidate> => [
  ...(place.song.kind === 'live' ? freeCommands(place, slot, { rank: RANK.good, isChange: true }) : []),
  value(slot, { label: 'p => p', rank: RANK.good, uses: 2, detail: 'A change of your own. Go on with a dot.' }),
]

const freeCommands = (place: Place, { instrument }: Slot, { rank, isChange }: { readonly rank: number; readonly isChange: boolean }): ReadonlyArray<Candidate> => COMMANDS
  .filter(([, entry]) => entry.places.includes('change') && entry.on === undefined && !entry.isSilent)
  .map(([name, entry]) => {
    const fit = fitOf(entry, instrument)
    const ranked = isChange && isTimed(entry) ? RANK.best : rank
    const candidate = wordCandidate(entry, { name, rank: fit === 'works' ? ranked : RANK.silent, fit, isCalled: isCalled(place), isChange })
    return isChange ? { ...candidate, uses: 100 * (entry.changes ?? 0) + candidate.uses } : candidate
  })

const isCalled = ({ cursor: { tokens, end, to, from } }: Place): boolean => tokens[to === from ? end : end + 1]?.text === '('

const wordsFor = (place: Place, wanted: (typeof WORDS)[number]['kind'], rank: number, importedRank = Math.min(rank, RANK.good)): ReadonlyArray<Candidate> => WORDS
  .filter(({ kind, songs }) => kind === wanted && songs.includes(place.song.kind))
  .map(entry => {
    // What a song imported is what it is written with.
    const isMissing = entry.from !== undefined && place.song.kind === 'imports' && !place.song.imported.has(entry.name)
    const isImported = place.song.imported.has(entry.name)
    return wordCandidate(entry, { name: entry.name, rank: isImported ? importedRank : isMissing ? rank + 0.5 : rank, importFrom: isMissing ? entry.from : undefined, isCalled: isCalled(place) })
  })

const BY_KIND: Readonly<Record<Takes, (place: Place, slot: Slot) => ReadonlyArray<Candidate>>> = {
  number: numbers,
  text: texts,
  switch: switches,
  list: inBrackets('[ ]', '[]'),
  options: inBrackets('{ }', '{}'),
  // `.layer()` takes a part that is made right there. Other commands need the name of a track.
  track: (place, { setting }) => setting?.text === undefined ? wordsFor(place, 'instrument', RANK.fair) : [],
  movement: place => wordsFor(place, 'movement', RANK.good),
  change: changes,
  function: () => [],
}

const isPlace = (kind: Receiver['kind'], { takes, holds }: Setting): boolean => {
  if (kind === 'part') return holds === 'parts' || takes.includes('track')
  return kind !== 'other' && (takes.includes('change') || (kind === 'function' && takes.includes('function')))
}

/** The names a song made, and those of the functions around the cursor. Names of what the place is for come first. */
export const namesOf = (place: Place, rank: number, setting?: Setting): ReadonlyArray<Candidate> => {
  const { song, cursor } = place
  const around = parametersAround(place)
  // A word that was imported is explained as that word.
  const isWord = (name: string): boolean => song.imported.has(name) && wordCalled(name, song.kind) !== undefined
  const variables = [...song.names].filter(name => !isWord(name) && !around.includes(name) && name !== cursor.tokens[cursor.end]?.text && !isBeingMade(place, name))
  return [
    ...around.map(name => ({ ...nameCandidate(name, { rank: RANK.best, detail: 'What this function gets.' }), uses: 2000 })),
    ...variables.map(name => {
      const { kind, instrument } = variableCalled(song, name, { before: cursor.end })
      const isWanted = setting !== undefined && isPlace(kind, setting)
      return { ...nameCandidate(name, { rank: isWanted ? RANK.best : rank, detail: 'A name this song made.', ...defined({ id: instrument }) }), uses: 1000 }
    }),
  ]
}

/** Every word that gives a value, for a place that the reference knows nothing about. */
const anything = (place: Place, slot: Slot, rank: number): ReadonlyArray<Candidate> => [
  ...namesOf(place, rank, slot.setting),
  ...wordsFor(place, 'instrument', rank, rank),
  ...wordsFor(place, 'function', rank + 1, rank),
  ...(place.song.kind === 'live' ? freeCommands(place, {}, { rank: rank + 1, isChange: false }) : wordsFor(place, 'effect', rank + 1, rank)),
  ...wordsFor(place, 'movement', rank + 1, rank),
]

const sections = (place: Place): ReadonlyArray<Candidate> => wordsFor(place, 'function', RANK.best).filter(({ id }) => entryOf(id)?.isSection)

/** What is in a list, by what the option or value holds. */
const listed = (place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { setting } = slot
  if (setting?.holds === 'effects') return wordsFor(place, 'effect', RANK.best)
  if (setting?.holds === 'sections') return sections(place)
  if (setting?.holds === 'parts') return wordsFor(place, 'instrument', RANK.best)
  const steps = ['1', '0'].map(label => value(slot, { label, rank: RANK.best, detail: label === '1' ? 'A hit, or the first of the numbers.' : 'A rest, or the start.' }))
  return setting?.text === undefined ? steps : [...texts(place, slot), ...steps]
}

/**
 * Whatever can be a value at the cursor.
 *
 * @param place - The song and the cursor.
 * @param slot - What the place is for.
 */
export const valuesFor = (place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { setting, isListed, index } = slot
  if (isListed) return [...listed(place, slot), ...anything(place, slot, RANK.good)]
  // The brackets have room for no more.
  if (setting === undefined && index !== undefined) return []
  if (setting === undefined || setting.takes.length === 0) return anything(place, slot, RANK.best)
  const made = setting.takes.flatMap(kind => BY_KIND[kind](place, slot))
  // A song with imports can make any value with a function.
  return [...made, ...namesOf(place, RANK.fair, setting), ...(place.song.kind === 'imports' ? wordsFor(place, 'function', RANK.fair) : [])]
}

/** What can begin a line: the names of the song to go on with, and every line of its own. */
export const linesFor = (place: Place): ReadonlyArray<Candidate> => {
  if (place.song.kind === 'imports') return anything(place, {}, RANK.best)
  const once = ['bpm', 'key', 'seed'].filter(name => place.song.used.has(name) && !place.cursor.typed.startsWith(name))
  return [
    ...namesOf(place, RANK.best),
    ...wordsFor(place, 'instrument', RANK.best),
    ...wordsFor(place, 'line', RANK.best).map(line => once.includes(line.label) ? { ...line, rank: RANK.fair } : line),
  ]
}

/** The options an object can have, without those it has. */
export const optionsFor = ({ owner, instrument, options = [] }: Slot, taken: ReadonlySet<string>, hasColon: boolean): ReadonlyArray<Candidate> => options
  .filter(({ name }) => !name.includes('.') && !taken.has(name))
  .map(setting => {
    const isSilent = setting.about.endsWith('Does nothing yet.')
    const command = setting.command === undefined ? undefined : commandOn(setting.command, instrument)
    return {
      label: setting.name, ...keyFor(setting, hasColon), kind: 'option', detail: lineAbout(setting), id: (command ?? owner)?.id ?? '',
      fit: isSilent ? 'silent' : 'works', rank: isSilent ? RANK.silent : RANK.best, uses: command?.uses ?? 0,
    }
  })

/** The name of an option, with what comes after it when that is not there yet. */
const keyFor = ({ name, takes }: Setting, hasColon: boolean): Pick<Candidate, 'insert' | 'cursor'> => {
  if (hasColon) return { insert: name, cursor: name.length }
  return takes[0] === 'options' ? { insert: `${name}: {}`, cursor: name.length + 3 } : { insert: `${name}: `, cursor: name.length + 2 }
}

/** The words of a package that a song can import. */
export const importsFrom = (packageName: string | undefined, taken: ReadonlySet<string>): ReadonlyArray<Candidate> => WORDS
  .filter(({ from, name }) => from !== undefined && !taken.has(name) && (packageName === undefined || from === packageName))
  .map(({ name, what, id, uses }) => ({ label: name, insert: name, kind: 'name', detail: what, id, fit: 'works', rank: RANK.best, uses }))

export const PACKAGES: ReadonlyArray<string> = [...new Set(WORDS.flatMap(({ from }) => from === undefined ? [] : [from]))]

