import { StringMachine } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/index.js'

const trackOf = (song: string) => {
  const [track] = resolveBar(readLiveSong(song), 0).tracks
  if (track === undefined) throw new Error('no track')
  return track
}

describe('a string machine', () => {
  it('has a command for every setting', () => {
    const track = trackOf("stringmachine('a3').cello(.7).viola(.1).violin(.6).ensemble(.5).brightness(.9)")
    expect([track.instrument, track.params]).toEqual(['stringmachine', { cello: 0.7, viola: 0.1, violin: 0.6, ensemble: 0.5, brightness: 0.9 }])
  })

  it('takes the same settings as options, in a song with imports', () => {
    expect(StringMachine({ cello: 1, ensemble: 0.2 }).props).toMatchObject({ cello: 1, ensemble: 0.2 })
  })

  it('gives every note its own mix', () => {
    expect(trackOf("stringmachine('a3*2').violin('.1 .9')").notes.map(({ params }) => params)).toEqual([undefined, { violin: 0.9 }])
  })

  it('moves how much it shimmers', () => {
    const song = "stringmachine('a3').ensemble(lfo(1))"
    expect(trackOf(song).movement).toMatchObject([{ setting: 'detune', low: 0, high: 1 }])
    expect(unheard(readLiveSong(song))).toEqual([])
  })

  it.each([
    ["stringmachine('a3').ensemble(2)", 'from 0 to 1'],
    ["stringmachine('a3').cello(lfo(1))", 'cannot move by itself'],
    ["stringmachine('a3').brightness(lfo(1))", 'cannot move by itself'],
    ["stringmachine('a3', { touch: 1 })", 'cello, viola, violin, ensemble, brightness'],
  ])('says what is wrong: %s', (song, help) => {
    expect(() => trackOf(song)).toThrow(help)
  })
})
