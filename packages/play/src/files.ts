import { resolve } from 'node:path'
import type { BarPlan } from '@score/bar-plan'

/**
 * Songs name sound files from where the song is, but the engine runs somewhere else.
 *
 * @param folder - The song's folder.
 * @returns A function that gives a bar with the full path of every sound file in it.
 */
export const withFilesFrom = (folder: string) => (plan: BarPlan): BarPlan => {
  const found = <T extends { readonly params?: Readonly<Record<string, unknown>> }>(one: T): T =>
    typeof one.params?.['path'] === 'string' ? { ...one, params: { ...one.params, path: resolve(folder, one.params['path']) } } : one
  return {
    ...plan,
    tracks: plan.tracks.map(track => track.instrument === 'sample' ? { ...found(track), notes: track.notes.map(found) } : track),
  }
}
