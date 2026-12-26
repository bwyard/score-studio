import { Arp, Bass303, HiHat, Sample, Song, SubSynth, SuperSaw } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it, vi } from 'vitest'
import { resolveBar } from '../src/index.js'

const trackIn = (part: ChainablePart, bar = 0) => {
  const [track] = resolveBar(Song({ bpm: 120, seed: 7, tracks: [part] as unknown as SongProps['tracks'] }), bar).tracks
  if (track === undefined) throw new Error('no track')
  return track
}
const beats = (part: ChainablePart, bar = 0) => trackIn(part, bar).notes.map(({ beat }) => beat)
const pitches = (part: ChainablePart, bar = 0) => trackIn(part, bar).notes.map(({ frequency = 0 }) => Math.round(frequency))
const bars = Array.from({ length: 32 }, (_, bar) => bar)
const hats = HiHat('x*4')

describe('text with a value for each bar', () => {
  it('goes round, and leaves everything else as it is', () => {
    const part = Bass303('a2*4').cut(500).glide('<.1 .2 .3>')
    expect([0, 1, 2, 3].map(bar => trackIn(part, bar).params['glide'])).toEqual([0.1, 0.2, 0.3, 0.1])
    expect(trackIn(part, 1)).toMatchObject({ instrument: 'bass-303', params: { cutoff: 500 }, notes: [{ beat: 0 }, { beat: 1 }, { beat: 2 }, { beat: 3 }] })
  })
})

describe('the track around a piece of a bar', () => {
  const louder = (from: number, to: number) => trackIn(hats.volume(from).chunk(4, piece => piece.volume(to)))

  it('keeps its level when a piece is louder', () => {
    expect(louder(0.25, 1)).toMatchObject({ gain: 0.25, notes: [{ level: 4 }, {}, {}, {}] })
    // As far as a note can go above its track.
    expect(louder(0.0625, 1)).toMatchObject({ gain: 0.0625, notes: [{ level: 16 }, {}, {}, {}] })
  })

  it('keeps its place unless a piece has another', () => {
    expect(trackIn(SuperSaw('a3*4').pan(0.5).chunk(4, piece => piece.vel(0.5))).pan).toBe(0.5)
    expect(trackIn(SuperSaw('a3*4').chunk(4, piece => piece.vel(0.5)))).not.toHaveProperty('pan')
  })
})

describe('chances in a piece of a bar', () => {
  const isFast = (part: ChainablePart, bar: number) => trackIn(part, bar).notes.length === 8

  it('are other ones for each change', () => {
    const part = hats.chunk(1, piece => piece.sometimes(one => one.fast(2))).chunk(1, piece => piece.sometimes(one => one.volume(0.1)))
    const isQuiet = (bar: number) => trackIn(part, bar).notes.some(({ level = 1 }) => level < 1)
    expect(bars.some(bar => isFast(part, bar))).toBe(true)
    expect(bars.map(isQuiet)).not.toEqual(bars.map(bar => isFast(part, bar)))
  })

  it('are other ones in each bar for Math.random()', () => {
    const part = hats.chunk(1, piece => piece.fast(Math.random() < 0.5 ? 2 : 1))
    expect(new Set(bars.map(bar => isFast(part, bar)))).toEqual(new Set([true, false]))
  })
})

describe('a sample', () => {
  it('plays its own pattern, also when it fits several bars', () => {
    expect([0, 1].map(bar => beats(Sample({ path: 'a.wav', fit: 2 }).pattern('x*4'), bar))).toEqual([[0, 1, 2, 3], [0, 1, 2, 3]])
  })

  it('plays without a pattern or a number of bars', () => {
    expect([0, 1].map(bar => beats(Sample({ path: 'a.wav' }), bar).length > 0)).toEqual([true, true])
  })
})

describe('text over several bars', () => {
  it('turns by a share of all of them', () => {
    const part = SubSynth('<a3 e4>')
    expect([0, 1].map(bar => pitches(part.phase(0.5), bar))).toEqual([[330], [220]])
    expect([0, 1].map(bar => beats(part.phase(0.5), bar))).toEqual([[0], [0]])
  })

  it('tells .apply() where it is', () => {
    const only = (bar: number, wanted: number) => beats(HiHat('x*8').apply((steps, about) => about.bar === wanted ? steps : []), bar)
    expect([only(2, 2).length, only(3, 2).length]).toEqual([8, 0])
    const told = (value: 'bpm' | 'steps' | 'seed', expected: number) => beats(HiHat('x*8').apply((steps, about) => about[value] === expected ? steps : []))
    expect([told('bpm', 120), told('steps', 8), told('seed', 7)].map(({ length }) => length)).toEqual([8, 8, 8])
  })
})

describe('steps with ?', () => {
  it('each have a chance of their own', () => {
    // Eight neighbours that always agree would be one chance.
    expect(bars.slice(0, 8).every(bar => {
      const start = beats(HiHat('x?*16'), bar).filter(beat => beat < 2).length
      return start > 0 && start < 8
    })).toBe(true)
  })

  it.each(['x x? x x?', 'x?*8'])('keep an arpeggio on the note after the last one that sounded: %s', text => {
    const part = Arp(['A3', 'C4', 'E4']).pattern(text)
    const heard = bars.flatMap(bar => pitches(part, bar))
    expect(heard).toEqual(heard.map((_, i) => [220, 262, 330][i % 3]))
  })
})

describe('rests in a list', () => {
  it.each(['', '.', '~', '-', 'r', 'R'])('%j is one', rest => {
    expect(beats(Bass303().pattern(['a2', rest, 'c3', rest]))).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])
  })
})

describe('steps in text', () => {
  it('are counted in 16ths from 0', () => {
    expect(trackIn(Bass303('a2*4').accent([0, 8])).notes.map(({ accent }) => accent === true)).toEqual([true, false, true, false])
  })
})

describe('.apply()', () => {
  it('is not asked about a pattern without steps', () => {
    const asked = vi.fn((steps: number[]) => steps)
    expect(beats(HiHat({ pattern: [] }).apply(asked))).toEqual([])
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('changes inside changes', () => {
  /** A change that comes with another one inside it, this many deep. The cutoff says how many of them were made. */
  const nested = (deep: number, part: ChainablePart, made = 1): ChainablePart =>
    made > deep ? part : part.every(1, inner => nested(deep, inner.cut(1_000 + made), made + 1))

  it.each([[1, 1], [7, 7], [8, 8], [9, 8], [10, 8]])('%i deep, %i of them count', (deep, counted) => {
    expect(trackIn(nested(deep, Bass303('a2')))).toMatchObject({ params: { cutoff: 1_000 + counted } })
  })
})
