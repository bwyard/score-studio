import { Blown, Bowed } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/index.js'

const trackOf = (song: string) => {
  const [track] = resolveBar(readLiveSong(song), 0).tracks
  if (track === undefined) throw new Error('no track')
  return track
}

describe('a bowed string and a blown pipe', () => {
  it('has a command for every setting', () => {
    const bowed = trackOf("bowed('a3').sound('cello').pressure(.7).position(.1).brightness(.6).touch(1)")
    expect([bowed.instrument, bowed.params]).toEqual(['bowed', { sound: 'cello', pressure: 0.7, position: 0.1, brightness: 0.6, touch: 1 }])
    const blown = trackOf("blown('a4').sound('clarinet').breath(.7).air(.1).brightness(.6).touch(1)")
    expect([blown.instrument, blown.params]).toEqual(['blown', { sound: 'clarinet', breath: 0.7, air: 0.1, brightness: 0.6, touch: 1 }])
  })

  it('takes the same settings as options, in a song with imports', () => {
    expect(Bowed({ sound: 'viola', pressure: 0.2 }).props).toMatchObject({ sound: 'viola', pressure: 0.2 })
    expect(Blown({ sound: 'clarinet', air: 0 }).props).toMatchObject({ sound: 'clarinet', air: 0 })
  })

  it('gives every note a place for its bow', () => {
    expect(trackOf("bowed('a3*2').position('.1 .9')").notes.map(({ params }) => params)).toEqual([undefined, { position: 0.9 }])
  })

  it.each(["bowed('a3').pressure(lfo(1))", "blown('a4').breath(lfo(1))"])('moves how hard it is played: %s', song => {
    expect(trackOf(song).movement).toMatchObject([{ setting: 'drive', low: 0, high: 1 }])
    expect(unheard(readLiveSong(song))).toEqual([])
  })

  it.each([
    ["bowed('a3').pressure(2)", 'from 0 to 1'],
    ["bowed('a3').position(lfo(1))", 'cannot move by itself'],
    ["bowed('a3').brightness(lfo(1))", 'cannot move by itself'],
    ["blown('a4').air(lfo(1))", 'cannot move by itself'],
    ["bowed('a3').sound('flute')", "'violin', 'viola', 'cello', 'bass'"],
    ["blown('a4').sound('oboe')", "'flute', 'clarinet'"],
    ["blown('a4', { pressure: 1 })", 'sound, breath, air, brightness, touch'],
    ["blown('a4').pressure(1)", 'pressure is not a function'],
  ])('says what is wrong: %s', (song, help) => {
    expect(() => trackOf(song)).toThrow(help)
  })
})
