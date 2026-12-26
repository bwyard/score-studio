import { resolveBar } from '@score/resolver'
import { expect, it } from 'vitest'
import { readLiveSong } from '../src/song-file.js'

it('stays quick in layers of layers', () => {
  const song = readLiveSong("a = fm('a2').modIndex('<1@32 5@32>')\nb = synth('a2').res('<1@32 5@32>').layer(a)\nc = sub('a2').res('<1@32 5@32>').layer(b)")
  const start = performance.now()
  const bars = [0, 32].map(bar => resolveBar(song, bar))
  // It took 11 seconds for one bar when each value was a change of its own.
  expect(performance.now() - start).toBeLessThan(1000)
  expect(bars).toHaveLength(2)
})
