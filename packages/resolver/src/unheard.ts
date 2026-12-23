import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { sourceTracks } from './tracks.js'

const modulated = ({ _modulations: modulations = [] }: PartDescriptor): ReadonlyArray<string> =>
  modulations.map(({ param }) => `modulating ${param}`)

const unheardIn = (part: PartDescriptor): ReadonlyArray<string> => [
  ...(part._sidechain === undefined ? [] : ['ducking and sidechain']),
  ...(part._sends === undefined ? [] : ['.send()']),
  ...(part._layers === undefined ? [] : ['.layer()']),
  ...(part._eq === undefined ? [] : ['.eq()']),
  ...modulated(part),
]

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
export const unheard = (song: SongDefinition): ReadonlyArray<string> =>
  // Every `.every()` changes bar 0, so what only some bars ask for is there too.
  [
    ...sourceTracks(song, 0).flatMap(({ id, part }) => unheardIn(part).map(what => `${id}: ${what} does nothing yet`)),
    ...song.arrangement.flatMap(({ sectionType, missing = [] }) => missing.map(name => `${sectionType}: there is no track called ${name}`)),
  ]
