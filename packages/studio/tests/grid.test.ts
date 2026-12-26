import { describe, expect, it } from 'vitest'
import { heldOver, HIT, hitsOf, intentOf, rowsOf, spotAt, withHits } from '../src/index.js'
import type { Score, ScoreTrack } from '../src/index.js'
import { newRoom } from './rooms.js'

const track = (notes: ScoreTrack['notes'], more: Partial<ScoreTrack> = {}): ScoreTrack => ({ id: 'a', name: 'a', family: 'lead', silent: false, notes, ...more })
const scoreWith = (...tracks: ReadonlyArray<ScoreTrack>): Score => ({ bar: 0, bpm: 120, beats: 4, tracks })
const rowWith = (...given: Parameters<typeof track>) => rowsOf(scoreWith(track(...given)))[0]!

const playing = async (code: string): Promise<Score> => {
  const { bars, problem } = await newRoom().ask({ type: 'start', song: { code } })
  expect(problem).toBeUndefined()
  return bars[0]!.score
}

describe('the grid', () => {
  it('has one cell for everything that starts together, in the order it is heard', () => {
    const { cells } = rowWith([{ beat: 2, length: 1 }, { beat: 0, level: 0.5 }, { beat: 0, level: 0.8, length: 1 }])
    expect(cells.map(({ track: id, beat, step, span, level }) => [id, beat, step, span, level])).toEqual([['a', 0, 0, 1, 0.8], ['a', 2, 8, 1, 1]])
  })

  it('ends a note where the next one starts, and at the end of the bar', () => {
    expect(rowWith([{ beat: 0, length: 3 }, { beat: 1, length: 9 }, { beat: 3.9 }]).cells.map(({ span }) => Number(span.toFixed(2)))).toEqual([1, 2.9, 0.1])
  })

  it('leaves out what starts after the bar', () => {
    expect(rowWith([{ beat: 4 }]).cells).toEqual([])
  })

  it('knows how long and how loud a song plays its notes', async () => {
    const [bass, hat] = rowsOf(await playing("bpm(120)\nbass('a2 ~ ~ ~').dur(1)\nhat('x ~ x ~').vol('1 .5')"))
    expect(bass!.cells[0]!.span).toBeGreaterThan(0.2)
    expect(hat!.cells.map(({ step, level }) => [step, level])).toEqual([[0, 1], [8, 0.5]])
  })
})

describe('where a cell is written', () => {
  const writtenIn = async (code: string) => rowsOf(await playing(code))[0]!.cells.map(({ written }) => written)

  it('is one place, alone or for more notes', async () => {
    expect(await writtenIn("kick('x ~ x ~')")).toEqual([
      { is: 'once', place: { from: 6, to: 7 }, isShared: false }, { is: 'once', place: { from: 10, to: 11 }, isShared: false },
    ])
    expect((await writtenIn("kick('x*2')"))[1]).toEqual({ is: 'once', place: { from: 6, to: 7 }, isShared: true })
  })

  it('is more places when notes start together', async () => {
    expect((await writtenIn("synth('[a3,c4] ~')"))[0]).toEqual({ is: 'often', places: [{ from: 8, to: 10 }, { from: 11, to: 13 }] })
  })

  it('is nowhere when a function makes the pattern', async () => {
    expect(await writtenIn("kick('x' + ' ~')")).toEqual([{ is: 'nowhere' }])
  })
})

describe('a click', () => {
  const row = rowWith([{ beat: 0, places: [{ from: 6, to: 7 }] }, { beat: 1, length: 1, places: [{ from: 8, to: 9 }, { from: 20, to: 21 }] }], { nameAt: { from: 0, to: 4 } })
  const goesTo = (beat: number) => intentOf(spotAt(row, beat))

  it('goes to the note in the code, also a bit beside it', () => {
    expect([0, 0.2].map(goesTo)).toEqual([{ is: 'go', to: { from: 6, to: 7 } }, { is: 'go', to: { from: 6, to: 7 } }])
    expect([0.95, 1.9].map(goesTo)).toEqual([{ is: 'go', to: { from: 8, to: 9 } }, { is: 'go', to: { from: 8, to: 9 } }])
  })

  it('goes to the track where nothing starts, and knows the step', () => {
    expect(spotAt(row, 3.3)).toEqual({ row, step: 13 })
    expect(goesTo(3.3)).toEqual({ is: 'go', to: { from: 0, to: 4 } })
  })

  it('does nothing when nobody knows where the track is written', () => {
    expect(intentOf(spotAt(rowWith([{ beat: 0 }]), 0))).toEqual({ is: 'nothing' })
  })
})

describe('a note that is longer than its bar', () => {
  it('goes on in the next ones until it ends or another starts', () => {
    const long = track([{ beat: 2, length: 9 }])
    const first = heldOver(scoreWith(long))
    expect(first.get('a')).toBe(7)
    const second = heldOver(scoreWith(track([])), first)
    expect(second.get('a')).toBe(3)
    expect(heldOver(scoreWith(track([])), second).size).toBe(0)
    expect(rowsOf(scoreWith(track([])), first)[0]!.held).toBe(4)
    expect(rowsOf(scoreWith(track([{ beat: 1 }])), first)[0]!.held).toBe(1)
  })

  it('is not shown when nobody hears it', () => {
    expect(heldOver(scoreWith(track([{ beat: 2, length: 9 }], { silent: true }))).size).toBe(0)
  })
})

describe('steps that somebody clicked', () => {
  const row = rowWith([{ beat: 0, level: 0.5 }, { beat: 2, length: 1 }])

  it('are in the row, and what it had already stays as it was', () => {
    const clicked = withHits(row, [12, 8, 0])
    expect(hitsOf(clicked)).toEqual([0, 8, 12])
    expect(clicked.cells.slice(0, 2)).toEqual(row.cells)
    expect(clicked.cells[2]).toEqual({ track: 'a', beat: 3, step: 12, span: HIT, level: 1, written: { is: 'nowhere' } })
  })

  it('can take everything out, and change nothing', () => {
    expect(withHits(row, []).cells).toEqual([])
    expect(withHits(row, hitsOf(row))).toEqual(row)
  })
})
