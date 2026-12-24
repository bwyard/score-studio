import { ScoreError } from '@score/core'
import type { PartDescriptor, SongDefinition, TrackProps } from '@score/dsl'
import { findInstrument, INSTRUMENTS } from '@score/instruments'
import type { InstrumentEntry } from '@score/instruments'
import { withReadyBuses } from './buses.js'
import { withChance } from './random.js'
import { partInBar } from './steps.js'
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
const earliest = (part: PartDescriptor): number => withChance('lead', () =>
  Math.max(...[part, ...(part._every ?? []).map(({ change }) => change(part))].map(({ _nudge: ms = 0 }) => -ms)))

/**
 * List a song's tracks with ids that survive a reload: the track's name or instrument,
 * plus its position among tracks that share it.
 */
export const sourceTracks = (written: SongDefinition, bar: number): ReadonlyArray<SourceTrack> => {
  const song = withReadyBuses(written, written.tracks.map(partOf))
  const parts = song.tracks.map(partOf)
  const labels = parts.map(part => part._name ?? part.instrumentType)
  // A note cannot play before its bar, so all others wait for the earliest track.
  const lead = Math.max(0, ...parts.map(earliest))
  return parts.map((written, index) => {
    const id = `${labels[index] ?? ''}-${String(labels.slice(0, index + 1).filter(label => label === labels[index]).length)}`
    const moment = { track: id, bar, bpm: song.bpm, seed: written._seed ?? song.seed, lead }
    const part = partInBar(written, moment)
    return { id, part, written, moment, instrument: instrumentOf(part), mix: unwrap(song.tracks[index] as SongTrack).mix }
  })
}
