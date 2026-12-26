import { factsOf, nameCandidate, numbersFor, RANK, textCandidate } from './candidates.js'
import type { Candidate } from './candidates.js'
import { defined } from './defined.js'
import { CHORD_ENDINGS, CHORD_TYPES, SCALES } from './generated.js'
import { wordCalled } from './lookup.js'
import type { Place, Slot } from './slots.js'
import { tracksOf } from './song.js'
import type { Track } from './song.js'
import type { Setting, TextKind } from './types.js'

/** Text between quotes, cut at the cursor. */
export type Text = { readonly before: string; readonly after: string }

/** Candidates for a piece of text, which starts `back` characters before the cursor and ends `ahead` characters after it. */
export type Piece = { readonly back: number; readonly ahead: number; readonly candidates: ReadonlyArray<Candidate> }

const LETTERS = 'cdefgab'
const ROOTS: ReadonlyArray<string> = Array.from(LETTERS).flatMap(letter => [letter, `${letter}#`, `${letter}b`])
const PLAIN_ROOTS = new Set(['c', 'd', 'e', 'f', 'g', 'a', 'b', 'c#', 'eb', 'f#', 'ab', 'bb'])

const pieceAt = ({ before, after }: Text, separators: string): Pick<Piece, 'back' | 'ahead'> => {
  const separator = new RegExp(`[${separators}]`)
  return { back: before.split(separator).at(-1)?.length ?? 0, ahead: after.split(separator, 1)[0]?.length ?? 0 }
}

// ── What a track plays ───────────────────────────────────────────────────────

const STEP_ENDS = String.raw`\s[\]<>,*@!?()|`

/** The bracket in the text that is still open. */
const openIn = (before: string): string | undefined => {
  const open = new Array<string>()
  Array.from(before.matchAll(/[[\]<>]/g), ([bracket]) => {
    if (bracket === '[' || bracket === '<') open.push(bracket)
    else open.pop()
  })
  return open.at(-1)
}

// ── What kind of step comes next ─────────────────────────────────────────────

type StepKind = 'note' | 'chord' | 'number'

