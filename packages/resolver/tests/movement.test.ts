import { Bass303, Kick, lfo, logistic, lorenz, ou, ramp, sine, Song, Synth, WobbleBass } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const songOf = (part: unknown, { bpm = 120, seed = 7 } = {}) => Song({ bpm, seed, tracks: [part] as unknown as SongProps['tracks'] })
const movements = (part: ChainablePart, bar = 0, options = {}) => resolveBar(songOf(part, options), bar).tracks[0]?.movement ?? []
const only = (part: ChainablePart, bar = 0, options = {}) => {
  const [movement] = movements(part, bar, options)
  if (movement === undefined) throw new Error('nothing moves')
  return movement
}
const pointsOf = (part: ChainablePart, bar = 0, options = {}): ReadonlyArray<number> => {
  const { source } = only(part, bar, options)
  return 'points' in source ? source.points : []
}
const bass = Bass303('a2')

describe('the commands', () => {
  it.each<[string, ChainablePart, object]>([
    ['wobble',  bass.wobble(4),       { setting: 'filter', low: -2, high: 2, source: { shape: 'sine', phase: 0, turns: 4 } }],
    ['tremolo', bass.tremolo(8, 0.5), { setting: 'level', low: 0.5, high: 1, source: { shape: 'sine', phase: 0.25, turns: 8 } }],
    ['autopan', bass.autopan(1, 1),   { setting: 'pan', low: -1, high: 1, source: { shape: 'sine', phase: 0, turns: 1 } }],
    ['breathe', bass.breathe(),       { setting: 'level', low: 0.6, high: 1, source: { shape: 'sine', phase: 0.25, turns: 0.5 } }],
    // A bar at 120 BPM is 2 seconds.
    ['vibrato', bass.vibrato(5),      { setting: 'pitch', low: -0.3, high: 0.3, source: { shape: 'sine', phase: 0, turns: 10 } }],
    ['flutter', bass.flutter(),       { setting: 'level', low: 0.5, high: 1, source: { shape: 'sine', phase: 0.25, turns: 24 } }],
    ['swell',   bass.swell(4),        { setting: 'level', low: 0, high: 1, source: { points: [0, 0.25] } }],
  ])('%s', (_name, part, expected) => { expect(only(part)).toEqual(expected) })

  it('drift stays within its reach, differs between tracks and seeds, and goes on where the last bar ended', () => {
    expect(only(bass.drift(0.2))).toMatchObject({ setting: 'pitch', low: -0.2, high: 0.2 })
    expect(pointsOf(bass.drift(), 0, { seed: 1 })).not.toEqual(pointsOf(bass.drift(), 0, { seed: 2 }))
    expect(pointsOf(bass.drift(), 3)[0]).toBe(pointsOf(bass.drift(), 2).at(-1))
  })

  it('can be written several times', () => {
    expect(movements(bass.wobble(1).tremolo(4)).map(({ setting }) => setting)).toEqual(['filter', 'level'])
  })

  it('work in every()', () => {
    const part = bass.every(2, own => own.wobble(8))
    expect([0, 1, 2].map(bar => movements(part, bar).length)).toEqual([1, 0, 1])
  })

  it('a wobble bass wobbles twice a beat until its filter moves in another way', () => {
    const wobble = WobbleBass('a1')
    const itself = { setting: 'filter', low: -2, high: 2, source: { shape: 'sine', turns: 8 } }
    expect(movements(wobble)).toMatchObject([itself])
    expect(movements(wobble.tremolo(4))).toMatchObject([{ setting: 'level' }, itself])
    expect(movements(wobble.wobble(2))).toMatchObject([{ setting: 'filter', source: { turns: 2 } }])
    expect(movements(wobble.tremolo(4).wobble(2)).map(({ setting }) => setting)).toEqual(['level', 'filter'])
  })

  it('leave a track without movement alone', () => {
    expect(resolveBar(songOf(bass), 0).tracks[0]).not.toHaveProperty('movement')
  })
})

