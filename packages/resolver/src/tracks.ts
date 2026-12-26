import { ScoreError } from '@score/core'
import type { PartDescriptor, SongDefinition, TrackProps } from '@score/dsl'
import { findInstrument, INSTRUMENTS } from '@score/instruments'
import type { InstrumentEntry } from '@score/instruments'
import { readyBuses } from './buses.js'
import { behaviourOf, goesAlong, isArpeggio, isFollowing, isThere, itself, layerOf, layersOf, sharesChances, together } from './layers.js'
import type { Behaviour } from './layers.js'
import { withChance } from './random.js'
import { chancesOf, variantsOf } from './steps.js'
import type { Moment, Piece } from './steps.js'
import { usualOf } from './values.js'

/** One track of a song, with its part, its instrument and any settings from `Track()`. */
export type SourceTrack = Behaviour & {
  /** A name in a song means `moment.track`, which a part with layers shares with its own sound. */
  readonly id: string
  /** As it plays in this bar. */
  readonly part: PartDescriptor
  /** The instrument the song names it after. A part with layers keeps it when it becomes a bus. */
  readonly called: string
  /** For a layer: the id of the track it is in. */
  readonly into?: string
  /** For a layer: whether this bar goes without it. */
  readonly isSilent?: boolean | undefined
  /** For a layer: whether it plays an arpeggio along with its track. */
  readonly inTurn?: boolean
  /** For a layer that has only the rhythm of an arpeggio: that arpeggio in a bar. */
  readonly arpeggio?: ((bar: number) => PartDescriptor) | undefined
  /** The part with every change, before its layers are taken apart. Only the first of those has it. */
  readonly whole?: () => PartDescriptor
  readonly moment: Moment
  readonly instrument: InstrumentEntry
  readonly mix: TrackProps
  /** The pieces of this bar. */
  readonly bits: ReadonlyArray<Piece>
  /** The part of the song it comes from. */
  readonly root: PartDescriptor
  /** For a layer: the track it is in, before that was taken apart. */
  readonly outer?: Line
  /** For a layer: whether it has the movements of its track, before its own. */
  readonly follows?: boolean
  /** For the bus of a part with layers: the level that the sound of the part itself has already. */
  readonly usual?: number
  /** For the sound of a part with layers: its level is on the bus. */
  readonly isLevelled?: boolean
}

type SongTrack = SongDefinition['tracks'][number]

const isPart = (value: unknown): value is PartDescriptor =>
  typeof value === 'object' && value !== null && (value as { _type?: unknown })._type === 'ChainablePart'

const unwrap = (track: SongTrack): { readonly part: unknown; readonly mix: TrackProps } =>
  track._type === 'TrackComponent' ? { part: track.component, mix: track } : { part: track, mix: {} }

/** The part inside a song track, whether or not `Track()` wraps it. */
export const partOf = (track: SongTrack): PartDescriptor => {
  const { part } = unwrap(track)
  if (isPart(part)) return part
  throw ScoreError('A track is not an instrument', {
    received: part,
    fix: 'Put instruments in tracks, e.g. Song(128, [Kick(4), Bass303("A2")]).',
    docs: 'https://score.dev/docs/dsl/song',
  })
}

const instrumentOf = (part: PartDescriptor): InstrumentEntry => {
  const instrument = findInstrument(part.instrumentType)
  if (instrument !== undefined) return instrument
  throw ScoreError(`There is no '${part.instrumentType}' instrument yet`, {
    received: part.instrumentType,
    fix: `Use one of: ${Object.keys(INSTRUMENTS).join(', ')}.`,
    docs: 'https://score.dev/docs/dsl',
  })
}

/** Every way a part may play, also in one piece of a bar. */
const looksOf = (part: PartDescriptor): ReadonlyArray<PartDescriptor> => {
  const variants = variantsOf(part)
  return withChance('variants', () => [...variants, ...variants.flatMap(variant => (variant._chunks ?? []).map(({ change }) => change(variant)))])
}

/** How many milliseconds early a part or one of its layers ever plays. */
const earliest = (part: PartDescriptor): number =>
  Math.max(...looksOf(part).flatMap(({ _nudge: ms = 0, _layers: layers = [] }) =>
    [-ms, ...layers.map(layer => earliest(layer) - (isFollowing(layer) ? ms : 0))]))

const labelOf = (part: PartDescriptor): string => part._name ?? part.instrumentType

