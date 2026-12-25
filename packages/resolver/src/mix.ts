import type { TrackPlan } from '@score/bar-plan'
import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { busesAfter, groupsOf, isBusPart, withOuter } from './buses.js'
import { fadeInKey } from './starts.js'
import type { Starts } from './starts.js'
import type { Piece } from './steps.js'
import { settle } from './time.js'
import { partOf } from './tracks.js'
import type { SourceTrack } from './tracks.js'
import { panOf, volumeOf } from './values.js'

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

/** What a section can name to let a track play: its part, and every bus it goes through. */
const partsBehind = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlySet<string> =>
  new Set([track, ...groupsOf(track, tracks)].map(({ part }) => part.id))

/** The first bar of a track. A layer cannot be there before what it is in. */
const firstBar = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): number =>
  Math.max(...withOuter(track, tracks).map(({ part }) => part._fromBar ?? 0))

/** The bar where a track last came in: where it starts, or its section does. A bus is there in every section. */
export const comesIn = ({ arrangement }: SongDefinition, track: SourceTrack, tracks: ReadonlyArray<SourceTrack>, bar: number): number => {
  const from = firstBar(track, tracks)
  if (track.called === 'bus') return from
  const names = partsBehind(track, tracks)
  const total = arrangement.reduce((sum, { bars }) => sum + bars, 0)
  if (total === 0) return from
  const starts = arrangement.map((_, i) => arrangement.slice(0, i).reduce((sum, { bars }) => sum + bars, 0))
  const now = starts.filter(start => start <= bar % total).length - 1
  // The sections before this one, the nearest first, as the song goes round.
  const before = [...arrangement.slice(0, now).reverse(), ...arrangement.slice(now).reverse()]
  const away = before.findIndex(({ tracks }) => !tracks.some(one => names.has(partOf(one).id)))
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
    const isBus = isBusPart(track.part)
    const isInSection = section === undefined || [...partsBehind(track, tracks)].some(id => section.has(id))
    // A layer is muted by itself as well, so that nothing gets out by a send, and nothing ducks under it.
    return withOuter(track, tracks).some(one => isMuted(one) || !inBarRange(one.part, bar))
      || (!isBus && anySolo && !isHeardAlone(track))
      || (!isBus && !isInSection)
  })
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

/** The bars that a fade counts from and to. */
type Bounds = { readonly from: number; readonly until: number }

const boundsOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>, starts: Starts): Bounds => ({
  from: Math.max(firstBar(track, tracks), starts[fadeInKey(track.moment.track)] ?? 0),
  until: Math.min(...withOuter(track, tracks).map(({ part }) => part._untilBar ?? Infinity)),
})

const fadeLevel = ({ _fadeInBars: fadeIn = 0, _fadeOutBars: fadeOut = 0 }: PartDescriptor, bar: number, { from, until }: Bounds): number => {
  const rising = fadeIn > 0 ? clamp((bar - from) / fadeIn) : 1
  const falling = fadeOut > 0 ? clamp((until - bar) / fadeOut) : 1
  return Math.min(rising, falling)
}

const fadeOf = ({ part }: SourceTrack, bar: number, bounds: Bounds): Pick<TrackPlan, 'fade'> => {
  const fade = { from: fadeLevel(part, bar, bounds), to: fadeLevel(part, bar + 1, bounds) }
  return fade.from === 1 && fade.to === 1 ? {} : { fade }
}

const heldIn = ({ bits }: SourceTrack): Piece['held'] => bits[0]?.held ?? {}

const volumeIn = (track: SourceTrack): number | undefined => {
  const { part } = track
  const isAsked = part._volume !== undefined || part._values?.volume !== undefined
  return heldIn(track).volume ?? (isAsked ? volumeOf(part) : undefined)
}

const gainOf = (track: SourceTrack): Pick<TrackPlan, 'gain'> => {
  const { mix, usual, isLevelled } = track
  const volume = volumeIn(track)
  if (isLevelled === true || (volume === undefined && mix.volume === undefined)) return {}
  const level = (volume ?? 1) * (mix.volume ?? 1)
  return { gain: usual === undefined ? level : settle(level / usual) }
}

const placeOf = (track: SourceTrack): Pick<TrackPlan, 'pan'> => {
  const { part, mix } = track
  const isAsked = part._pan !== undefined || part._values?.pan !== undefined
  const pan = mix.pan ?? heldIn(track).pan ?? (isAsked ? panOf(part) : undefined)
  return pan === undefined ? {} : { pan }
}

/** Where, how loud and with whom a track plays. */
type Mix = Pick<TrackPlan, 'gain' | 'pan' | 'fade' | 'chokeGroup'>

/** Level, position, fade and choke group of a track in the bar it is resolved for. */
export const mixOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>, starts: Starts): Mix => ({
  ...gainOf(track),
  ...placeOf(track),
  ...fadeOf(track, track.moment.bar, boundsOf(track, tracks, starts)),
  ...(track.part._chokeGroup === undefined ? {} : { chokeGroup: track.part._chokeGroup }),
})

/**
 * How loud everything around a layer is. Its sends leave before they get there, so they are turned down by as much. A
 * fade counts with its middle, one step for each bar.
 */
export const levelAround = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>, starts: Starts): number =>
  withOuter(track, tracks).slice(1).reduce((level, one) => {
    const { gain = 1, fade = { from: 1, to: 1 } } = mixOf(one, tracks, starts)
    return level * gain * (fade.from + fade.to) / 2
  }, 1)
