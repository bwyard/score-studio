import type { TrackPlan } from '@score/bar-plan'
import { groupsOf, isBusPart } from './buses.js'
import { followed } from './names.js'
import type { SourceTrack } from './tracks.js'

/** What a track follows. A bus plays no notes, so following it means the tracks that go through it. */
export const duckSources = ({ id, part }: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => {
  if (part._sidechain === undefined) return []
  const named = new Set(followed(part._sidechain.source, tracks))
  const isIn = (track: SourceTrack): boolean => groupsOf(track, tracks).some(bus => named.has(bus.id))
  return tracks.filter(track => !isBusPart(track.part) && (named.has(track.id) || (track.id !== id && isIn(track)))).map(track => track.id)
}

/** How a track makes room for others, if it does. */
export const duckOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): Pick<TrackPlan, 'duck'> => {
  if (track.part._sidechain === undefined) return {}
  const { amount, attack, release, mode } = track.part._sidechain
  const sources = duckSources(track, tracks)
  return sources.length === 0 ? {} : { duck: { sources, amount, attack, release, rises: mode === 'reverse' } }
}
