import type { TrackPlan } from '@score/bar-plan'
import type { SidechainDescriptor } from '@score/dsl'
import type { SourceTrack } from './tracks.js'

type Source = SidechainDescriptor['source']

/** A song may say 'kick' and mean its 909 kick, so the closest kind of match wins. */
const MATCHES: ReadonlyArray<(track: SourceTrack, name: string) => boolean> = [
  ({ part }, name) => part._name === name,
  ({ id }, name) => id === name,
  ({ part }, name) => part.instrumentType === name,
  ({ part }, name) => part.instrumentType.startsWith(name),
]

const tracksCalled = (name: string, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> =>
  MATCHES.map(matches => tracks.filter(track => matches(track, name))).find(found => found.length > 0) ?? []

/** Ids of the tracks another track follows. Empty when the song has no such track. */
export const followed = (source: Source, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => {
  if (typeof source === 'string') return tracksCalled(source, tracks).map(({ id }) => id)
  const same = tracks.filter(({ part }) => part.id === source.id)
  // A later line can give the name to a new part, and the track is still the one that was meant.
  const found = same.length > 0 || source._name === undefined ? same : tracks.filter(({ part }) => part._name === source._name)
  return found.map(({ id }) => id)
}

/** How a track makes room for others, if it does. */
export const duckOf = ({ part }: SourceTrack, tracks: ReadonlyArray<SourceTrack>): Pick<TrackPlan, 'duck'> => {
  if (part._sidechain === undefined) return {}
  const { source, amount, attack, release, mode } = part._sidechain
  const sources = followed(source, tracks)
  return sources.length === 0 ? {} : { duck: { sources, amount, attack, release, rises: mode === 'reverse' } }
}
