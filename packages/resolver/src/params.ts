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

/** A resonance that moves needs something to move, unless the song says how much. */
const SINGING = 15
/** The same for the drive of an 808 kick, which has none by itself. */
const PRESSED = 5

type Moving = NonNullable<PartDescriptor['_modulations']>[number]['param']

const moves = ({ _modulations: movements = [] }: PartDescriptor, setting: Moving): boolean =>
  movements.some(({ param }) => param === setting)

/** What the song leaves out, for the movements of a track. */
type Usual = { readonly hasFilter: boolean; readonly filter: Params; readonly drive: Params }

/**
 * A moving cutoff has its filter also in the bars where `.every()` leaves it still, so the tone stays the same. The
 * resonance and the drive are strong, so they are only there while they move. It tries every change, so it is worked out once.
 */
const usualFor = ({ part, variants }: SourceTrack): Usual => {
  const sings = moves(part, 'resonance')
  return {
    hasFilter: sings || variants().some(variant => moves(variant, 'filter')),
    filter: sings ? { Q: SINGING } : {},
    drive: moves(part, 'drive') ? { drive: PRESSED } : {},
  }
}

const acidFilter = ({ props, _filter: filter = {} }: PartDescriptor): Params =>
  ({ cutoff: filter.frequency ?? props['cutoff'], resonance: filter.Q ?? props['resonance'] })

const filterParams = (part: PartDescriptor, { hasFilter, filter }: Usual): Params => {
  const { instrumentType, props, _filter } = part
  if (instrumentType === 'bass-303') return acidFilter(part)
  if (!hasOwnFilter(instrumentType)) return {}
  const usual = WITHOUT_FILTER.has(instrumentType) ? { frequency: HALF_OPEN, ...filter } : filter
  const isAsked = _filter !== undefined || 'Q' in filter || (WITHOUT_FILTER.has(instrumentType) && hasFilter)
  return isAsked ? { filter: { ...usual, ...(props['filter'] as object | undefined), ..._filter } } : {}
}

/** Reads the settings of any part that the instrument of a track plays. */
const settingsFor = (track: SourceTrack): (part: PartDescriptor) => Params => {
  const isDrum = track.instrument.kind === 'drum'
  const usual = usualFor(track)
  const isUsed = (key: string): boolean => !isDrum && USED_BY_NOTES.has(key)
  return part => defined({
    ...(part.instrumentType === 'kick808' ? usual.drive : {}),
    ...Object.fromEntries(Object.entries(part.props).filter(([key]) => !isUsed(key))),
    ...(isDrum ? { ...part._adsr } : { envelope: part._adsr }),
    ...filterParams(part, usual),
    tone: part._tone ?? part.props['tone'],
    glide: part._glide ?? part.props['glide'],
  })
}

/** Instrument settings, without anything already expressed as notes or mix. */
export const paramsOf = (track: SourceTrack): Params => settingsFor(track)(partAtFirst(track.part))

/** Where the filter is comes with the touch of a note, in octaves from where the track has it, if it has one. */
const withFilterOf = (part: PartDescriptor, { _filter: main }: PartDescriptor): PartDescriptor => {
  const { frequency } = main ?? {}
  return part._filter === undefined || frequency === undefined ? part : { ...part, _filter: { ...part._filter, frequency } }
}

const isSame = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

type Own = Pick<NotePlan, 'params'>

const difference = (usual: Params, own: Params): Own => {
  const names = [...new Set([...Object.keys(usual), ...Object.keys(own)])].filter(name => !isSame(usual[name], own[name]))
  return names.length === 0 ? {} : { params: Object.fromEntries(names.map(name => [name, own[name] ?? null])) }
}

/**
 * The settings that notes have different from their track, because of text or a chunk.
 *
 * @param track - The track.
 * @returns For the part that plays in a piece of the bar, and then for the place where a note is written, in 16ths
 *   from the start of the song: those settings, with `null` for one that only the track has.
 */
export const ownParamsOf = (track: SourceTrack): (part: PartDescriptor) => (place: number) => Own => {
  const { part: main, bits } = track
  if (bits.every(({ part }) => part === main && part._perNote === undefined)) return () => () => ({})
  const settingsOf = settingsFor(track)
  const usual = settingsOf(partAtFirst(main))
  return part => {
    // Another instrument would need another track, so `unheard` names it.
    if (part.instrumentType !== main.instrumentType) return () => ({})
    const at = (place: number): Own => difference(usual, settingsOf(withFilterOf(partAt(part, place), main)))
    if (part._perNote !== undefined) return at
    const same = at(0)
    return () => same
  }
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
  const { hasFilter, filter } = usualFor(track)
  if (part._filter === undefined && !hasFilter) return []
  return [{ effect: 'filter', params: defined({ frequency: HALF_OPEN, ...filter, ...part._filter, moves: true }) }]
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
