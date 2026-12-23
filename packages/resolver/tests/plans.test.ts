import type { BarPlan } from '@score/bar-plan'
import type { SongDefinition } from '@score/dsl'
import { expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'
import { exampleSongs, loadSong, recordedSongs } from './songs.js'

/** Two minutes at 128 BPM, and longer than the longest arrangement in the examples. */
const WHOLE_SONG = 64

const withoutNumber = ({ bar: _, ...rest }: BarPlan): string => JSON.stringify(rest)

/** The different bars of a song, and which of them plays in each bar. */
const distinctBars = (song: SongDefinition, bars: number) => {
  const plans = Array.from({ length: bars }, (_, bar) => resolveBar(song, bar))
  const contents = plans.map(withoutNumber)
  const distinct = [...new Set(contents)]
  return {
    plans: distinct.flatMap(content => plans[contents.indexOf(content)] ?? []),
    order: contents.map(content => distinct.indexOf(content)),
  }
}

const isExample = (name: string): boolean => exampleSongs.some(song => song.name === name)

// The Rust tests read these files, which proves both languages agree on the format.
it.each(recordedSongs)('$name matches its stored plan', async ({ name, url }) => {
  const { plans } = distinctBars(await loadSong(url), isExample(name) ? WHOLE_SONG : 4)
  await expect(`${JSON.stringify(plans, null, 1)}\n`).toMatchFileSnapshot(`../../../fixtures/plans/${name}.json`)
})

// With this the Rust tests play whole songs.
it('every example plays its bars in the stored order', async () => {
  const lines = await Promise.all(exampleSongs.map(async ({ name, url }) =>
    `  ${JSON.stringify(name)}: ${JSON.stringify(distinctBars(await loadSong(url), WHOLE_SONG).order)}`))
  await expect(`{\n${lines.join(',\n')}\n}\n`).toMatchFileSnapshot('../../../fixtures/order.json')
})
