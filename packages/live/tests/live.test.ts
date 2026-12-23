import { describe, expect, it } from 'vitest'
import { Kick909, Song } from '@score/dsl'
import type { ChainablePart, SongDefinition } from '@score/dsl'
import { resolveBar } from '@score/resolver'
import { barStarted, BARS_AHEAD, seedChanged, songEdited, startLive } from '../src/index.js'

const songOf = (part: ChainablePart, seed?: number): SongDefinition =>
  ({ ...Song(120, [part]), ...(seed === undefined ? {} : { seed, autoSeed: undefined }) } as SongDefinition)
const song = (hits: number, seed?: number): SongDefinition => songOf(Kick909(hits), seed)
const bars = (plans: ReadonlyArray<{ readonly bar: number }>): ReadonlyArray<number> => plans.map(({ bar }) => bar)
const throwsFrom = (broken: number): SongDefinition =>
  songOf(Kick909(4).apply((pattern, { bar }) => {
    if (bar >= broken) throw new Error('broken pattern')
    return pattern
  }), 1)

describe('a live song', () => {
  it('starts with the first bar and a few in reserve', () => {
    expect(bars(startLive(song(4, 1)).plans)).toEqual([0, 1, 2])
    expect(BARS_AHEAD).toBe(2)
  })

  it('sends one more bar each time a bar starts', () => {
    const { session } = startLive(song(4, 1))
    const first = barStarted(session, 1)
    expect(bars(first.plans)).toEqual([3])
    expect(bars(barStarted(first.session, 2).plans)).toEqual([4])
  })

  it('catches up after missing some bar lines', () => {
    expect(bars(barStarted(startLive(song(4, 1)).session, 5).plans)).toEqual([5, 6, 7])
  })

  it('sends the bars still to come again after an edit', () => {
    const playing = barStarted(startLive(song(4, 1)).session, 1).session
    const edit = song(3, 1)
    const { plans, session } = songEdited(playing, edit)
    expect(plans).toEqual([resolveBar(edit, 2), resolveBar(edit, 3)])
    expect(barStarted(session, 2).plans).toEqual([resolveBar(edit, 4)])
  })

  it('leaves the session as it was when an edit cannot play', () => {
    const { session } = startLive(song(4, 1))
    expect(() => songEdited(session, throwsFrom(0))).toThrow('broken pattern')
    expect(barStarted(session, 1).plans).toEqual([resolveBar(session.song, 3)])
  })

  it('fails on the bar that is broken, not before', () => {
    const { session } = startLive(throwsFrom(3))
    expect(() => barStarted(session, 1)).toThrow('broken pattern')
  })
})

describe('the seed', () => {
  const chancy = (seed?: number): SongDefinition => songOf(Kick909(16).degrade(0.5), seed)
  const autoSeeded = (seed: number): SongDefinition => ({ ...chancy(), seed })

  it('comes from the song when it chooses one, so it sounds the same every time', () => {
    expect(startLive(chancy(7)).plans).toEqual(startLive(chancy(7)).plans)
    expect(startLive(chancy(7)).session.song.seed).toBe(7)
  })

  it('can be given at the start to hear an earlier version again', () => {
    const { session, plans } = startLive(chancy(7), 8)
    expect(session.song.seed).toBe(8)
    expect(plans).toEqual(startLive(chancy(8)).plans)
  })

  it('stays the same through edits when the song does not choose one', () => {
    const { session } = songEdited(startLive(autoSeeded(1)).session, autoSeeded(2))
    expect(session.song.seed).toBe(1)
  })

  it('can be replaced while playing, from the next bar', () => {
    const playing = barStarted(startLive(chancy(7)).session, 1).session
    const { session, plans } = seedChanged(playing, 8)
    expect(plans).toEqual([resolveBar(chancy(8), 2), resolveBar(chancy(8), 3)])
    expect(songEdited(session, chancy(7)).session.song.seed, 'saving again keeps it').toBe(8)
  })

  it('follows the song when a new one is written in it', () => {
    const rolled = seedChanged(startLive(chancy(7)).session, 8).session
    expect(songEdited(rolled, chancy(9)).session.song.seed).toBe(9)
    expect(songEdited(startLive(autoSeeded(1)).session, chancy(9)).session.song.seed).toBe(9)
  })
})
