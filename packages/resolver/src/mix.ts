import type { Fade, TrackPlan } from '@score/bar-plan'
import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { busesAfter } from './buses.js'
import { fadeInKey } from './starts.js'
import type { Starts } from './starts.js'
import { partOf } from './tracks.js'
import type { SourceTrack } from './tracks.js'

const isSoloed = ({ part, mix }: SourceTrack): boolean => mix.solo ?? part._solo ?? false
const isMuted = ({ part, mix }: SourceTrack): boolean => mix.mute ?? part._mute ?? false

const inBarRange = (part: PartDescriptor, bar: number): boolean =>
  bar >= (part._fromBar ?? 0) && bar < (part._untilBar ?? Infinity)

/** Ids of the parts in the section playing at `bar`, or `undefined` when the song has no arrangement. */
const partsInSection = ({ arrangement }: SongDefinition, bar: number): ReadonlySet<string> | undefined => {
  const total = arrangement.reduce((sum, section) => sum + section.bars, 0)
  if (total === 0) return undefined
  const ends = arrangement.map((_, i) => arrangement.slice(0, i + 1).reduce((sum, section) => sum + section.bars, 0))
  const section = arrangement[ends.findIndex(end => bar % total < end)]
  return new Set(section?.tracks.map(track => partOf(track).id))
}

/** The bar where a part last came in: where it starts, or its section does. */
export const comesIn = ({ arrangement }: SongDefinition, { id, _fromBar: from = 0 }: PartDescriptor, bar: number): number => {
  const total = arrangement.reduce((sum, { bars }) => sum + bars, 0)
  if (total === 0) return from
  const starts = arrangement.map((_, i) => arrangement.slice(0, i).reduce((sum, { bars }) => sum + bars, 0))
  const now = starts.filter(start => start <= bar % total).length - 1
  // The sections before this one, the nearest first, as the song goes round.
  const before = [...arrangement.slice(0, now).reverse(), ...arrangement.slice(now).reverse()]
  const away = before.findIndex(({ tracks }) => !tracks.some(track => partOf(track).id === id))
  if (away === -1) return from
  const here = bar - bar % total + (starts[now] ?? 0)
  return Math.max(from, here - before.slice(0, away).reduce((sum, { bars }) => sum + bars, 0))
}

/** Decide which tracks are silent in a bar. */
export const mutedTracks = (song: SongDefinition, tracks: ReadonlyArray<SourceTrack>, bar: number): ReadonlyArray<boolean> => {
  const anySolo = tracks.some(isSoloed)
  const section = partsInSection(song, bar)
  // Solo on a bus is solo for everything that gets there.
  const isHeardAlone = (track: SourceTrack): boolean => isSoloed(track) || busesAfter(track, tracks).some(isSoloed)
  return tracks.map(track => {
    // What plays into a bus decides when it sounds, not the bus.
    const isBus = track.part.instrumentType === 'bus'
    return isMuted(track)
      || (!isBus && anySolo && !isHeardAlone(track))
      || !inBarRange(track.part, bar)
      || (!isBus && section?.has(track.part.id) === false)
  })
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

const fadeLevel = (part: PartDescriptor, bar: number, added: number): number => {
  const { _fromBar: from = 0, _untilBar: until, _fadeInBars: fadeIn = 0, _fadeOutBars: fadeOut = 0 } = part
  const rising = fadeIn > 0 ? clamp((bar - Math.max(from, added)) / fadeIn) : 1
  const falling = fadeOut > 0 && until !== undefined ? clamp((until - bar) / fadeOut) : 1
  return Math.min(rising, falling)
}

const fadeIn = (part: PartDescriptor, bar: number, added: number): { readonly fade?: Fade } => {
  const fade = { from: fadeLevel(part, bar, added), to: fadeLevel(part, bar + 1, added) }
  return fade.from === 1 && fade.to === 1 ? {} : { fade }
}

const gainOf = ({ part, mix }: SourceTrack): Pick<TrackPlan, 'gain'> =>
  part._volume === undefined && mix.volume === undefined ? {} : { gain: (part._volume ?? 1) * (mix.volume ?? 1) }

const panOf = ({ part, mix }: SourceTrack): Pick<TrackPlan, 'pan'> => {
  const pan = mix.pan ?? part._pan
  return pan === undefined ? {} : { pan }
}

/** Level, position, fade and choke group of a track in one bar. */
export const mixOf = (track: SourceTrack, bar: number, starts: Starts): Pick<TrackPlan, 'gain' | 'pan' | 'fade' | 'chokeGroup'> => ({
  ...gainOf(track),
  ...panOf(track),
  ...fadeIn(track.part, bar, starts[fadeInKey(track.id)] ?? 0),
  ...(track.part._chokeGroup === undefined ? {} : { chokeGroup: track.part._chokeGroup }),
})
