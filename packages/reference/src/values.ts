import { inCode, lineAbout, nameCandidate, numbersFor, quoted, RANK, wordCandidate } from './candidates.js'
import type { Candidate } from './candidates.js'
import { defined } from './defined.js'
import { tracksFor } from './inside-text.js'
import { commandOn, COMMANDS, wordCalled, WORDS } from './lookup.js'
import { isBeingMade, parametersAround } from './slots.js'
import type { Place, Slot } from './slots.js'
import { variableCalled } from './song.js'
import type { Setting, Takes } from './types.js'

type Value = Pick<Candidate, 'label' | 'rank'> & Partial<Candidate>

const value = (slot: Slot, { label, insert = label, ...fields }: Value): Candidate => ({
  label, insert, cursor: insert.length, kind: 'value', id: slot.owner?.id ?? '', fits: true, uses: 0,
  detail: slot.setting === undefined ? '' : lineAbout(slot.setting), ...fields,
})

const numbers = (_place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { setting } = slot
  if (setting === undefined) return []
  const known = numbersFor(setting)
  return known.map((number, index) => value(slot, { label: String(number), rank: RANK.best, uses: known.length - index }))
}

/** Text in its quotes. The empty one is for text of your own. */
const texts = (place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { text, choices = [], seen = [] } = slot.setting ?? {}
  if (text === 'track' || text === 'tracks' || text === 'bus') {
    return tracksFor(place, text).map(track => ({ ...track, label: quoted(track.label), insert: quoted(track.insert), cursor: track.insert.length + 2 }))
  }
  const known = [...new Set([...choices, ...seen])].filter(one => typeof one === 'string')
  return [
    ...known.map((one, index) => value(slot, { label: quoted(one), rank: RANK.best, uses: known.length - index })),
    value(slot, { label: "''", cursor: 1, rank: RANK.good }),
  ]
}

const switches = (_place: Place, slot: Slot): ReadonlyArray<Candidate> =>
  [true, false].map(state => value(slot, { label: inCode(state), rank: RANK.best, uses: slot.setting?.usual === state ? 0 : state ? 2 : 1 }))

const inBrackets = (label: string, insert: string) => (_place: Place, slot: Slot): ReadonlyArray<Candidate> =>
  [value(slot, { label, insert, cursor: insert.length / 2, rank: RANK.good })]

/** Commands without an instrument, and a function for everything else. A song with imports only has the function. */
const changes = (place: Place, slot: Slot): ReadonlyArray<Candidate> => [
  ...(place.song.kind === 'live' ? freeCommands(place, RANK.good, true) : []),
  value(slot, { label: 'p => p', rank: RANK.good, uses: 2, detail: 'A change of your own. Go on with a dot.' }),
]

const freeCommands = (place: Place, rank: number, isChange: boolean): ReadonlyArray<Candidate> => COMMANDS
  .filter(([, entry]) => entry.places.includes('change') && entry.on === undefined && !entry.isSilent)
  .map(([name, entry]) => wordCandidate(entry, { name, rank, isCalled: isCalled(place), isChange }))

const isCalled = ({ cursor: { tokens, end, to, from } }: Place): boolean => tokens[to === from ? end : end + 1]?.text === '('

const wordsFor = (place: Place, wanted: (typeof WORDS)[number]['kind'], rank: number): ReadonlyArray<Candidate> => WORDS
  .filter(({ kind, songs }) => kind === wanted && songs.includes(place.song.kind))
  .map(entry => wordCandidate(entry, { name: entry.name, rank, isCalled: isCalled(place) }))

const BY_KIND: Readonly<Record<Takes, (place: Place, slot: Slot) => ReadonlyArray<Candidate>>> = {
  number: numbers,
  text: texts,
  switch: switches,
  list: inBrackets('[ ]', '[]'),
  options: inBrackets('{ }', '{}'),
  // `.layer()` takes a part that is made right there. Other commands need the name of a track.
  track: (place, { setting }) => [...namesOf(place, RANK.good), ...(setting?.text === undefined ? wordsFor(place, 'instrument', RANK.fair) : [])],
  movement: place => wordsFor(place, 'movement', RANK.good),
  change: changes,
  function: () => [],
}

/** The names a song made, and those of the functions around the cursor. */
export const namesOf = (place: Place, rank: number): ReadonlyArray<Candidate> => {
  const { song, cursor } = place
  const around = parametersAround(place)
  const variables = song.names.filter(name => !around.includes(name) && name !== cursor.tokens[cursor.end]?.text && !isBeingMade(place, name))
  return [
    ...around.map(name => ({ ...nameCandidate(name, { rank: RANK.best, detail: 'What this function gets.' }), uses: 1000 })),
    ...variables.map(name => {
      const { instrument } = variableCalled(song, name, { before: cursor.end })
      // A variable called `lead` is meant more often than the instrument.
      const uses = song.values.has(name) && wordCalled(name, song.kind) !== undefined ? 1000 : 0
      return { ...nameCandidate(name, { rank, detail: 'A name this song made.', ...defined({ id: instrument }) }), uses }
    }),
  ]
}

/** Every word that gives a value, for a place that the reference knows nothing about. */
const anything = (place: Place, rank: number): ReadonlyArray<Candidate> => [
  ...namesOf(place, rank),
  ...wordsFor(place, 'instrument', rank),
  ...wordsFor(place, 'function', rank + 1),
  ...(place.song.kind === 'live' ? freeCommands(place, rank + 1, false) : wordsFor(place, 'effect', rank + 1)),
  ...wordsFor(place, 'movement', rank + 1),
]

/** What is in a list, by the name of the option or value that holds it. */
const listed = (place: Place, slot: Slot): ReadonlyArray<Candidate> => {
  const { setting } = slot
  if (setting?.name === 'effects') return wordsFor(place, 'effect', RANK.best)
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
  if (isListed) return [...listed(place, slot), ...anything(place, RANK.good)]
  // The brackets have room for no more.
  if (setting === undefined && index !== undefined) return []
  if (setting === undefined || setting.takes.length === 0) return anything(place, RANK.best)
  const made = setting.takes.flatMap(kind => BY_KIND[kind](place, slot))
  // A song with imports can make any value with a function.
  return [...made, ...namesOf(place, RANK.fair), ...(place.song.kind === 'imports' ? wordsFor(place, 'function', RANK.fair) : [])]
}

/** What can begin a line: the names of the song to go on with, and every line of its own. */
export const linesFor = (place: Place): ReadonlyArray<Candidate> => {
  if (place.song.kind === 'imports') return anything(place, RANK.best)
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
      fits: !isSilent, rank: isSilent ? RANK.silent : RANK.best, uses: command?.uses ?? 0,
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
  .map(({ name, what, id, uses }) => ({ label: name, insert: name, kind: 'name', detail: what, id, fits: true, rank: RANK.best, uses }))

export const PACKAGES: ReadonlyArray<string> = [...new Set(WORDS.flatMap(({ from }) => from === undefined ? [] : [from]))]

