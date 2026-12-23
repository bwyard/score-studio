import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { followed } from './duck.js'
import { sourceTracks } from './tracks.js'
import type { SourceTrack } from './tracks.js'

const modulated = ({ _modulations: modulations = [] }: PartDescriptor): ReadonlyArray<string> =>
  modulations.map(({ param }) => `modulating ${param}`)

const unheardIn = (part: PartDescriptor): ReadonlyArray<string> => [
  ...(part._sends === undefined ? [] : ['.send()']),
  ...(part._layers === undefined ? [] : ['.layer()']),
  ...(part._eq === undefined ? [] : ['.eq()']),
  ...modulated(part),
]

const missingSource = ({ part }: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => {
  const source = part._sidechain?.source
  if (source === undefined || followed(source, tracks).length > 0) return []
  const name = typeof source === 'string' ? source : source._name ?? source.instrumentType
  return [`there is no '${name}' track to follow, so it does not duck`]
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
 * unheard(Song(128, [Kick909(4).eq(3, 0, 0)])) // → ['kick909-1: .eq() does nothing yet']
 * ```
 */
export const unheard = (song: SongDefinition): ReadonlyArray<string> => {
  // Every `.every()` changes bar 0, so what only some bars ask for is there too.
  const tracks = sourceTracks(song, 0)
  return [
    ...tracks.flatMap(track => [
      ...missingSource(track, tracks),
      ...unheardIn(track.part).map(what => `${what} does nothing yet`),
    ].map(message => `${track.id}: ${message}`)),
    ...song.arrangement.flatMap(({ sectionType, missing = [] }) => missing.map(name => `${sectionType}: there is no track called ${name}`)),
  ]
}