const KINDS: ReadonlyArray<readonly [kind: StepKind, step: RegExp]> = [['note', /^[a-g][#b]?-?\d$/i], ['number', /^-?\d+$/], ['chord', /^[a-g][#b]?[a-z]*\d*$/]]

const kindOfStep = (step: string): StepKind | undefined => KINDS.find(([, pattern]) => pattern.test(step))?.[0]

const stepsIn = (text: string): ReadonlyArray<string> => text.split(/[\s[\]<>,*@!?()|]+/).filter(step => step !== '')

/** The last kind that something was in the text, and else the first behind it. */
const kindAround = ({ before, after }: Text): StepKind | undefined => {
  const earlier = stepsIn(before)
  const typed = /[\s[\]<>,]$|^$/.test(before) ? 0 : 1
  return earlier.slice(0, earlier.length - typed).map(kindOfStep).findLast(kind => kind !== undefined) ?? stepsIn(after).map(kindOfStep).find(kind => kind !== undefined)
}

/** The steps of one kind that a song has. */
const ownSteps = ({ song }: Place, wanted: StepKind): ReadonlyArray<string> =>
  [...new Set(song.tokens.filter(({ kind }) => kind === 'text').flatMap(({ text }) => stepsIn(text.slice(1, -1))).filter(step => kindOfStep(step) === wanted))]

const OWN = { here: 5, song: 4 }

/** How often a step of the song is meant: more often when it is in this text. */
const usesOf = (steps: ReadonlyArray<string>, step: string): number => steps.includes(step) ? OWN.here : OWN.song

const COMMON_NOTES = new Set(['a2', 'c3', 'e3', 'a1', 'c4', 'e4', 'a3', 'g3', 'a4', 'c5'])

/** The notes a song has, then those near the last one, then those in the examples. */
const notesFor = (place: Place, { before, after }: Text, rank: number = RANK.good): ReadonlyArray<Candidate> => {
  const here = stepsIn(`${before} ${after}`).filter(step => kindOfStep(step) === 'note')
  const own = ownSteps(place, 'note')
  const octave = stepsIn(before).findLast(step => kindOfStep(step) === 'note')?.at(-1)
  const others = [1, 2, 3, 4, 5, 6, 0, 7].flatMap(height => ROOTS.map(root => `${root}${String(height)}`)).filter(note => !own.includes(note))
  const isNear = (note: string): boolean => PLAIN_ROOTS.has(note.slice(0, -1)) && (octave === undefined ? COMMON_NOTES.has(note) : note.endsWith(octave))
  return [
    ...own.map(note => textCandidate(note, { id: 'text a2 c#3 eb3', rank, uses: usesOf(here, note), detail: 'A note this song has.' })),
    ...others.map(note => textCandidate(note, { id: 'text a2 c#3 eb3', rank: isNear(note) || COMMON_NOTES.has(note) ? rank : RANK.fair, uses: isNear(note) ? 5 - note.length : COMMON_NOTES.has(note) ? 1 : 0, detail: `The note ${note}.` })),
  ]
}

const chordsFor = (place: Place, { before, after }: Text, rank: number): ReadonlyArray<Candidate> => {
  const own = ownSteps(place, 'chord')
  const here = stepsIn(`${before} ${after}`)
  return ROOTS.flatMap(root => CHORD_ENDINGS.map((ending, order) => {
    const chord = `${root}${ending}`
    const isPlain = order < 2 && PLAIN_ROOTS.has(root)
    return textCandidate(chord, {
      id: 'text am f c g', rank: isPlain || own.includes(chord) ? rank : RANK.fair, uses: own.includes(chord) ? usesOf(here, chord) : isPlain ? 3 - root.length : 0, detail: `The chord ${chord}.`,
    })
  }))
}

const degreesFor = (rank: number): ReadonlyArray<Candidate> => ['0', '1', '2', '3', '4', '5', '6', '7'].map(step =>
  textCandidate(step, { id: 'text 0 2 4 7', rank, uses: 1, detail: `Step ${step} of the scale. 0 is its root.` }))

const HIT = (rank: number): Candidate => textCandidate('x', { id: 'text x ~ x ~', rank, uses: 3, detail: 'A hit.' })
/** A quarter of a bar, in the four 16ths that people write drums in. */
const BEATS: ReadonlyArray<Candidate> = ['x---', '--x-', 'x-x-', '----', '-x-x', '---x', 'x--x', 'xxxx'].map((beat, place) =>
  textCandidate(beat, { id: 'text x ~ x ~', rank: RANK.good, uses: -place, detail: 'Four 16ths.' }))

const RESTS: ReadonlyArray<Candidate> = [
  textCandidate('~', { id: 'text x ~ x ~', rank: RANK.good, detail: 'A rest.' }),
  textCandidate('-', { id: 'text x ~ x ~', rank: RANK.fair, detail: 'A rest.' }),
]
const HOLD = textCandidate('_', { id: 'text a2 _ _ c3', rank: RANK.fair })
const GROUPS: ReadonlyArray<Candidate> = [
  textCandidate('[ ]', { id: 'text a2 [c3 e3]', rank: RANK.fair, insert: '[]', cursor: 1, detail: 'Several in the time of one.' }),
  textCandidate('< >', { id: 'text <a2 c3>', rank: RANK.fair, insert: '<>', cursor: 1 }),
]

/** What changes the step before the cursor. */
const AFTER_STEP: ReadonlyArray<Candidate> = [
  textCandidate('*2', { id: 'text x*4', rank: RANK.good, uses: 4, detail: 'Twice in the time of one.' }),
  textCandidate('*4', { id: 'text x*4', rank: RANK.good, uses: 3 }),
  textCandidate('!2', { id: 'text a2!3 c3', rank: RANK.good, detail: 'The same step twice.' }),
  textCandidate('(3,8)', { id: 'text x(3,8)', rank: RANK.good, uses: 2 }),
]
const LONGER = textCandidate('@2', { id: 'text a2 _ _ c3', rank: RANK.good, uses: 1, detail: 'Twice as long as the others.' })
const BY_CHANCE = textCandidate('?', { id: 'text x*8?', rank: RANK.good, uses: 1 })

const NUMBERS_AFTER: Readonly<Record<string, { readonly id: string; readonly values: ReadonlyArray<string>; readonly detail: string }>> = {
  '*': { id: 'text x*4', values: ['4', '8', '2', '16', '3'], detail: 'times in the time of one.' },
  '!': { id: 'text a2!3 c3', values: ['2', '3', '4'], detail: 'times the same step.' },
  '@': { id: 'text a2 _ _ c3', values: ['3', '2', '4', '6'], detail: 'times as long as the others.' },
  '?': { id: 'text x*8?', values: ['0.2', '0.3', '0.7'], detail: 'is the chance that it is left out.' },
  '(': { id: 'text x(3,8)', values: ['3,8', '5,8', '7,16'], detail: 'hits, then the steps they are spread over.' },
}

/** The number after a mark such as `*`. */
const afterMark = (text: Text): Piece | undefined => {
  const [, mark = '', typed = ''] = /([*!@?(])([\d.,]*)$/.exec(text.before) ?? []
  const numbers = NUMBERS_AFTER[mark]
  if (numbers === undefined) return undefined
  return {
    back: typed.length, ahead: /^[\d.,]*/.exec(text.after)?.[0].length ?? 0,
    candidates: numbers.values.map((value, place) => {
      const insert = mark === '(' && !text.after.includes(')') ? `${value})` : value
      return textCandidate(value, { id: numbers.id, rank: RANK.best, uses: -place, insert, detail: `${value} ${numbers.detail}` })
    }),
  }
}

/** Marks and the entries that explain them. */
const MARKS: ReadonlyArray<readonly [mark: RegExp, id: string]> = [
  [/\*[\d.]*/g, 'text x*4'], [/![\d]*/g, 'text a2!3 c3'], [/@[\d.]*|_/g, 'text a2 _ _ c3'], [/\?[\d.]*/g, 'text x*8?'], [/\([\d,\s]*\)?/g, 'text x(3,8)'], [/[<>]/g, 'text <a2 c3>'], [/[[\]]/g, 'text a2 [c3 e3]'],
]

/**
 * The mark that the cursor is in or right behind.
 *
 * @param text - The text with its quotes.
 * @param position - The place in it.
 */
export const markAt = (text: string, position: number): { readonly id: string; readonly from: number; readonly to: number } | undefined => MARKS
  .flatMap(([mark, id]) => Array.from(text.matchAll(mark), ({ 0: found, index }) => ({ id, from: index, to: index + found.length })))
  .find(({ from, to }) => from < position && position <= to)

const ENDS_A_STEP = /(?:^|[\s[<,])(?:[xX~\-.]*[xX]|[a-g][#b]?(?:\d|[a-z][a-z\d]*)?|-?(?:\d*\.)?\d+)$|[\]>)]$/

/** Marks that go on with the step before the cursor, without replacing it. */
const modifiersFor = ({ before, after }: Text, isSetting: boolean): ReadonlyArray<Candidate> => {
  if (!ENDS_A_STEP.test(before) || !/^(?:$|[\s\]>,])/.test(after)) return []
  // After one letter, the number of a note is more likely.
  const isLetter = /(?:^|[^\w#])[a-g]$/i.test(before)
  const marks = [...AFTER_STEP, ...(openIn(before) === '<' ? [] : [LONGER]), ...(isSetting ? [] : [BY_CHANCE])]
  return isLetter ? marks.map(mark => ({ ...mark, rank: RANK.fair })) : marks
}

/** Drums that also play notes. */
export const TUNED = ['tom', 'conga', 'kick808']

const isRhythm = ({ instrument, owner, index }: Slot): boolean =>
  wordCalled(instrument ?? '', 'live')?.plays === 'hits' || owner?.id === '.mask' || (owner?.name.toLowerCase() === 'arp' && index === 1)

const pitchesFor = (place: Place, text: Text): ReadonlyArray<Candidate> => {
  const wanted = kindAround(text)
  const rankOf = (kind: StepKind): number => wanted === kind ? RANK.best : RANK.fair
  return [...notesFor(place, text, wanted === undefined ? RANK.good : rankOf('note')), ...degreesFor(rankOf('number')), ...chordsFor(place, text, rankOf('chord'))]
}

const stepsFor = (place: Place, slot: Slot, text: Text): ReadonlyArray<Candidate> => {
  const steps = [...RESTS, HOLD, ...GROUPS]
  if (!isRhythm(slot)) return [HIT(RANK.fair), ...steps, ...pitchesFor(place, text)]
  return [HIT(RANK.best), ...steps, ...BEATS, ...(TUNED.includes(slot.instrument ?? '') ? [...notesFor(place, text), ...degreesFor(RANK.fair)] : [])]
}

const wholeTexts = ({ seen = [] }: Setting, { before, after }: Text): ReadonlyArray<Candidate> => before !== '' || after !== '' ? [] : seen.filter(text => typeof text === 'string')
  .map((text, place) => textCandidate(text, { id: '', rank: RANK.best, uses: seen.length - place, detail: 'As in the examples.' }))

const notation = (place: Place, slot: Slot, text: Text): ReadonlyArray<Piece> => {
  const after = afterMark(text)
  if (after !== undefined) return [after]
  const choices = slot.setting?.choices ?? []
  return [
    { ...pieceAt(text, STEP_ENDS), candidates: [...(slot.setting === undefined ? [] : wholeTexts(slot.setting, text)), ...words(choices), ...stepsFor(place, slot, text)] },
    { back: 0, ahead: 0, candidates: modifiersFor(text, false) },
  ]
}

const words = (choices: ReadonlyArray<unknown>, detail = 'One of its choices.'): ReadonlyArray<Candidate> =>
  choices.map((choice, place) => textCandidate(String(choice), { id: '', rank: RANK.best, uses: choices.length - place, detail }))

// ── Settings ─────────────────────────────────────────────────────────────────

const valuesOf = (setting: Setting): ReadonlyArray<string> => {
  const { choices = [] } = setting
  if (choices.length > 0) return choices.map(String)
  if (setting.takes.includes('switch')) return ['true', 'false']
  return numbersFor(setting).map(String)
}

const values = (_place: Place, { setting }: Slot, text: Text): ReadonlyArray<Piece> => {
  if (setting === undefined) return []
  const after = afterMark(text)
  if (after !== undefined) return [after]
  const rest = textCandidate('~', { id: '', rank: RANK.fair, detail: 'It stays as it was.' })
  return [
    { ...pieceAt(text, STEP_ENDS), candidates: [...wholeTexts(setting, text), ...words(valuesOf(setting), factsOf(setting)), rest, ...GROUPS] },
    { back: 0, ahead: 0, candidates: modifiersFor(text, true) },
  ]
}

// ── Names ────────────────────────────────────────────────────────────────────

/** The track of the line that the cursor is in, which cannot follow itself. */
const ownName = ({ cursor: { tokens, start } }: Place): string | undefined => tokens[start]?.text

const nameOf = ({ name, instrument }: Track): Candidate =>
  nameCandidate(name, { rank: RANK.best, detail: instrument === undefined ? 'A track of this song.' : `A track of this song: ${wordCalled(instrument, 'live')?.what ?? ''}`, ...defined({ id: instrument }) })

/** The buses that a song has without writing them. */
export const READY_BUSES = ['room', 'hall', 'echo']
const ALWAYS_THERE: ReadonlyArray<Candidate> = READY_BUSES.map(name => nameCandidate(name, { rank: RANK.good, detail: 'A bus that is always there.', id: '.send' }))

/** The tracks that text or a value can name. */
export const tracksFor = (place: Place, kind: TextKind | undefined): ReadonlyArray<Candidate> => {
  const others = tracksOf(place.song).filter(({ name }) => name !== ownName(place))
  if (kind !== 'bus') return others.map(nameOf)
  return [...others.filter(({ instrument }) => instrument === 'bus').map(nameOf), ...ALWAYS_THERE]
}

const names = (place: Place, { setting }: Slot, text: Text): ReadonlyArray<Piece> => {
  const piece = pieceAt(text, String.raw`\s,`)
  const others = setting?.text === 'tracks' ? `${text.before.slice(0, text.before.length - piece.back)} ${text.after.slice(piece.ahead)}`.split(/[\s,]+/) : []
  return [{ ...piece, candidates: tracksFor(place, setting?.text).filter(({ label }) => !others.includes(label)) }]
}

// ── Text that is one thing ───────────────────────────────────────────────────

const whole = ({ before, after }: Text, candidates: ReadonlyArray<Candidate>): ReadonlyArray<Piece> => [{ back: before.length, ahead: after.length, candidates }]

export const SEEN_SCALES = ['minor', 'major', 'dorian', 'minor pentatonic', 'phrygian']
const scaleCandidates: ReadonlyArray<Candidate> = SCALES.map(scale =>
  textCandidate(scale, { id: 'scale', rank: RANK.best, uses: SEEN_SCALES.includes(scale) ? SEEN_SCALES.length - SEEN_SCALES.indexOf(scale) : 0, detail: `The ${scale} scale.` }))

const rootCandidates: ReadonlyArray<Candidate> = ROOTS.map(root =>
  textCandidate(root, { id: 'key', rank: PLAIN_ROOTS.has(root) ? RANK.best : RANK.good, uses: root === 'a' ? 1 : 0, detail: `The note ${root}.` }))

const minorCandidates: ReadonlyArray<Candidate> = ROOTS.map(root =>
  textCandidate(`${root}m`, { id: 'key', rank: RANK.good, detail: `The key of ${root} minor.` }))

/** A root, then a scale. */
const key = (_place: Place, _slot: Slot, text: Text): ReadonlyArray<Piece> => {
  const root = /^\s*[a-g][#b]?\s+/i.exec(text.before)?.[0]
  if (root !== undefined) return whole({ before: text.before.slice(root.length), after: text.after }, scaleCandidates)
  return [{ ...pieceAt(text, String.raw`\s`), candidates: [...rootCandidates, ...minorCandidates] }]
}

const LENGTHS_ABOUT: ReadonlyArray<readonly [length: string, detail: string]> = [
  ['8.', 'Three 16ths.'], ['8', 'An 8th note.'], ['16', 'A 16th note.'], ['4', 'A quarter note.'], ['8t', 'Three in the time of a quarter note.'],
  ['4.', 'Three 8ths.'], ['16.', 'Three 32nds.'], ['4t', 'Three in the time of a half note.'], ['2', 'Half a bar.'], ['1', 'A whole bar.'],
]
/** The lengths of notes that people write, the most frequent first. */
export const LENGTHS: ReadonlyArray<string> = LENGTHS_ABOUT.map(([length]) => length)
const lengthCandidates: ReadonlyArray<Candidate> = LENGTHS_ABOUT.map(([length, detail], place) => textCandidate(length, { id: '.echo', rank: RANK.best, uses: LENGTHS.length - place, detail }))

const chordCandidates: ReadonlyArray<Candidate> = CHORD_TYPES.map((type, place) => textCandidate(type, { id: 'chord', rank: RANK.best, uses: -place, detail: `A ${type} chord.` }))

const degreeCandidates: ReadonlyArray<Candidate> = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°', 'i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'].map((degree, place) =>
  textCandidate(degree, { id: 'progression', rank: place < 7 ? RANK.best : RANK.good, uses: -place, detail: `The chord on step ${degree} of the key.` }))

const chordRoots = [...rootCandidates, ...minorCandidates]

const READERS: Readonly<Record<TextKind, (place: Place, slot: Slot, text: Text) => ReadonlyArray<Piece>>> = {
  notation, values, key,
  track: names, tracks: names, bus: names,
  note: (place, { setting }, text) => whole(text, [...(setting?.seen ?? []).map(note => textCandidate(String(note).toLowerCase(), { id: 'text a2 c#3 eb3', rank: RANK.best, detail: 'As in the examples.' })), ...notesFor(place, text)]),
  scale: (_place, _slot, text) => whole(text, scaleCandidates),
  root: (_place, _slot, text) => whole(text, chordRoots),
  length: (_place, _slot, text) => whole(text, lengthCandidates),
  chord: (_place, _slot, text) => whole(text, chordCandidates),
  degree: (_place, _slot, text) => whole(text, degreeCandidates),
  free: (_place, { setting }, text) => whole(text, words(setting?.choices ?? [])),
}

/**
 * What fits between two quotes.
 *
 * @param place - The song and the cursor.
 * @param slot - What the text is for.
 * @param text - The text before and after the cursor.
 */
export const piecesOf = (place: Place, slot: Slot, text: Text): ReadonlyArray<Piece> => {
  const { setting } = slot
  // An option that is a word has no other text.
  const kind = setting?.text ?? (setting?.choices === undefined ? undefined : 'values')
  return kind === undefined ? [] : READERS[kind](place, slot, text)
}