/** What a track is, before it is known how it plays in its bar. */
export type Line = Omit<SourceTrack, 'part' | 'instrument' | 'bits'>

const inItsBar = (line: Line): SourceTrack => {
  const part = line.at(line.moment.bar)
  return { ...line, part, instrument: instrumentOf(part), bits: line.pieces(line.moment.bar) }
}

/** A part with layers becomes one track for each sound, and a bus with its name and its mix for all of them. */
const apart = (line: Line): ReadonlyArray<SourceTrack> => {
  const layers = layersOf(line)
  if (layers.length === 0) return [inItsBar(line)]
  const { id, moment, written, root } = line
  const all = `${id}/all`
  const takesTurns = line.inTurn === true || isArpeggio(written)
  const voice = (own: string, behaviour: Behaviour): Line =>
    ({ id: own, into: all, called: behaviour.written.instrumentType, moment, mix: {}, root, ...withId(behaviour, own) })
  const layered = layers.flatMap(({ name, key, layer: fallback }) => {
    const chances = sharesChances(fallback) ? { chances: chancesOf(moment) } : {}
    const { chances: _, ...unshared } = moment
    const momentAt = (bar: number): Moment => ({ ...unshared, track: `${id}/${name}`, bar, seed: fallback._seed ?? moment.seed })
    // A copy has the changes of the whole, and makes them in the same bars.
    const changesAt = (bar: number): Moment => ({ ...momentAt(bar), ...(fallback._isCopy === true ? chances : {}) })
    const layer = layerOf(line, { key, layer: fallback, momentAt: changesAt })
    return apart({
      ...voice(`${id}/${name}`, layer),
      moment: { ...momentAt(moment.bar), ...chances },
      whole: layer.everything,
      isSilent: line.isSilent === true || !isThere(line, key, moment.bar),
      inTurn: takesTurns && goesAlong(fallback) === 'notes',
      arpeggio: goesAlong(fallback) === undefined ? undefined : takesTurns ? line.at : line.arpeggio,
      outer: line,
      follows: isFollowing(fallback),
    })
  })
  const kept = line.outer === undefined ? {} : { outer: line.outer, follows: line.follows === true }
  return [
    inItsBar({ ...line, ...together(line), id: all, whole: line.everything, usual: usualOf(written) }),
    // It keeps its id, so that a layer added while it plays does not change how it sounds.
    inItsBar({ ...voice(id, itself(line)), ...kept, isSilent: line.isSilent, inTurn: line.inTurn === true, arpeggio: line.arpeggio, isLevelled: true }),
    ...layered,
  ]
}

/** Sections and other tracks mean the whole, so what is in it has an id of its own. */
const withId = (behaviour: Behaviour, id: string): Behaviour => {
  const renamed = (part: PartDescriptor): PartDescriptor => ({ ...part, id })
  return {
    ...behaviour,
    written: renamed(behaviour.written),
    at: bar => renamed(behaviour.at(bar)),
    variants: () => behaviour.variants().map(renamed),
    everything: () => renamed(behaviour.everything()),
  }
}

/**
 * List a song's tracks with ids that survive a reload: the track's name or instrument,
 * plus its position among tracks that share it. A layer has the id of its track in front.
 */
export const sourceTracks = (song: SongDefinition, bar: number): ReadonlyArray<SourceTrack> => {
  const parts = song.tracks.map(partOf)
  // A note cannot play before its bar, so all others wait for the earliest track.
  const lead = Math.max(0, ...parts.map(earliest))
  const resolved = (written: PartDescriptor, before: ReadonlyArray<PartDescriptor>, mix: TrackProps): ReadonlyArray<SourceTrack> => {
    const label = labelOf(written)
    const id = `${label}-${String(before.filter(part => labelOf(part) === label).length + 1)}`
    const momentAt = (bar: number): Moment =>
      ({ track: id, bar, bpm: song.bpm, seed: written._seed ?? song.seed, lead, ...(song.key === undefined ? {} : { key: song.key }) })
    const behaviour = behaviourOf(written, momentAt)
    return apart({ id, called: written.instrumentType, moment: momentAt(bar), mix, root: written, whole: behaviour.everything, ...behaviour })
  }
  const own = parts.flatMap((part, index) => resolved(part, parts.slice(0, index), unwrap(song.tracks[index] as SongTrack).mix))
  return [...own, ...readyBuses(own).flatMap(bus => resolved(bus, parts, {}))]
}
