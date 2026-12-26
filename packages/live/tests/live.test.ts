import { describe, expect, it } from 'vitest'
import { Bass303, Clap909, Kick909, Song } from '@score/dsl'
import type { ChainablePart, SongDefinition } from '@score/dsl'
import { resolveBar } from '@score/resolver'
import { barStarted, BARS_AHEAD, beforeEdit, seedChanged, songEdited, startLive } from '../src/index.js'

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

  it('goes on when an edit has more tracks than fit', () => {
    const { session } = startLive(song(4, 1))
    const crowded = songOf(Kick909(4).every(8, kick => kick.layer(...Array.from({ length: 130 }, () => Clap909(1)))), 1)
    expect(() => songEdited(session, crowded)).toThrow(/132 tracks, and the engine plays at most 128/)
    expect(barStarted(session, 1).plans).toEqual([resolveBar(song(4, 1), 3)])
  })

  it('runs the functions of a song once for each bar', () => {
    const runs = { first: 0, second: 0 }
    const counting = (name: keyof typeof runs): SongDefinition => songOf(Kick909(4).apply(pattern => {
      runs[name] += 1
      return pattern
    }), 1)
    const { session } = startLive(counting('first'))
    expect(runs.first).toBe(3)
    const second = barStarted(session, 1).session
    expect(runs.first).toBe(4)
    expect(() => songEdited(second, throwsFrom(2))).toThrow('broken pattern')
    barStarted(songEdited(second, counting('second')).session, 2)
    expect(runs).toEqual({ first: 4, second: 3 })
  })

  it('does not run the functions of the version before an edit', () => {
    const runs = { count: 0 }
    const { session } = startLive(songOf(Kick909(4).every(2, kick => {
      runs.count += 1
      return kick.volume(0.5)
    }), 1))
    const before = runs.count
    expect(before).toBeGreaterThan(0)
    beforeEdit(session)
    songEdited(session, song(3, 1))
    expect(runs.count).toBe(before)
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

describe('a swell or fade-in added while the song plays', () => {
  const bass = (): ChainablePart => Bass303('a2')
  const at40 = barStarted(startLive(songOf(Kick909(4), 1)).session, 40).session
  const rises = (plans: ReturnType<typeof songEdited>['plans']) => plans.map(({ bar, tracks }) => {
    const [first] = tracks
    const source = first?.movement?.[0]?.source
    return [bar, first?.fade ?? (source !== undefined && 'points' in source ? source.points : undefined)]
  })

  it('starts with the edit', () => {
    expect(rises(songEdited(at40, songOf(bass().swell(4), 1)).plans)).toEqual([[41, [0, 0.25]], [42, [0.25, 0.5]]])
    expect(rises(songEdited(at40, songOf(bass().fadeIn(4), 1)).plans))
      .toEqual([[41, { from: 0, to: 0.25 }], [42, { from: 0.25, to: 0.5 }]])
  })

  it('goes on through other edits, a new length and a new seed', () => {
    const { session } = barStarted(songEdited(at40, songOf(bass().swell(4), 1)).session, 42)
    expect(rises(songEdited(session, songOf(bass().swell(4).volume(0.5), 1)).plans)).toEqual([[43, [0.5, 0.75]], [44, [0.75, 1]]])
    expect(rises(songEdited(session, songOf(bass().swell(8), 1)).plans)).toEqual([[43, [0.25, 0.375]], [44, [0.375, 0.5]]])
    expect(rises(seedChanged(session, 5).plans)).toEqual([[43, [0.5, 0.75]], [44, [0.75, 1]]])
  })

  it('starts again when it is taken out and put back', () => {
    const { session } = songEdited(at40, songOf(bass().swell(4), 1))
    const without = barStarted(songEdited(session, songOf(bass(), 1)).session, 50).session
    expect(rises(songEdited(without, songOf(bass().swell(4), 1)).plans)).toEqual([[51, [0, 0.25]], [52, [0.25, 0.5]]])
  })

  it('leaves one alone that was there from the start', () => {
    const { session } = barStarted(startLive(songOf(bass().swell(4), 1)).session, 2)
    expect(rises(songEdited(session, songOf(bass().swell(4).volume(0.5), 1)).plans)).toEqual([[3, [0.75, 1]], [4, [1, 1]]])
  })

  it('still waits for a bar to come', () => {
    expect(rises(songEdited(at40, songOf(bass().fromBar(42).swell(4), 1)).plans)).toEqual([[41, [0, 0]], [42, [0, 0.25]]])
  })

  it('counts each movement of a track apart', () => {
    const { session } = barStarted(songEdited(at40, songOf(bass().swell(4), 1)).session, 42)
    const { plans } = songEdited(session, songOf(bass().swell(4).swell(2), 1))
    expect(plans[0]?.tracks[0]?.movement?.map(({ source }) => source)).toEqual([{ points: [0.5, 0.75] }, { points: [0, 0.5] }])
  })
})
