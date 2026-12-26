import { Rain } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/index.js'

const trackOf = (song: string) => {
  const [track] = resolveBar(readLiveSong(song), 0).tracks
  if (track === undefined) throw new Error('no track')
  return track
}

describe('rain', () => {
  it('has a command for every setting', () => {
    const rain = trackOf("rain('a5').density(.8).spread(.1).ring(.6).brightness(1)")
    expect([rain.instrument, rain.params]).toEqual(['rain', { density: 0.8, spread: 0.1, ring: 0.6, brightness: 1 }])
  })

  it('takes the same settings as options, in a song with imports', () => {
    expect(Rain({ density: 0.2, ring: 0 }).props).toMatchObject({ density: 0.2, ring: 0 })
  })

  it('has settings for every note', () => {
    expect(trackOf("rain('a5*2').density('.1 .9')").notes.map(({ params }) => params)).toEqual([undefined, { density: 0.9 }])
  })

  it.each([['density', 'drive'], ['spread', 'detune']])('moves its %s', (setting, moved) => {
    const song = `rain('a5').${setting}(lfo(1))`
    expect(trackOf(song).movement).toMatchObject([{ setting: moved, low: 0, high: 1 }])
    expect(unheard(readLiveSong(song))).toEqual([])
  })

  it.each([
    ["rain('a5').density(2)", 'from 0 to 1'],
    ["rain('a5').ring(lfo(1))", 'cannot move by itself'],
    ["rain('a5').brightness(lfo(1))", 'cannot move by itself'],
    ["rain('a5', { breath: 1 })", 'density, spread, ring, brightness'],
  ])('says what is wrong: %s', (song, help) => {
    expect(() => trackOf(song)).toThrow(help)
  })
})
