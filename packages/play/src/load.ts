import type { SongDefinition } from '@score/dsl'
import { chanceFrom } from '@score/resolver'
import type { Loaded } from './performance.js'

/**
 * Read a song while `Math.random` follows a seed, so what it picks while it is being read can be
 * heard again.
 *
 * BOUNDARY — replaces a global until the song has been read.
 *
 * @param read - Reads the song file and returns what it exports.
 * @param seed - The seed to follow.
 * @returns The song, and whether it used chance.
 * @throws When the file cannot be read or does not export a song.
 */
export const loadSong = async (read: () => Promise<unknown>, seed: number): Promise<Loaded> => {
  const original = Math.random
  const { random, used } = chanceFrom(`${String(seed)}/song`)
  Math.random = random
  try {
    const song = await read()
    if (!isSong(song)) throw new Error("the file needs 'export default Song(...)'")
    return { song, usedChance: used() > 0 }
  } finally {
    Math.random = original
  }
}

/**
 * Make a loader that reads one version at a time, because only one can use `Math.random`.
 *
 * @param read - Reads the song file. `version` counts up from 1.
 * @returns A function that reads the song with a seed.
 */
export const createLoader = (read: (version: number) => Promise<unknown>): (seed: number) => Promise<Loaded> => {
  const state: { version: number; previous: Promise<unknown> } = { version: 0, previous: Promise.resolve() }
  return seed => {
    state.version += 1
    const { version, previous } = state
    const loading = previous.then(() => loadSong(() => read(version), seed))
    state.previous = loading.catch(() => undefined)
    return loading
  }
}

const isSong = (value: unknown): value is SongDefinition =>
  typeof value === 'object' && value !== null && (value as { _type?: unknown })._type === 'SongDefinition'
