import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { missingRoutes } from './buses.js'
import { duckSources } from './duck.js'
import { followed } from './names.js'
import { sourceTracks } from './tracks.js'
import type { SourceTrack } from './tracks.js'

const unheardIn = (part: PartDescriptor): ReadonlyArray<string> => [
  ...(part._layers === undefined ? [] : ['.layer()']),
  // A bus plays no notes that could have values of their own.
  ...(part.instrumentType === 'bus' && Object.keys(part._values ?? {}).length > 0 ? ['text for a setting of a bus'] : []),
]

const missingSource = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => {
  const source = track.part._sidechain?.source
  if (source === undefined || duckSources(track, tracks).length > 0) return []
  const name = typeof source === 'string' ? source : source._name ?? source.instrumentType
  return [followed(source, tracks).length === 0
    ? `there is no '${name}' track to follow, so it does not duck`
    : `no other track goes through '${name}', so it does not duck`]
}

/**
 * List what a song asks for that will not be heard: what the resolver cannot pass on yet, and missing tracks. The engine reports the
 * instruments, effects and settings it does not have by itself.
 *
 * @param song - The song to look at.
 * @returns One line for each, ready to show.
 *
 * @example
 * ```ts
 * unheard(Song(128, [Kick909(4).to('drums')])) // → ["kick909-1: there is no bus called 'drums'"]
 * ```
 */
export const unheard = (song: SongDefinition): ReadonlyArray<string> => {
  // Every `.every()` changes bar 0, so what only some bars ask for is there too.
  const tracks = sourceTracks(song, 0)
  return [
    ...tracks.flatMap(track => [
      ...missingSource(track, tracks),
      ...missingRoutes(track, tracks),
      ...unheardIn(track.part).map(what => `${what} does nothing yet`),
    ].map(message => `${track.id}: ${message}`)),
    ...song.arrangement.flatMap(({ sectionType, missing = [] }) => missing.map(name => `${sectionType}: there is no track called ${name}`)),
  ]
}
