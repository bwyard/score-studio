import { BAR_PLAN_VERSION, checkPlan, MOST_TRACKS } from '@score/bar-plan'
import type { BarPlan, TrackPlan } from '@score/bar-plan'
import { ScoreError } from '@score/core'
import type { SongDefinition } from '@score/dsl'
import { inOrder, routesOf } from './buses.js'
import { duckOf } from './duck.js'
import { levelAround, mixOf, mutedTracks } from './mix.js'
import { movementOf } from './movement.js'
import { notesInBar } from './notes.js'
import { effectsOf, paramsOf } from './params.js'
import { BEATS_PER_BAR } from './steps.js'
import { risesOf } from './starts.js'
import type { Starts } from './starts.js'
import { settle } from './time.js'
import { sourceTracks } from './tracks.js'
import type { SourceTrack } from './tracks.js'

export { originOf } from './notes.js'
export { chanceFrom } from './random.js'
export type { Chance } from './random.js'
export { risesIn, startsAfter, startsFrom } from './starts.js'
export type { Origin } from './steps.js'
export type { Starts } from './starts.js'
export { unheard } from './unheard.js'

const checkCount = (tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> => {
  if (tracks.length <= MOST_TRACKS) return tracks
  throw ScoreError(`This song has ${String(tracks.length)} tracks, and the engine plays at most ${String(MOST_TRACKS)}`, {
    received: tracks.length,
    fix: 'Use fewer tracks or layers. A part with layers takes one track for each sound, and one for all of them.',
    docs: 'https://score.dev/docs/dsl/song',
  })
}

/** Where a track goes. What a layer sends is as loud as the whole lets it be. */
const routed = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>, starts: Starts): Pick<TrackPlan, 'out' | 'sends'> => {
  const { sends, ...routes } = routesOf(track, tracks)
  if (sends === undefined) return routes
  const level = levelAround(track, tracks, starts)
  return { ...routes, sends: sends.map(({ to, amount }) => ({ to, amount: settle(amount * level) })) }
}

const planOf = (song: SongDefinition, bar: number, starts: Starts, tracks: ReadonlyArray<SourceTrack>): BarPlan => {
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
      ...mixOf(track, tracks, starts),
      ...duckOf(track, tracks),
      ...movementOf(track, tracks, song, starts),
      ...routed(track, tracks, starts),
      params: paramsOf(track),
      effects: effectsOf(track, tracks),
      notes: notesInBar(track),
    }))),
  })
}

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
export const resolveBar = (song: SongDefinition, bar: number, starts: Starts = {}): BarPlan =>
  planOf(song, bar, starts, checkCount(sourceTracks(song, bar)))

/**
 * Work out bar 0 of a song and name its rises, with one run of its functions.
 *
 * @param song - The song to play.
 * @returns The plan for bar 0, and the names for {@link startsFrom}.
 * @throws `ScoreError` as {@link resolveBar} does.
 */
export const resolveFirstBar = (song: SongDefinition): { readonly plan: BarPlan; readonly rises: ReadonlyArray<string> } => {
  const tracks = checkCount(sourceTracks(song, 0))
  return { plan: planOf(song, 0, {}, tracks), rises: risesOf(tracks) }
}
