import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { beatAt, GLOW, lightsAt } from '../src/index.js'
import type { LitPlace, Place, Score, ScoreTrack, SoundingBar } from '../src/index.js'

const sound = (from: number): LitPlace => ({ ...at(from), family: 'other' })
const at = (from: number): Place => ({ from, to: from + 1 })
const track = (id: string, notes: ScoreTrack['notes'], more: Partial<ScoreTrack> = {}): ScoreTrack => ({ id, name: id, family: 'other', silent: false, notes, ...more })
const scoreWith = (...tracks: ReadonlyArray<ScoreTrack>): Score => ({ bar: 0, bpm: 120, beats: 4, tracks })
const sounding = (score: Score, since = 0, version = 1): SoundingBar => ({ score, since, version })

/** At 120 BPM a beat is 500 ms. */
const FOUR = scoreWith(track('kick', [0, 1, 2, 3].map(beat => ({ beat, places: [at(beat)] }))))

describe('where the music is', () => {
  it('counts beats from the bar line and waits at the end', () => {
    const bar = sounding(FOUR, 1_000)
    expect([900, 1_000, 1_250, 2_999, 9_000].map(now => beatAt(bar, now))).toEqual([0, 0, 0.5, 3.998, 4])
  })
})

describe('what is lit', () => {
  it('lights a step from when it is heard, for a moment', () => {
    const lit = (now: number) => lightsAt({ bar: sounding(FOUR) }, now, false)
    expect(lit(-1)).toEqual({ places: [], steps: [] })
    expect(lit(0)).toEqual({ places: [sound(0)], steps: [{ track: 'kick', beats: [0] }] })
    expect(lit(GLOW - 1).places).toEqual([sound(0)])
    expect(lit(GLOW).places).toEqual([])
    expect(lit(500).places).toEqual([sound(1)])
  })

  it('keeps the last step of a bar lit over the bar line, but not that of another version', () => {
    const before = sounding(scoreWith(track('hat', [{ beat: 3.9, places: [at(9)] }])))
    const bar = sounding(scoreWith(track('kick', [{ beat: 0, places: [at(0)] }])), 2_000)
    expect(lightsAt({ bar, before }, 2_010, false)).toEqual({ places: [sound(0), sound(9)], steps: [{ track: 'kick', beats: [0] }] })
    expect(lightsAt({ bar, before: { ...before, version: 2 } }, 2_010, false).places).toEqual([sound(0)])
  })

  it('keeps a step lit over the bar line only where the new bar has it as well', () => {
    const hat = track('hat', [{ beat: 0 }, { beat: 3.9 }])
    const [before, bar] = [sounding(scoreWith(hat)), sounding(scoreWith(hat), 2_000)]
    expect(lightsAt({ bar, before }, 2_010, false).steps).toEqual([{ track: 'hat', beats: [0, 3.9] }])
  })

  it('lights nothing for a track that is muted', () => {
    const muted = scoreWith(track('kick', [{ beat: 0, places: [at(0)] }], { silent: true, nameAt: at(5) }))
    expect(lightsAt({ bar: sounding(muted) }, 0, false)).toEqual({ places: [], steps: [] })
    expect(lightsAt({ bar: sounding(muted) }, 0, true)).toEqual({ places: [], steps: [] })
  })

  it('lights the name of a track whose notes are not written anywhere', () => {
    expect(lightsAt({ bar: sounding(scoreWith(track('kick', [{ beat: 0 }], { nameAt: at(5) }))) }, 0, false).places).toEqual([sound(5)])
    expect(lightsAt({ bar: sounding(scoreWith(track('kick', [{ beat: 0 }]))) }, 0, false)).toEqual({ places: [], steps: [{ track: 'kick', beats: [0] }] })
  })

  it('has each place once, also in a chord', () => {
    const chord = scoreWith(track('pad', [{ beat: 0, places: [at(1)] }, { beat: 0, places: [at(1)] }, { beat: 0, places: [at(2)] }]))
    expect(lightsAt({ bar: sounding(chord) }, 0, false).places).toEqual([sound(1), sound(2)])
    expect(lightsAt({ bar: sounding(chord) }, 0, true).places).toEqual([sound(1), sound(2)])
  })

  it('lights two places that start together, or end together', () => {
    const [short, long, late] = [{ from: 1, to: 2 }, { from: 1, to: 4 }, { from: 3, to: 4 }]
    const nested = scoreWith(track('pad', [{ beat: 0, places: [short, long, late] }]))
    expect(lightsAt({ bar: sounding(nested) }, 0, false).places).toEqual([short, long, late].map(place => ({ ...place, family: 'other' })))
  })

  it('changes once in a bar for somebody who wants less movement', () => {
    const places = [0, 100, 700, 1_999].map(now => lightsAt({ bar: sounding(FOUR) }, now, true))
    expect(new Set(places.map(one => JSON.stringify(one))).size).toBe(1)
    expect(places[0]?.places).toEqual([0, 1, 2, 3].map(sound))
    expect(places[0]?.steps).toEqual([])
  })

  it('lights nothing when nothing is heard', () => {
    expect(lightsAt({}, 0, false)).toEqual({ places: [], steps: [] })
  })

  it('never turns a place on more than three times in a second, however fast the notes are', async () => {
    const beats = fc.array(fc.double({ min: 0, max: 3.99, noNaN: true }), { maxLength: 64 })
    await fc.assert(fc.property(beats, beats, fc.integer({ min: 60, max: 1_000 }), (first, second, bpm) => {
      const scoreOf = (notes: ReadonlyArray<number>): Score => ({ ...scoreWith(track('hat', notes.map(beat => ({ beat, places: [at(0)] })))), bpm })
      const length = 4 * 60_000 / bpm
      const isLit = (now: number): boolean => {
        const bars = now < length ? { bar: sounding(scoreOf(first)) } : { bar: sounding(scoreOf(second), length), before: sounding(scoreOf(first)) }
        return lightsAt(bars, now, false).places.length > 0
      }
      const states = Array.from({ length: Math.floor(2 * length / 5) }, (_, i) => isLit(i * 5))
      const turnedOn = states.flatMap((lit, i) => lit && states[i - 1] !== true ? [i * 5] : [])
      turnedOn.forEach((time, i) => { expect(turnedOn.filter((other, j) => j >= i && other < time + 1_000).length).toBeLessThanOrEqual(3) })
    }), { numRuns: 60 })
  })
})
