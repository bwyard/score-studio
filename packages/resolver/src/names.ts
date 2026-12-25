import type { PartDescriptor } from '@score/dsl'
import type { SourceTrack } from './tracks.js'

/** A song may say 'kick' and mean its 909 kick, so the closest kind of match wins. */
const MATCHES: ReadonlyArray<(track: SourceTrack, name: string) => boolean> = [
  ({ part }, name) => part._name === name,
  ({ moment }, name) => moment.track === name,
  ({ called }, name) => called === name,
  ({ called }, name) => called.startsWith(name),
]

type Matches = typeof MATCHES

/** Only the name itself, for buses: another one that is a bus as well is not what was meant. */
export const EXACTLY: Matches = MATCHES.slice(0, 2)

const tracksCalled = (name: string, tracks: ReadonlyArray<SourceTrack>, ways: Matches): ReadonlyArray<SourceTrack> =>
  // A layer has a name of its own only when no track has it.
  [tracks.filter(({ into }) => into === undefined), tracks.filter(({ into }) => into !== undefined)]
    .flatMap(some => ways.map(matches => some.filter(track => matches(track, name))))
    .find(found => found.length > 0) ?? []

/** Ids of the tracks that a part or a name stands for. Empty when the song has no such track. */
export const followed = (source: string | PartDescriptor, tracks: ReadonlyArray<SourceTrack>, ways = MATCHES): ReadonlyArray<string> => {
  if (typeof source === 'string') return tracksCalled(source, tracks, ways).map(({ id }) => id)
  const same = tracks.filter(({ part }) => part.id === source.id)
  // A later line can give the name to a new part, and the track is still the one that was meant.
  const found = same.length > 0 || source._name === undefined ? same : tracks.filter(({ part }) => part._name === source._name)
  return found.map(({ id }) => id)
}
