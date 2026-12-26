import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { sharedMovements } from './layers.js'
import { sourceTracks } from './tracks.js'
import type { Line, SourceTrack } from './tracks.js'

/**
 * The bar in which each rise of a song was added while the song was playing. A rise is a swell, a ramp or a fade-in.
 * One that is not here was there from the start.
 */
export type Starts = Readonly<Record<string, number>>

/** What `starts` calls the fade-in of a track. */
export const fadeInKey = (track: string): string => `${track}/fadeIn`

type Movement = NonNullable<PartDescriptor['_modulations']>[number]

/** Where a movement comes from: the track that has it first, and its name there. */
export type Origin = { readonly key: string; readonly line: Line }

/** How to look at a track: as it is written, or as it plays in a bar. */
type Look = (line: Line) => PartDescriptor

const isOfWhole = ({ param }: Movement): boolean => param === 'volume' || param === 'pan'

/** For each movement of a layer, its place among those of the whole. -1 for one of its own. */
const placesIn = (movements: ReadonlyArray<Movement>, { outer, follows }: Line, look: Look): ReadonlyArray<number> => {
  if (outer === undefined) return movements.map(() => -1)
  const around = look(outer)
  const shared = follows === true ? sharedMovements(around) : []
  return movements.map((movement, i) => (isOfWhole(movement) ? undefined : shared[i]) ?? (around._modulations ?? []).indexOf(movement))
}

/**
 * Name the movements of a track, each after its kind and its number among those. One that a layer has from its whole
 * keeps the name it has there, so both move as one. Those without a kind have no name.
 */
export const originsOf = (line: Line, look: Look, kindOf: (movement: Movement) => string | undefined): ReadonlyArray<Origin | undefined> => {
  const { _modulations: movements = [] } = look(line)
  const places = placesIn(movements, line, look)
  const theirs = line.outer === undefined ? [] : originsOf(line.outer, look, kindOf)
  const kinds = movements.map(kindOf)
  return kinds.map((kind, i) => {
    if (kind === undefined) return undefined
    const number = kinds.slice(0, i).filter((other, j) => other === kind && places[j] === -1).length
    return theirs[places[i] ?? -1] ?? { key: `${line.moment.track}/${kind}/${String(number)}`, line }
  })
}

/** The kind of a ramp that rises once. Others have none. */
export const rampKind = ({ param, source }: Movement): string | undefined =>
  source.source === 'ramp' && !source.params.loop ? param : undefined

/** Name every rise of the tracks of a song in bar 0. */
export const risesOf = (tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => [...new Set(tracks.flatMap(track => [
  ...(track.written._fadeInBars === undefined ? [] : [fadeInKey(track.moment.track)]),
  ...originsOf(track, ({ written }) => written, rampKind).flatMap(origin => origin === undefined ? [] : [origin.key]),
]))]

/**
 * Name every rise of a song. This runs the functions of the song, so ask once for each version.
 *
 * @param song - The song.
 * @returns The names, for {@link startsFrom}.
 */
export const risesIn = (song: SongDefinition): ReadonlyArray<string> => risesOf(sourceTracks(song, 0))

/**
 * Work out what {@link startsAfter} does from the rises alone.
 *
 * @param before - The rises of the song so far, from {@link risesIn}, and its starts.
 * @param rises - The rises of the new version.
 * @param bar - The first bar that plays the edit.
 * @returns The starts to give to `resolveBar`.
 */
export const startsFrom = (
  before: { readonly rises: ReadonlyArray<string>; readonly starts: Starts }, rises: ReadonlyArray<string>, bar: number,
): Starts => {
  const known = new Set(before.rises)
  return Object.fromEntries(rises.flatMap(key => {
    const start = known.has(key) ? before.starts[key] : bar
    return start === undefined ? [] : [[key, start]]
  }))
}

/**
 * Work out from which bar every rise counts after an edit. New ones count from the edit. The others go on, also when
 * their length changes. To start one again, take it out and put it back.
 *
 * @param before - The song so far, and its starts.
 * @param edit - The new version of the song.
 * @param bar - The first bar that plays the edit.
 * @returns The starts to give to `resolveBar`.
 *
 * @example
 * ```ts
 * const song = part => Song(120, [part])
 * startsAfter({ song: song(Bass303('a2')), starts: {} }, song(Bass303('a2').swell(8)), 40) // → { 'bass-303-1/volume/0': 40 }
 * ```
 */
export const startsAfter = (
  { song, starts }: { readonly song: SongDefinition; readonly starts: Starts }, edit: SongDefinition, bar: number,
): Starts => startsFrom({ rises: risesIn(song), starts }, risesIn(edit), bar)
