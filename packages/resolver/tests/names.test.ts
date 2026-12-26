import { Bus, Clap909, Kick, Kick909, Pad, Snare, Song, SuperSaw } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const tracksOf = (...parts: ReadonlyArray<ChainablePart>) =>
  resolveBar(Song({ bpm: 120, seed: 7, tracks: parts as unknown as SongProps['tracks'] }), 0).tracks

/** The tracks that a pad ducks under. */
const under = (source: string | ChainablePart, ...others: ReadonlyArray<ChainablePart>) =>
  tracksOf(...others, Pad('a3').duckWith(source)).find(({ id }) => id === 'pad-1')?.duck?.sources

describe('a track by its part', () => {
  it('is that one, also when another has the same name', () => {
    const boom = Kick(4).name('boom')
    expect(under(boom, boom, Snare(2).name('boom'))).toEqual(['boom-1'])
  })

  it('is the one with its name when the part itself is not in the song', () => {
    expect(under(Kick(4).name('boom'), Snare(2), Kick(2).name('boom'), Kick(1).name('bang'))).toEqual(['boom-1'])
  })

  it('is none when that part has no name either', () => {
    expect(under(Kick(4), Snare(2), Kick(2))).toBeUndefined()
  })
})

describe('a track by a word', () => {
  it('is the instrument of that name before those that only start with it', () => {
    expect(under('kick', Kick909(4).name('low'), Kick(4).name('high'))).toEqual(['high-1'])
    expect(under('kick', Kick909(4).name('low'))).toEqual(['low-1'])
  })

  it('is a layer only when no track has the name', () => {
    const stack = SuperSaw('a3').layer(Clap909(2).name('snap'))
    expect(under('snap', stack, Snare(2).name('snap'))).toEqual(['snap-1'])
    expect(under('snap', stack)).toEqual(['supersaw-1/snap-1'])
  })

  it('is a whole kind of tracks before a layer with that very name', () => {
    expect(under('snare', SuperSaw('a3').layer(Clap909(2).name('snare')), Snare(2).name('crack'))).toEqual(['crack-1'])
  })

  it('has to be the whole name for a bus', () => {
    const [bus] = tracksOf(Kick(4).to('drum'), Bus().name('drum'), Bus().name('drums')).map(({ out }) => out)
    expect(bus).toBe('drum-1')
  })
})
