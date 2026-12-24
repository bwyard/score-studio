import { BAR_PLAN_VERSION, checkPlan } from '@score/bar-plan'
import type { BarPlan } from '@score/bar-plan'
import type { SongDefinition } from '@score/dsl'
import { inOrder, routesOf } from './buses.js'
import { duckOf } from './duck.js'
import { mixOf, mutedTracks } from './mix.js'
import { movementOf } from './movement.js'
import { notesInBar } from './notes.js'
import { effectsOf, paramsOf } from './params.js'
import { BEATS_PER_BAR } from './steps.js'
import type { Starts } from './starts.js'
import { sourceTracks } from './tracks.js'

export { chanceFrom } from './random.js'
export type { Chance } from './random.js'
export { startsAfter } from './starts.js'
export type { Starts } from './starts.js'
export { unheard } from './unheard.js'

/**
 * Work out everything a song plays in one bar.
 *
 * All of the song's own functions run here, ahead of playback. The result is plain data and depends
 * only on the song and the bar, so bars can be resolved in any order. `Math.random` follows the seed.
 *
 * @param song - The song to play.
 * @param bar  - Bar number, counted from 0.
 * @param starts - The bar where swells, ramps and fade-ins were added, for those that were added while the song played.
 * @returns The plan for that bar.
 * @throws `ScoreError` when a track is not an instrument, names one that does not exist, or has a
 * setting the engine could not play.
 *
 * @example
 * ```ts
 * const song = Song({ bpm: 128, seed: 1, tracks: [Kick909(4)] })
 * resolveBar(song, 0).tracks[0]?.notes // → [{ beat: 0 }, { beat: 1 }, { beat: 2 }, { beat: 3 }]
 * ```
 */
export const resolveBar = (song: SongDefinition, bar: number, starts: Starts = {}): BarPlan => {
  const tracks = sourceTracks(song, bar)
  const muted = mutedTracks(song, tracks, bar)
  return checkPlan({
    version: BAR_PLAN_VERSION,
    bar,
    bpm: song.bpm,
    beatsPerBar: BEATS_PER_BAR,
    seed: song.seed,
    tracks: inOrder(tracks.map((track, index) => ({
      id: track.id,
      instrument: track.part.instrumentType,
      muted: muted[index] ?? false,
      ...mixOf(track, bar, starts),
      ...duckOf(track, tracks),
      ...movementOf(track, tracks, song, starts),
      ...routesOf(track, tracks),
      params: paramsOf(track),
      effects: effectsOf(track, tracks),
      notes: notesInBar(track),
    }))),
  })
}