describe('waves', () => {
  it('go on across bars, at any tempo', () => {
    const phases = (part: ChainablePart, bpm: number) => [0, 1, 2, 1000].map(bar => {
      const { source } = only(part, bar, { bpm })
      return 'phase' in source ? Number(source.phase.toFixed(6)) : undefined
    })
    expect(phases(bass.wobble(0.25), 90)).toEqual([0, 0.25, 0.5, 0])
    expect(phases(bass.modulate('pan', lfo(0.3)), 120)).toEqual([0, 0.6, 0.2, 0])
  })

  it('take a shape and a place to start', () => {
    expect(only(bass.modulate('cut', lfo(1, 0.5, 'square')))).toMatchObject({ low: -1, high: 1, source: { shape: 'square' } })
    expect(only(bass.modulate('pan', sine(1, 1, Math.PI)))).toMatchObject({ source: { phase: 0.5 } })
    expect(only(bass.modulate('pan', sine(1, 1, -Math.PI / 2)))).toMatchObject({ source: { phase: 0.75 } })
  })
})

describe('ramp', () => {
  it('ends where the setting was written, and stays there', () => {
    const range = (param: 'volume' | 'pan' | 'pitch' | 'filter') => only(bass.modulate(param, ramp(8)))
    expect((['volume', 'pan', 'pitch', 'filter'] as const).map(range).map(({ low, high }) => [low, high]))
      .toEqual([[0, 1], [-1, 1], [-12, 0], [-4, 0]])
    expect([0, 7, 8, 100].map(bar => pointsOf(bass.swell(8), bar))).toEqual([[0, 0.125], [0.875, 1], [1, 1], [1, 1]])
    expect(pointsOf(bass.swell(0))).toEqual([1, 1])
  })

  it('can end in the middle of a bar', () => {
    const points = pointsOf(bass.swell(0.5))
    expect([0, 16, 32, 64].map(point => points[point])).toEqual([0, 0.5, 1, 1])
  })

  it('counts from the bar where the part comes in', () => {
    expect([3, 4, 5].map(bar => pointsOf(bass.fromBar(4).swell(2), bar))).toEqual([[0, 0], [0, 0.5], [0.5, 1]])
    const swelling = bass.swell(2)
    const [part, kick] = [swelling, Kick(4)]
    const song = Song({
      bpm: 120, seed: 1, tracks: [part, kick] as unknown as SongProps['tracks'],
      arrangement: [
        { _type: 'SectionDefinition', sectionType: 'intro', bars: 2, tracks: [kick] },
        { _type: 'SectionDefinition', sectionType: 'drop', bars: 2, tracks: [part, kick] },
      ] as unknown as NonNullable<SongProps['arrangement']>,
    })
    const curve = (bar: number) => resolveBar(song, bar).tracks[0]?.movement?.[0]?.source
    expect([2, 3, 6, 7].map(curve)).toEqual([{ points: [0, 0.5] }, { points: [0.5, 1] }, { points: [0, 0.5] }, { points: [0.5, 1] }])
  })

  it('counts through sections that follow each other, also from the last to the first', () => {
    const [part, kick] = [bass.swell(8), Kick(4)]
    const section = (bars: number, ...tracks: ReadonlyArray<unknown>) => ({ _type: 'SectionDefinition', sectionType: 'drop', bars, tracks })
    const starts = (...arrangement: ReadonlyArray<unknown>) => (bar: number) => {
      const song = Song({ bpm: 120, seed: 1, tracks: [part, kick] as unknown as SongProps['tracks'], arrangement: arrangement as NonNullable<SongProps['arrangement']> })
      const source = resolveBar(song, bar).tracks[0]?.movement?.[0]?.source
      return bar - (source !== undefined && 'points' in source ? (source.points[0] ?? 0) * 8 : 0)
    }
    expect([0, 1, 4, 5, 6, 7].map(starts(section(2, part), section(2, kick), section(1, part), section(1, part)))).toEqual([0, 0, 4, 4, 4, 4])
    expect([0, 3, 7].map(starts(section(2, part), section(2, part)))).toEqual([0, 0, 0])
  })

  it('starts again when it loops', () => {
    expect(only(bass.modulate('volume', ramp(4, true)), 5)).toMatchObject({ source: { shape: 'sawtooth', phase: 0.25, turns: 0.25 } })
  })
})

