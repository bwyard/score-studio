import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/song-file.js'

const trackOf = (code: string, bar = 0) => {
  const [track] = resolveBar(readLiveSong(code), bar).tracks
  if (track === undefined) throw new Error('no track')
  return track
}

describe('a setting of an instrument that moves', () => {
  it.each([
    ["fm('a2').modIndex(lfo(1))", 'index'],
    ["sub('a2').detune(lfo(1))", 'detune'],
    ["hardstyle('x').drive(lfo(1))", 'drive'],
    ["bass('a2').res(lfo(1))", 'resonance'],
    ["kick('x').cut(900).res(lfo(1))", 'resonance'],
    ["fm('a2', { modIndex: lfo(1) })", 'index'],
    ["bass('a2').set({ resonance: lfo(1) })", 'resonance'],
    ["fm('a2').modulate('modIndex', lfo(1))", 'index'],
    ["bass('a2').modulate('res', lfo(1))", 'resonance'],
  ])('is part of the movement: %s', (code, setting) => {
    expect(trackOf(code).movement).toMatchObject([{ setting, low: 0, high: 1 }])
    expect(unheard(readLiveSong(code))).toEqual([])
  })

  it('goes down by its depth, and up to where it was set in a ramp', () => {
    expect(trackOf("fm('a2').modIndex(lfo(1, .25))").movement).toMatchObject([{ low: 0.75, high: 1 }])
    expect(trackOf("fm('a2').modIndex(ramp(4))", 2).movement).toMatchObject([{ low: 0, high: 1, source: { points: [0.5, 0.75] } }])
  })

  it('goes along with a value and with text', () => {
    const { params, notes, movement } = trackOf("fm('a2*2').modIndex('2 8').modIndex(lfo(1))")
    expect([params['modIndex'], notes[1]?.params?.['modIndex'], movement?.length]).toEqual([2, 8, 1])
  })

  it('has something to move where the song says no value', () => {
    expect(trackOf("synth('a2').res(lfo(1))").params['filter']).toEqual({ frequency: 1000, Q: 15 })
    expect(trackOf("pad('am').res(lfo(1))").params['filter']).toEqual({ Q: 15 })
    expect(trackOf("synth('a2').cut(500).res(lfo(1))").params['filter']).toEqual({ frequency: 500, Q: 15 })
    expect(trackOf("synth('a2').cut(500).res(4).res(lfo(1))").params['filter']).toEqual({ frequency: 500, Q: 4 })
    expect(trackOf("kick('x').res(lfo(1))").effects[0]?.params).toMatchObject({ frequency: 1000, Q: 15 })
    expect(trackOf("kick808('x').drive(lfo(1))").params['drive']).toBe(5)
    expect(trackOf("kick808('x').drive(2).drive(lfo(1))").params['drive']).toBe(2)
    expect(trackOf("hardstyle('x').drive(lfo(1))").params['drive']).toBeUndefined()
  })

  it('sounds the same in the bars where only a change moves it', () => {
    const filters = [0, 1].map(bar => trackOf("synth('a2').cut(500).every(2, res(lfo(1)))", bar).params['filter'])
    expect(filters[0]).toEqual(filters[1])
  })

  it('takes a layer along for the resonance', () => {
    const { tracks } = resolveBar(readLiveSong("synth('a2').res(lfo(1)).layer(sub(), fm())"), 0)
    expect(tracks.filter(({ instrument }) => instrument !== 'bus').map(({ movement }) => movement?.[0]?.setting)).toEqual(Array(3).fill('resonance'))
  })
})
