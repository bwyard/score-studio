import type { EffectPlan, NotePlan, TrackPlan } from '@score/bar-plan'
import type { PartDescriptor } from '@score/dsl'
import { hasOwnFilter } from '@score/instruments'
import { onlyGetsSends } from './buses.js'
import type { SourceTrack } from './tracks.js'
import { partAt, partAtFirst } from './values.js'

/** Props the resolver has already turned into notes. */
const USED_BY_NOTES: ReadonlySet<string> = new Set(['notes', 'note', 'mode', 'rate', 'accentSteps', 'slideSteps'])

type Params = TrackPlan['params']

const defined = (params: Params): Params =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined))

/** Where a filter is that the song adds without saying where, in Hz. */
const HALF_OPEN = 1000

/** Instruments with a filter in every note that have it only when the song says so. */
const WITHOUT_FILTER: ReadonlySet<string> = new Set(['synth', 'arp'])

const movesFilter = ({ _modulations: modulations = [] }: PartDescriptor): boolean => modulations.some(({ param }) => param === 'filter')

/** Also when only `.every()` moves it, so the tone stays the same in the bars between. */
const everMovesFilter = ({ variants }: SourceTrack): boolean => variants().some(movesFilter)

const acidFilter = ({ props, _filter: filter = {} }: PartDescriptor): Params =>
  ({ cutoff: filter.frequency ?? props['cutoff'], resonance: filter.Q ?? props['resonance'] })

const filterParams = (track: SourceTrack, part: PartDescriptor): Params => {
  const { instrumentType, props, _filter } = part
  if (instrumentType === 'bass-303') return acidFilter(part)
  if (!hasOwnFilter(instrumentType)) return {}
  const usual = WITHOUT_FILTER.has(instrumentType) ? { frequency: HALF_OPEN } : {}
  const isAsked = _filter !== undefined || (WITHOUT_FILTER.has(instrumentType) && everMovesFilter(track))
  return isAsked ? { filter: { ...usual, ...(props['filter'] as object | undefined), ..._filter } } : {}
}

const envelopeParams = ({ instrument }: SourceTrack, part: PartDescriptor): Params =>
  instrument.kind === 'drum' ? { ...part._adsr } : { envelope: part._adsr }

const settingsOf = (track: SourceTrack, part: PartDescriptor): Params => {
  const { instrument } = track
  const isUsed = (key: string): boolean => instrument.kind !== 'drum' && USED_BY_NOTES.has(key)
  return defined({
    ...Object.fromEntries(Object.entries(part.props).filter(([key]) => !isUsed(key))),
    ...envelopeParams(track, part),
    ...filterParams(track, part),
    tone: part._tone ?? part.props['tone'],
    glide: part._glide ?? part.props['glide'],
  })
}

/** Instrument settings, without anything already expressed as notes or mix. */
export const paramsOf = (track: SourceTrack): Params => settingsOf(track, partAtFirst(track.part))

/** Where the filter is comes with the touch of a note, in octaves from where the track has it. */
const withFilterOf = (part: PartDescriptor, { _filter: main }: PartDescriptor): PartDescriptor => {
  if (part._filter === undefined) return part
  const { frequency: _own, ...filter } = part._filter
  return { ...part, _filter: main?.frequency === undefined ? filter : { ...filter, frequency: main.frequency } }
}

const isSame = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

/** The level is part of the mix. */
const isOfNotes = (name: string): boolean => name !== 'gain'

/**
 * The settings that a note has different from its track, because of text or a chunk.
 *
 * @param track - The track.
 * @param part - The part as it plays where the note is.
 * @param place - When the note is written, in 16ths from the start of the song.
 * @returns Those settings, with `null` for one that only the track has.
 */
export const ownParams = (track: SourceTrack, part: PartDescriptor, place: number): Pick<NotePlan, 'params'> => {
  if (part._perNote === undefined && track.bits.length < 2) return {}
  const usual = paramsOf(track)
  const own = settingsOf(track, withFilterOf(partAt(part, place), track.part))
  const names = [...new Set([...Object.keys(usual), ...Object.keys(own)])].filter(name => isOfNotes(name) && !isSame(usual[name], own[name]))
  return names.length === 0 ? {} : { params: Object.fromEntries(names.map(name => [name, own[name] ?? null])) }
}

const BEATS_IN_WHOLE_NOTE = 4
const LENGTHENED: Readonly<Record<string, number>> = { t: 2 / 3, '.': 3 / 2 }

/** `'8n'` at 120 BPM is a quarter of a second. Text that is no note length stays, so the engine can say so. */
const inSeconds = (time: string, bpm: number): number | string => {
  const [, note, kind = ''] = /^(1|2|4|8|16|32|64)([nt.]?)$/.exec(time) ?? []
  return note === undefined ? time : BEATS_IN_WHOLE_NOTE / Number(note) * (LENGTHENED[kind] ?? 1) * 60 / bpm
}

const atTempo = (params: Params, bpm: number): Params =>
  typeof params['time'] === 'string' ? { ...params, time: inSeconds(params['time'], bpm) } : params

const filterEffect = (track: SourceTrack): ReadonlyArray<EffectPlan> => {
  const { part } = track
  if (hasOwnFilter(part.instrumentType)) return []
  if (part._filter === undefined && !everMovesFilter(track)) return []
  return [{ effect: 'filter', params: defined({ frequency: HALF_OPEN, ...part._filter, moves: true }) }]
}

const SPACES: ReadonlySet<string> = new Set(['reverb', 'delay'])

/** Effects in the order the song lists them, with note lengths turned into seconds. */
export const effectsOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<EffectPlan> => {
  // The sound itself is heard already where it comes from, so a bus for sends adds only the echo or the room.
  const usual = (effect: string): Params => SPACES.has(effect) && onlyGetsSends(track, tracks) ? { mix: 1 } : {}
  return [
    ...filterEffect(track),
    ...(track.part._effects ?? []).map(({ effectType, props }) =>
      ({ effect: effectType, params: { ...usual(effectType), ...atTempo(defined(props), track.moment.bpm) } })),
  ]
}
