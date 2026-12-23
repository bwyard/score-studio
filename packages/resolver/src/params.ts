import type { EffectPlan, TrackPlan } from '@score/bar-plan'
import type { PartDescriptor } from '@score/dsl'
import { withChance } from './random.js'
import type { SourceTrack } from './tracks.js'

/** Props the resolver has already turned into notes. */
const USED_BY_NOTES: ReadonlySet<string> = new Set(['notes', 'note', 'mode', 'rate', 'accentSteps', 'slideSteps'])

type Params = TrackPlan['params']

const defined = (params: Params): Params =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined))

/** Where the filter is that a synth gets when it has none and has to move it, in Hz. */
const HALF_OPEN = 1000

const movesFilter = ({ _modulations: modulations = [] }: PartDescriptor): boolean => modulations.some(({ param }) => param === 'filter')

/** Also when only `.every()` moves it, so the tone stays the same in the bars between. */
const everMovesFilter = (written: PartDescriptor): boolean => withChance('filter', () =>
  [written, ...(written._every ?? []).map(({ change }) => change(written))].some(movesFilter))

const filterParams = ({ part, written }: SourceTrack): Params => {
  const { instrumentType, props, _filter } = part
  const filter = _filter ?? (instrumentType === 'synth' && props['filter'] === undefined && everMovesFilter(written) ? { frequency: HALF_OPEN } : undefined)
  if (filter === undefined) return {}
  if (instrumentType === 'bass-303') return { cutoff: filter.frequency, resonance: filter.Q ?? props['resonance'] }
  return { filter: { ...(props['filter'] as object | undefined), ...filter } }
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

/** Effects in the order the song lists them, with note lengths turned into seconds. */
export const effectsOf = (part: PartDescriptor, bpm: number): ReadonlyArray<EffectPlan> =>
  (part._effects ?? []).map(({ effectType, props }) => ({ effect: effectType, params: atTempo(defined(props), bpm) }))
