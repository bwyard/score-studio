import { resolve } from 'node:path'
import type { BarPlan } from '@score/bar-plan'

/**
 * Songs name sound files from where the song is, but the engine runs somewhere else.
 *
 * @param folder - The song's folder.
 * @returns A function that gives a bar with the full path of every sound file in it.
 */
export const withFilesFrom = (folder: string) => (plan: BarPlan): BarPlan => ({
  ...plan,
  tracks: plan.tracks.map(track =>
    track.instrument === 'sample' && typeof track.params['path'] === 'string'
      ? { ...track, params: { ...track.params, path: resolve(folder, track.params['path']) } }
      : track),
})
