import { expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'
import { loadSong, recordedSongs } from './songs.js'

// The Rust tests read these files, which proves both languages agree on the format.
it.each(recordedSongs)('$name matches its stored plan', async ({ name, url }) => {
  const song = await loadSong(url)
  const plans = [0, 1, 2, 3].map(bar => resolveBar(song, bar))
  await expect(`${JSON.stringify(plans, null, 1)}\n`).toMatchFileSnapshot(`../../../fixtures/plans/${name}.json`)
})
