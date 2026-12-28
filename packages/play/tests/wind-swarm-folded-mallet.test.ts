import { Bass303, Folded, Mallet, Swarm, Wind } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/index.js'

const trackOf = (song: string) => {
  const [track] = resolveBar(readLiveSong(song), 0).tracks
  if (track === undefined) throw new Error('no track')
  return track
}

describe('wind, a swarm, a folded wave and mallets', () => {
  it.each([
    ["wind('a4').gusts(.7).pace(.1).whistle(.9).brightness(.2)", 'wind', { gusts: 0.7, speed: 0.1, whistle: 0.9, brightness: 0.2 }],
    ["swarm('a3').spread(.7).pace(.1).brightness(.2)", 'swarm', { spread: 0.7, speed: 0.1, brightness: 0.2 }],
    ["folded('a2').fold(.7).lean(.1).sweep(.9)", 'folded', { fold: 0.7, lean: 0.1, sweep: 0.9 }],
    [
      "mallet('a4').sound('vibraphone').hardness(.7).position(.1).ring(.9).motor(.6).pace(.3).touch(1)", 'mallet',
      { kind: 'vibraphone', hardness: 0.7, position: 0.1, ring: 0.9, tremolo: 0.6, speed: 0.3, touch: 1 },
    ],
  ])('have a command for every setting: %s', (song, instrument, params) => {
    expect([trackOf(song).instrument, trackOf(song).params]).toEqual([instrument, params])
  })

  it('take the same settings as options, in a song with imports', () => {
    expect(Wind({ gusts: 0, speed: 0.2 }).props).toMatchObject({ gusts: 0, speed: 0.2 })
    expect(Swarm({ spread: 1 }).props).toMatchObject({ spread: 1 })
    expect(Folded({ fold: 1 }).props).toMatchObject({ fold: 1 })
    expect(Mallet({ kind: 'glockenspiel', tremolo: 0 }).props).toMatchObject({ kind: 'glockenspiel', tremolo: 0 })
  })

  it('take the names of their commands as options too', () => {
    expect(trackOf("mallet('a4', { sound: 'vibraphone', motor: .5, pace: .2 })").params).toEqual({ kind: 'vibraphone', tremolo: 0.5, speed: 0.2 })
  })

  it('leave the speed of the pattern and the tremolo of any track as they are', () => {
    const track = trackOf("mallet('a4*2').speed(2).tremolo(4)")
    expect([track.params, track.notes.length]).toEqual([{}, 4])
    expect(track.movement).toMatchObject([{ setting: 'level' }])
  })

  it.each([
    ["wind('a4').gusts(lfo(1))", 'drive'], ["swarm('a3').spread(lfo(1))", 'detune'], ["folded('a2').fold(lfo(1))", 'index'],
  ])('can move by themselves: %s', (song, setting) => {
    expect(trackOf(song).movement).toMatchObject([{ setting, low: 0, high: 1 }])
    expect(unheard(readLiveSong(song))).toEqual([])
  })

  it('let a mallet ring until the song says how it stops', () => {
    expect(trackOf("mallet('a4')").notes[0]).not.toHaveProperty('seconds')
    expect(trackOf("mallet('a4').release(.1)").notes[0]).toHaveProperty('seconds')
  })

  it.each([
    ["wind('a4').gusts(2)", 'from 0 to 1'],
    ["wind('a4').whistle(lfo(1))", 'cannot move by itself'],
    ["folded('a2').lean(lfo(1))", 'cannot move by itself'],
    ["mallet('a4').sound('xylophone')", "'marimba', 'vibraphone', 'glockenspiel'"],
    ["swarm('a3', { touch: 1 })", 'spread, speed, brightness'],
  ])('say what is wrong: %s', (song, help) => {
    expect(() => trackOf(song)).toThrow(help)
  })
})

describe('the filter of an acid bass', () => {
  it('can be that of a TB-303', () => {
    expect(trackOf("bass('a2').filterType('diode')").params).toMatchObject({ filterType: 'diode' })
    expect(Bass303({ filterType: 'diode' }).props).toMatchObject({ filterType: 'diode' })
    expect(() => trackOf("bass('a2').filterType('highpass')")).toThrow("'lowpass', 'diode'")
  })
})

describe('a rotary speaker', () => {
  it.each([
    ["organ('a3').rotary()", { speed: 1, depth: 0.5 }],
    ["organ('a3').rotary(0, .8)", { speed: 0, depth: 0.8 }],
  ])('turns: %s', (song, params) => {
    expect(trackOf(song).effects).toEqual([{ effect: 'rotary', params }])
  })

  it.each(["organ('a3').rotary(2)", "organ('a3').rotary(1, -1)"])('says what is wrong: %s', song => {
    expect(() => trackOf(song)).toThrow('Use a number 0–1 e.g. .rotary(0.5)')
  })
})
