import type { Fade, TrackPlan } from '@score/bar-plan'
import type { PartDescriptor, SongDefinition } from '@score/dsl'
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
export const comesIn = (song: SongDefinition, part: PartDescriptor, bar: number): number => {
  const { _fromBar: from = 0 } = part
  const total = song.arrangement.reduce((sum, section) => sum + section.bars, 0)
  const away = Array.from({ length: Math.min(total, bar + 1) }, (_, ago) => ago)
    .find(ago => partsInSection(song, bar - ago)?.has(part.id) === false)
  return away === undefined ? from : Math.max(from, bar - away + 1)
}

/** Decide which tracks are silent in a bar. */
export const mutedTracks = (song: SongDefinition, tracks: ReadonlyArray<SourceTrack>, bar: number): ReadonlyArray<boolean> => {
  const anySolo = tracks.some(isSoloed)
  const section = partsInSection(song, bar)
  return tracks.map(track =>
    isMuted(track)
    || (anySolo && !isSoloed(track))
    || !inBarRange(track.part, bar)
    || section?.has(track.part.id) === false)
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

const fadeLevel = (part: PartDescriptor, bar: number): number => {
  const { _fromBar: from = 0, _untilBar: until, _fadeInBars: fadeIn = 0, _fadeOutBars: fadeOut = 0 } = part
  const rising = fadeIn > 0 ? clamp((bar - from) / fadeIn) : 1
  const falling = fadeOut > 0 && until !== undefined ? clamp((until - bar) / fadeOut) : 1
  return Math.min(rising, falling)
}

const fadeIn = (part: PartDescriptor, bar: number): { readonly fade?: Fade } => {
  const fade = { from: fadeLevel(part, bar), to: fadeLevel(part, bar + 1) }
  return fade.from === 1 && fade.to === 1 ? {} : { fade }
}

const gainOf = ({ part, mix }: SourceTrack): Pick<TrackPlan, 'gain'> =>
  part._volume === undefined && mix.volume === undefined ? {} : { gain: (part._volume ?? 1) * (mix.volume ?? 1) }

const panOf = ({ part, mix }: SourceTrack): Pick<TrackPlan, 'pan'> => {
  const pan = mix.pan ?? part._pan
  return pan === undefined ? {} : { pan }
}

/** Level, position, fade and choke group of a track in one bar. */
export const mixOf = (track: SourceTrack, bar: number): Pick<TrackPlan, 'gain' | 'pan' | 'fade' | 'chokeGroup'> => ({
  ...gainOf(track),
  ...panOf(track),
  ...fadeIn(track.part, bar),
  ...(track.part._chokeGroup === undefined ? {} : { chokeGroup: track.part._chokeGroup }),
})
