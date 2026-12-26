import { Bass303, lorenz, Song } from '@score/dsl'
import type { SongProps } from '@score/dsl'
import { expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

it('stays quick far into a set, with many tracks at full speed', () => {
  const tracks = Array.from({ length: 8 }, (_, i) => Bass303('a2').modulate('pan', lorenz({ speed: 0.1, r: 28 + i })))
  const song = Song({ bpm: 120, seed: 1, tracks: tracks as unknown as SongProps['tracks'] })
  resolveBar(song, 3_000)
  const started = performance.now()
  resolveBar(song, 3_001)
  expect(performance.now() - started).toBeLessThan(200)
})
