import { HIT } from '@score/studio'
import type { Cell, Row } from '@score/studio'
import type { Pen } from '@score/ui'

/** The room between two rows, as a part of one. */
const GAP = 0.18
/** A quiet note is still this high, as a part of its row. */
const LOWEST = 0.3
/** Louder than usual reaches the top of the row. */
const LOUDEST = 1.25
/** A line on the first beat would lie half outside. */
const EDGE = 2

/** The tracks of a bar and what to draw them with. */
export type Picture = { readonly pen: Pen; readonly rows: ReadonlyArray<Row>; readonly beats: number }

type Shape = Pick<Cell, 'beat' | 'span' | 'level'>

const acrossIn = ({ pen, beats }: Picture): number => (pen.width - EDGE) / beats

const laneIn = ({ pen, rows }: Picture, row: number) => {
  const down = pen.height / rows.length
  return { left: 0, top: (row + GAP / 2) * down, width: pen.width, height: down * (1 - GAP) }
}

const paintCell = (picture: Picture, row: number, { beat, span, level }: Shape, ink: string): void => {
  const [lane, across] = [laneIn(picture, row), acrossIn(picture)]
  const height = lane.height * (LOWEST + (1 - LOWEST) * Math.min(level, LOUDEST) / LOUDEST)
  picture.pen.box({ left: EDGE + beat * across, top: lane.top + lane.height - height, width: Math.max(3, span * across - 2), height }, ink, 3)
}

const paintBeats = (picture: Picture): void => {
  const { pen, rows, beats } = picture
  rows.forEach((_, row) => { pen.box(laneIn(picture, row), 'lane', 4) })
  Array.from({ length: beats }, (_, beat) => beat * acrossIn(picture))
    .forEach((left, beat) => { pen.box({ left, top: 0, width: beat === 0 ? 2 : 1, height: pen.height }, beat === 0 ? 'input' : 'beat') })
}

/**
 * Draw what the tracks play in a bar: how long is how wide, how loud is how high.
 *
 * @param picture - The bar, and what to draw with.
 */
export const paintSteps = (picture: Picture): void => {
  paintBeats(picture)
  picture.rows.forEach(({ track: { family, silent }, cells, held }, row) => {
    const ink = silent ? 'hushed' : `sound-${family}`
    // What is left of a note from the bar before is low, because it does not start here.
    if (held > 0) paintCell(picture, row, { beat: 0, span: held, level: 0 }, ink)
    cells.forEach(cell => { paintCell(picture, row, cell, ink) })
  })
}

/**
 * Draw the steps that are heard now over the others. Of a long note only its start lights up, so no large part flashes.
 *
 * @param picture - The bar, and what to draw with.
 * @param lit - The beats that each track hits now, by its id.
 */
export const paintLit = (picture: Picture, lit: ReadonlyMap<string, ReadonlyArray<number>>): void => {
  picture.rows.forEach(({ track, cells }, row) => {
    const now = lit.get(track.id) ?? []
    cells.filter(({ beat }) => now.includes(beat)).forEach(cell => { paintCell(picture, row, { ...cell, span: Math.min(cell.span, HIT) }, 'lit') })
  })
}
