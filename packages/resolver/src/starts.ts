import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { chancesOf } from './steps.js'
import { sourceTracks } from './tracks.js'

/**
 * The bar in which each rise of a song was added while the song was playing. A rise is a swell, a ramp or a fade-in.
 * One that is not here was there from the start.
 */
export type Starts = Readonly<Record<string, number>>

/** What `starts` calls the fade-in of a track. */
export const fadeInKey = (track: string): string => `${track}/fadeIn`

/** What `starts` calls the ramps of a track, one for each of its movements. Others have no key. */
export const rampKeys = (track: string, { _modulations: movements = [] }: PartDescriptor): ReadonlyArray<string | undefined> => {
  const kinds = movements.map(({ param, source }) => source.source === 'ramp' && !source.params.loop ? param : undefined)
  return kinds.map((kind, i) => kind === undefined
    ? undefined
    : `${track}/${kind}/${String(kinds.slice(0, i).filter(other => other === kind).length)}`)
}

const risesIn = (song: SongDefinition): ReadonlyArray<string> =>
  sourceTracks(song, 0).flatMap(({ moment, written }) => [
    ...(written._fadeInBars === undefined ? [] : [fadeInKey(chancesOf(moment))]),
    ...rampKeys(chancesOf(moment), written).filter(key => key !== undefined),
  ])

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
): Starts => {
  const known = new Set(risesIn(song))
  return Object.fromEntries(risesIn(edit).flatMap(key => {
    const start = known.has(key) ? starts[key] : bar
    return start === undefined ? [] : [[key, start]]
  }))
}
