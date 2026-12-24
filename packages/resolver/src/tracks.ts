import { ScoreError } from '@score/core'
import type { PartDescriptor, SongDefinition, TrackProps } from '@score/dsl'
import { findInstrument, INSTRUMENTS } from '@score/instruments'
import type { InstrumentEntry } from '@score/instruments'
import { readyBuses } from './buses.js'
import { partInBar, variantsOf } from './steps.js'
import type { Moment } from './steps.js'

/** One track of a song, with its part, its instrument and any settings from `Track()`. */
export type SourceTrack = {
  readonly id: string
  /** As it plays in this bar. */
  readonly part: PartDescriptor
  /** As it is written, to ask how it plays in other bars. */
  readonly written: PartDescriptor
  readonly moment: Moment
  readonly instrument: InstrumentEntry
  readonly mix: TrackProps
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

/** How many milliseconds early a part ever plays, counting what `.every()` does to it. */
const earliest = (part: PartDescriptor): number =>
  Math.max(...variantsOf(part).map(({ _nudge: ms = 0 }) => -ms))

const labelOf = (part: PartDescriptor): string => part._name ?? part.instrumentType

/**
 * List a song's tracks with ids that survive a reload: the track's name or instrument,
 * plus its position among tracks that share it.
 */
export const sourceTracks = (song: SongDefinition, bar: number): ReadonlyArray<SourceTrack> => {
  const parts = song.tracks.map(partOf)
  // A note cannot play before its bar, so all others wait for the earliest track.
  const lead = Math.max(0, ...parts.map(earliest))
  const resolved = (written: PartDescriptor, before: ReadonlyArray<PartDescriptor>, mix: TrackProps): SourceTrack => {
    const label = labelOf(written)
    const id = `${label}-${String(before.filter(part => labelOf(part) === label).length + 1)}`
    const moment = { track: id, bar, bpm: song.bpm, seed: written._seed ?? song.seed, lead, ...(song.key === undefined ? {} : { key: song.key }) }
    const part = partInBar(written, moment)
    return { id, part, written, moment, instrument: instrumentOf(part), mix }
  }
  const own = parts.map((part, index) => resolved(part, parts.slice(0, index), unwrap(song.tracks[index] as SongTrack).mix))
  return [...own, ...readyBuses(own).map(bus => resolved(bus, parts, {}))]
}
