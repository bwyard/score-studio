import type { TrackPlan } from '@score/bar-plan'
import { followed } from './names.js'
import type { SourceTrack } from './tracks.js'

/** How a track makes room for others, if it does. */
export const duckOf = ({ part }: SourceTrack, tracks: ReadonlyArray<SourceTrack>): Pick<TrackPlan, 'duck'> => {
  if (part._sidechain === undefined) return {}
  const { source, amount, attack, release, mode } = part._sidechain
  const sources = followed(source, tracks)
  return sources.length === 0 ? {} : { duck: { sources, amount, attack, release, rises: mode === 'reverse' } }
}
