import type { Place, Score, ScoreNote, ScoreTrack } from './generated/song-room.js'

/** Steps are counted in sixteenths, as on a drum machine. */
export const STEPS_PER_BEAT = 4

/** Where in the code a note comes from. Only what is written once can be changed there without a doubt. */
export type Written =
  /** `isShared` when other notes of the bar come from it as well, as all four do from the `x` in `x*4`. */
  | { readonly is: 'once'; readonly place: Place; readonly isShared: boolean }
  /** The same pattern is written more than once, or several notes start together. */
  | { readonly is: 'often'; readonly places: ReadonlyArray<Place> }
  /** A function made it. */
  | { readonly is: 'nowhere' }

/** Everything that one track starts at one moment. */
export type Cell = {
  /** The id of the track. */
  readonly track: string
  /** From the bar line, in beats, as it is heard. */
  readonly beat: number
  /** The nearest sixteenth, counted from 0. */
  readonly step: number
  /** How many beats of it to show. It ends where the next one starts. */
  readonly span: number
  /** How loud it is in its track. 1 is as usual. */
  readonly level: number
  readonly written: Written
}

/** A track of the grid, and what it plays in the bar. */
export type Row = {
  readonly track: ScoreTrack
  readonly cells: ReadonlyArray<Cell>
  /** How many beats of a note from the bar before go on in this one, up to its first cell. */
  readonly held: number
}

/** Beats that a sound takes on the screen when it rings out by itself. */
export const HIT = 0.16

const samePlace = (a: Place) => (b: Place): boolean => a.from === b.from && a.to === b.to

const writtenOf = (notes: ReadonlyArray<ScoreNote>, all: ReadonlyArray<ScoreNote>): Written => {
  const places = notes.flatMap(note => note.places ?? []).filter((place, i, some) => some.findIndex(samePlace(place)) === i)
  const [place] = places
  if (place === undefined) return { is: 'nowhere' }
  if (places.length > 1) return { is: 'often', places }
  return { is: 'once', place, isShared: all.some(note => !notes.includes(note) && (note.places ?? []).some(samePlace(place))) }
}

const cellsOf = ({ id, notes }: ScoreTrack, beats: number): ReadonlyArray<Cell> => {
  const starts = [...new Set(notes.map(({ beat }) => beat))].filter(beat => beat < beats).sort((a, b) => a - b)
  return starts.map((beat, i) => {
    const own = notes.filter(note => note.beat === beat)
    return {
      track: id,
      beat,
      step: Math.round(beat * STEPS_PER_BEAT),
      span: Math.min(Math.max(...own.map(({ length = HIT }) => length)), (starts[i + 1] ?? beats) - beat),
      level: Math.max(...own.map(({ level = 1 }) => level)),
      written: writtenOf(own, notes),
    }
  })
}

/**
 * Make the step grid of a bar, as it is played: chance and changes are already in it.
 *
 * @param score - The bar.
 * @param held - What goes on from the bar before, from {@link heldOver}.
 * @returns A row for each track.
 */
export const rowsOf = (score: Score, held: ReadonlyMap<string, number> = new Map()): ReadonlyArray<Row> => score.tracks.map(track => {
  const cells = cellsOf(track, score.beats)
  return { track, cells, held: Math.min(held.get(track.id) ?? 0, cells[0]?.beat ?? score.beats) }
})

/**
 * Find which notes go on after the end of their bar.
 *
 * @param score - The bar.
 * @param held - What went on from the bar before that one.
 * @returns The beats that are left of the longest note of each track that has one.
 */
export const heldOver = ({ tracks, beats }: Score, held: ReadonlyMap<string, number> = new Map()): ReadonlyMap<string, number> =>
  new Map(tracks.filter(({ silent }) => !silent).flatMap(({ id, notes }) => {
    const left = notes.reduce((most, { beat, length = 0 }) => Math.max(most, beat + length), held.get(id) ?? 0) - beats
    return left > 0.01 ? [[id, left] as const] : []
  }))

/** Where somebody points in the grid. */
export type Spot = {
  readonly row: Row
  /** The nearest sixteenth, counted from 0. */
  readonly step: number
  /** Absent where nothing starts. */
  readonly cell?: Cell
}

/** A note is thin, so a bit beside it counts as well, in beats. */
const BESIDE = 0.12

/**
 * Find what is at a place in a row.
 *
 * @param row - The row.
 * @param beat - From the bar line, in beats.
 * @returns The spot, with the cell when there is one.
 */
export const spotAt = (row: Row, beat: number): Spot => {
  const cell = row.cells.filter(one => beat >= one.beat && beat <= one.beat + one.span).at(-1)
    ?? row.cells.find(one => beat >= one.beat - BESIDE && beat <= one.beat + one.span + BESIDE)
  return { row, step: cell?.step ?? Math.floor(beat * STEPS_PER_BEAT), ...(cell === undefined ? {} : { cell }) }
}

/** What a click in the grid is for. */
export type Intent = { readonly is: 'go'; readonly to: Place } | { readonly is: 'nothing' }

const firstOf = (written: Written | undefined): Place | undefined => {
  if (written === undefined || written.is === 'nowhere') return undefined
  return written.is === 'once' ? written.place : written.places[0]
}

/**
 * Decide what a click in the grid, or Enter, means: it goes to the note in the code, or else to the track.
 *
 * @param spot - Where it was.
 * @returns What to do.
 */
export const intentOf = ({ row, cell }: Spot): Intent => {
  const to = firstOf(cell?.written) ?? row.track.nameAt
  return to === undefined ? { is: 'nothing' } : { is: 'go', to }
}

/**
 * The steps of a row that something starts on.
 *
 * @param row - The row.
 * @returns Sixteenths, counted from 0.
 */
export const hitsOf = ({ cells }: Row): ReadonlyArray<number> => cells.map(({ step }) => step)

/**
 * A row with other hits, for steps that somebody clicked and that are not heard yet.
 *
 * @param row - The row.
 * @param hits - Sixteenths, counted from 0.
 * @returns The row. What it had already stays as it was.
 */
export const withHits = (row: Row, hits: ReadonlyArray<number>): Row => ({
  ...row,
  cells: [...hits].sort((a, b) => a - b).map(step => row.cells.find(cell => cell.step === step)
    ?? { track: row.track.id, beat: step / STEPS_PER_BEAT, step, span: HIT, level: 1, written: { is: 'nowhere' } }),
})