describe('chaos and chance', () => {
  const sources = {
    lorenz: lorenz(), 'lorenz y': lorenz({ axis: 'y', speed: 0.05 }), 'lorenz z': lorenz({ axis: 'z', r: 60 }), ou: ou(), logistic: logistic(), 'logistic at its wildest': logistic(3.99),
  }

  it.each(Object.entries(sources))('%s fills much of its range, joins up, and is the same in any order', (_name, source) => {
    const part = Synth('saw', 'a3').modulate('filter', source)
    const bars = Array.from({ length: 24 }, (_, bar) => pointsOf(part, bar))
    bars.slice(1).forEach((points, i) => { expect(points[0]).toBe(bars[i]?.at(-1)) })
    const all = bars.flat()
    expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(0.6)
    expect(all.filter(value => value === 0 || value === 1).length).toBeLessThan(all.length / 20)
    expect(pointsOf(part, 20)).toEqual(bars[20])
  })

  it('stays in the middle when the attractor has nowhere to go', () => {
    expect(new Set(pointsOf(bass.modulate('pan', lorenz({ r: 1 })), 3))).toEqual(new Set([0.5]))
  })

  it('wanders around the middle', () => {
    const all = Array.from({ length: 200 }, (_, bar) => pointsOf(bass.modulate('pan', ou(1)), bar)).flat()
    const mean = all.reduce((a, b) => a + b, 0) / all.length
    const spread = Math.sqrt(all.reduce((sum, value) => sum + (value - mean) ** 2, 0) / all.length)
    expect(mean).toBeCloseTo(0.5, 1)
    expect(spread).toBeCloseTo(0.2, 1)
  })

  it('is the same from the start, from the bar before, and after going back', () => {
    const chaos = (r: number, bar: number) => pointsOf(bass.modulate('pan', lorenz({ speed: 0.07, r })), bar)
    const [far, near] = [chaos(40, 30), chaos(40, 12)]
    Array.from({ length: 31 }, (_, bar) => chaos(41, bar))
    expect(chaos(40, 30)).toEqual(far)
    expect(chaos(40, 12)).toEqual(near)
    expect(near).not.toEqual(far)
  })

  it('stays quick far into a set, with many tracks at full speed', () => {
    const tracks = Array.from({ length: 8 }, (_, i) => Bass303('a2').modulate('pan', lorenz({ speed: 0.1, r: 28 + i })))
    const song = Song({ bpm: 120, seed: 1, tracks: tracks as unknown as SongProps['tracks'] })
    resolveBar(song, 3_000)
    const started = performance.now()
    resolveBar(song, 3_001)
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('wanders the same way when another movement is added before it', () => {
    const [alone, second] = [bass.drift(), bass.wobble(1).drift()].map(part => movements(part, 9).at(-1))
    expect(second).toEqual(alone)
    const [one, other] = movements(bass.drift().drift(), 9)
    expect(one).not.toEqual(other)
  })
})

describe('a synth without a filter', () => {
  const params = (part: ChainablePart) => resolveBar(songOf(part), 0).tracks[0]?.params['filter']

  it('gets one when it has to move', () => {
    expect(params(Synth('saw', 'a3').wobble(2))).toEqual({ frequency: 1000 })
    expect(params(Synth('saw', 'a3').tremolo(2))).toBeUndefined()
    const now = Synth('saw', 'a3').every(2, part => part.wobble(2))
    expect([0, 1].map(bar => resolveBar(songOf(now), bar).tracks[0]?.params['filter'])).toEqual([{ frequency: 1000 }, { frequency: 1000 }])
    expect(params(Synth('saw', 'a3').filter(300).wobble(2))).toEqual({ frequency: 300 })
  })
})
