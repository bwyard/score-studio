import type { EffectPlan, TrackPlan } from '@score/bar-plan'
import type { PartDescriptor } from '@score/dsl'
import { onlyGetsSends } from './buses.js'
import { variantsOf } from './steps.js'
import type { SourceTrack } from './tracks.js'

/** Props the resolver has already turned into notes. */
const USED_BY_NOTES: ReadonlySet<string> = new Set(['notes', 'note', 'mode', 'rate', 'accentSteps', 'slideSteps'])

type Params = TrackPlan['params']

const defined = (params: Params): Params =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined))

/** Where a filter is that the song adds without saying where, in Hz. */
const HALF_OPEN = 1000

/** Instruments with a filter in every note. For the others it comes first of the effects. */
const OWN_FILTER: ReadonlySet<string> = new Set([
  'synth', 'sax', 'bass-303', 'arp', 'subsynth', 'supersaw', 'pad', 'wobble', 'stab', 'wavetable', 'trumpet', 'trombone', 'french-horn', 'flugelhorn',
])

/** Of those, the ones that have it only when the song says so. */
const WITHOUT_FILTER: ReadonlySet<string> = new Set(['synth', 'arp'])

const movesFilter = ({ _modulations: modulations = [] }: PartDescriptor): boolean => modulations.some(({ param }) => param === 'filter')

/** Also when only `.every()` moves it, so the tone stays the same in the bars between. */
const everMovesFilter = (written: PartDescriptor): boolean => variantsOf(written).some(movesFilter)

const acidFilter = ({ props, _filter: filter = {} }: PartDescriptor): Params =>
  ({ cutoff: filter.frequency ?? props['cutoff'], resonance: filter.Q ?? props['resonance'] })

const filterParams = ({ part, written }: SourceTrack): Params => {
  const { instrumentType, props, _filter } = part
  if (instrumentType === 'bass-303') return acidFilter(part)
  if (!OWN_FILTER.has(instrumentType)) return {}
  const usual = WITHOUT_FILTER.has(instrumentType) ? { frequency: HALF_OPEN } : {}
  const isAsked = _filter !== undefined || (WITHOUT_FILTER.has(instrumentType) && everMovesFilter(written))
  return isAsked ? { filter: { ...usual, ...(props['filter'] as object | undefined), ..._filter } } : {}
}

const envelopeParams = ({ part, instrument }: SourceTrack): Params =>
  instrument.kind === 'drum' ? { ...part._adsr } : { envelope: part._adsr }

/** Instrument settings, without anything already expressed as notes or mix. */
export const paramsOf = (track: SourceTrack): Params => {
  const { part, instrument } = track
  const isUsed = (key: string): boolean => instrument.kind !== 'drum' && USED_BY_NOTES.has(key)
  return defined({
    ...Object.fromEntries(Object.entries(part.props).filter(([key]) => !isUsed(key))),
    ...envelopeParams(track),
    ...filterParams(track),
    tone: part._tone ?? part.props['tone'],
    glide: part._glide ?? part.props['glide'],
  })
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

const filterEffect = ({ part, written }: SourceTrack): ReadonlyArray<EffectPlan> => {
  if (OWN_FILTER.has(part.instrumentType)) return []
  if (part._filter === undefined && !everMovesFilter(written)) return []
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
