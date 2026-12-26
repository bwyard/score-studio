import type { ScoreErrorInstance } from '@score/core'
import { Arp, HiHat, Kick, Kick909, Pluck, ramp, Song, SubSynth, SuperSaw } from '@score/dsl'
import type { ChainablePart, SongDefinition, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar, startsAfter } from '../src/index.js'

const songOf = (...tracks: ReadonlyArray<unknown>): SongDefinition => Song({ bpm: 120, seed: 7, tracks: tracks as SongProps['tracks'] })
/** As a song from plain JavaScript can be, without the checks of `Song()`. */
const looseSong = (...tracks: ReadonlyArray<unknown>): SongDefinition => ({ ...songOf(Kick(4)), tracks: tracks as unknown as SongDefinition['tracks'] })
const beats = (part: ChainablePart, id: string, bar = 0) =>
  resolveBar(songOf(part), bar).tracks.find(track => track.id === id)?.notes.map(({ beat }) => beat)

const errorOf = (song: SongDefinition): ScoreErrorInstance => {
  try {
    resolveBar(song, 0)
  } catch (error) {
    return error as ScoreErrorInstance
  }
  throw new Error('no error')
}

describe('a track that cannot play', () => {
  it.each([[undefined], [null], [4], ['kick'], [{ _type: 'Kick' }]])('says how to write tracks when Track() has %j in it', part => {
    const { message, context } = errorOf(looseSong({ _type: 'TrackComponent', component: part }))
    expect(message).toBe('A track is not an instrument')
    expect(context.received).toBe(part)
    expect(context.fix).toContain('Song(128, [')
    expect(context.docs).toMatch(/^https:.*song$/)
  })

  it('lists the instruments there are when it does not know one', () => {
    const { message, context } = errorOf(looseSong({ ...Kick(4), instrumentType: 'kazoo' }))
    expect(message).toBe("There is no 'kazoo' instrument yet")
    expect(context.received).toBe('kazoo')
    expect(context.fix).toMatch(/^Use one of: .*\bkick, .*\bsupersaw\b.*\.$/)
    expect(context.docs).toMatch(/^https:/)
  })
})

describe('a layer that is pushed further than its part', () => {
  it('makes everything else wait for it', () => {
    const part = SuperSaw('a3').pattern([1]).push(20).layer(SubSynth().push(30))
    expect(beats(part, 'supersaw-1/subsynth-1')?.[0]).toBeCloseTo(0)
    expect(beats(part, 'supersaw-1')?.[0]).toBeCloseTo(0.06)
  })
})

describe('chances of a layer', () => {
  it('are its own for its own changes, also when it goes along with the rhythm', () => {
    const twice = (part: ChainablePart) => part.fast(2)
    const pairs = (layer: ChainablePart) => new Set(Array.from({ length: 40 }, (_, bar) =>
      ['hihat-1', 'hihat-1/kick909-1'].map(id => beats(HiHat('x*2').sometimes(twice).layer(layer), id, bar)?.length).join(' ')))
    expect(pairs(Kick909('x*2').sometimes(twice))).toEqual(new Set(['2 2', '2 4', '4 2', '4 4']))
    expect(pairs(Kick909().sometimes(twice))).toEqual(new Set(['2 2', '2 4', '4 4', '4 8']))
  })
})

describe('a layer in a layer', () => {
  it('goes along with an arpeggio', () => {
    const part = Arp(['a3', 'c4', 'e4']).pattern('x*4').layer(Pluck().layer(SubSynth()))
    const pitches = (id: string) => resolveBar(songOf(part), 1).tracks.find(track => track.id === id)?.notes.map(({ frequency }) => Math.round(frequency ?? 0))
    expect(pitches('arp-1')).toEqual([262, 330, 220, 262])
    expect(pitches('arp-1/pluck-1')).toEqual(pitches('arp-1'))
    expect(pitches('arp-1/pluck-1/subsynth-1')).toEqual(pitches('arp-1'))
  })

  const starts = (part: ChainablePart) => Object.keys(startsAfter({ song: songOf(HiHat(4)), starts: {} }, songOf(part), 4))
  const moving = SuperSaw('a3').modulate('cut', ramp(8))

  it('shares one start with everything that the movement is for', () => {
    expect(starts(moving.layer(SubSynth().layer(Pluck())))).toEqual(starts(moving))
  })

  it('has a start of its own for a rise of its own', () => {
    const own = SubSynth('a2*4').modulate('cut', ramp(4)).layer(Pluck())
    expect(starts(moving.layer(own))).toEqual(['supersaw-1/filter/0', 'supersaw-1/subsynth-1/filter/0'])
  })
})
