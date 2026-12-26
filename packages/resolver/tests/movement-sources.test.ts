import { Bass303, Kick909, lfo, lorenz, ou, ramp, Song, SubSynth, SuperSaw } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const tracksOf = (part: ChainablePart, bar = 0) =>
  resolveBar(Song({ bpm: 120, seed: 7, tracks: [part] as unknown as SongProps['tracks'] }), bar).tracks
const movementOf = (part: ChainablePart, id: string, bar = 0) => tracksOf(part, bar).find(track => track.id === id)?.movement
const pointsOf = (part: ChainablePart, id: string, bar = 0): ReadonlyArray<number> => {
  const source = movementOf(part, id, bar)?.[0]?.source
  return source !== undefined && 'points' in source ? source.points : []
}
const spreadOf = (values: ReadonlyArray<number>): number => Math.max(...values) - Math.min(...values)

const BASS = 'bass-303-1'
const LEAD = 'supersaw-1'
const SUB = 'supersaw-1/subsynth-1'
const bass = Bass303('a2')
const lead = SuperSaw('a3')

describe('a setting that only goes down from where it is', () => {
  it.each([['res', 'resonance'], ['modIndex', 'index'], ['detune', 'detune'], ['drive', 'drive']] as const)('%s', (name, setting) => {
    expect(movementOf(bass.modulate(name, lfo(1, 0.25)), BASS)).toMatchObject([{ setting, low: 0.75, high: 1 }])
    expect(movementOf(bass.modulate(name, ramp(4)), BASS)).toEqual([{ setting, low: 0, high: 1, source: { points: [0, 0.25] } }])
  })
})

describe('the attractor', () => {
  const axis = (name: 'x' | 'y' | 'z') => pointsOf(bass.modulate('pan', lorenz({ axis: name, speed: 0.001 })), BASS)

  it('begins in the middle of what goes both ways, and at the bottom of what does not', () => {
    expect([axis('x')[0], axis('y')[0], axis('z')[0]].map(value => Math.round((value ?? 9) * 10) / 10)).toEqual([0.5, 0.5, 0])
  })

  it('stands still when it has nowhere to go', () => {
    expect(new Set(pointsOf(bass.modulate('pan', lorenz({ r: 1 })), BASS))).toEqual(new Set([0.5]))
  })

  it('comes to rest in the middle when it is calm', () => {
    expect(pointsOf(bass.modulate('pan', lorenz({ r: 10, axis: 'z' })), BASS, 40).at(-1)).toBeCloseTo(0.5, 2)
  })

  it('leaves the middle within two bars at its usual speed', () => {
    const part = bass.modulate('pan', lorenz())
    expect(spreadOf([0, 1].flatMap(bar => pointsOf(part, BASS, bar)))).toBeGreaterThan(0.3)
  })
})

describe('wandering', () => {
  const path = (theta: number) => Array.from({ length: 200 }, (_, bar) => pointsOf(bass.modulate('pan', ou(theta)), BASS, bar).slice(1)).flat()
  const deviation = (values: ReadonlyArray<number>) => Math.sqrt(values.reduce((sum, value) => sum + (value - 0.5) ** 2, 0) / values.length)

  it('goes as far when it is slow', () => {
    expect(deviation(path(0.1))).toBeCloseTo(0.2, 1)
  })

  it('goes in small steps when it is slow, and jumps when it is quick', () => {
    const step = (theta: number) => {
      const values = path(theta)
      return deviation(values.slice(1).map((value, i) => 0.5 + value - (values[i] ?? 0))) / deviation(values)
    }
    expect(step(0.1)).toBeLessThan(0.6)
    expect(step(5)).toBeGreaterThan(1.2)
  })
})

describe('movement of a part with layers', () => {
  const at = (part: ChainablePart, id: string) => pointsOf(part, id, 5)[0]

  it('counts from the bar where the part came in, also for a layer that comes later', () => {
    const part = lead.modulate('cut', ramp(8)).layer(SubSynth().fromBar(4))
    expect([at(part, LEAD), at(part, SUB)]).toEqual([0.625, 0.625])
  })

  it('counts from its own part when another track plays before that', () => {
    const part = lead.fromBar(2).modulate('cut', ramp(8)).layer(SubSynth().fromBar(4))
    const { tracks } = resolveBar(Song({ bpm: 120, seed: 7, tracks: [Kick909(4), part, Bass303('a2').fromBar(5)] as unknown as SongProps['tracks'] }), 5)
    expect([LEAD, SUB].map(id => tracks.find(track => track.id === id)?.movement?.[0]?.source)).toMatchObject([{ points: [0.375, 0.5] }, { points: [0.375, 0.5] }])
  })

  it('counts from the layer when it is only there', () => {
    const part = lead.layer(SubSynth().fromBar(4).modulate('cut', ramp(8)))
    expect(at(part, SUB)).toBe(0.125)
  })

  it('wanders along the same path for all, also when a layer has its own seed', () => {
    const part = lead.seed(3).drift().layer(SubSynth().seed(4))
    expect(pointsOf(part, SUB, 5)).toEqual(pointsOf(part, LEAD, 5))
    const own = (seed: number) => pointsOf(lead.layer(SubSynth().seed(seed).drift()), SUB, 5)
    expect(own(4)).not.toEqual(own(5))
  })

  it('is nothing for the sum of the layers when each of them has it', () => {
    const sum = tracksOf(lead.vibrato(5).layer(SubSynth())).find(({ id }) => id === 'supersaw-1/all')
    expect(sum).toBeDefined()
    expect(sum).not.toHaveProperty('movement')
    expect(movementOf(lead.vibrato(5).tremolo(4).layer(SubSynth()), 'supersaw-1/all')?.map(({ setting }) => setting)).toEqual(['level'])
  })

  it('is nothing for a drum when only the pitch moves', () => {
    const drum = tracksOf(lead.vibrato(5).layer(Kick909(4))).find(({ id }) => id === 'supersaw-1/kick909-1')
    expect(drum).toBeDefined()
    expect(drum).not.toHaveProperty('movement')
  })
})
