import type { EffectPlan, TrackPlan } from '@score/bar-plan'
import type { PartDescriptor } from '@score/dsl'
import type { SourceTrack } from './tracks.js'

/** Props the resolver has already turned into notes. */
const USED_BY_NOTES: ReadonlySet<string> = new Set(['notes', 'note', 'mode', 'rate', 'accentSteps', 'slideSteps'])

type Params = TrackPlan['params']

const defined = (params: Params): Params =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined))

const filterParams = ({ instrumentType, props, _filter: filter }: PartDescriptor): Params => {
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
    ...filterParams(part),
    tone: part._tone ?? part.props['tone'],
    glide: part._glide ?? part.props['glide'],
  })
}

/** Effects in the order the song lists them. */
export const effectsOf = (part: PartDescriptor): ReadonlyArray<EffectPlan> =>
  (part._effects ?? []).map(({ effectType, props }) => ({ effect: effectType, params: defined(props) }))
