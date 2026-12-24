import type { AudioComponent } from '@score/core'
import type { TrackComponent, TrackProps } from './types.js'

/**
 * Set the mix of a part from outside. Most songs do not need it: `.vol()`, `.pan()`, `.mute()` and `.solo()` do the same.
 *
 * @param component - The part.
 * @param props - Its options. The part stays as it is without them.
 * @returns A track, for a song.
 *
 * @example
 * ```ts
 * const kick = Kick('x*4')
 * const kickTrack = Track(kick, { volume: 0.9, pan: -0.1 })
 *
 * export default Song({ bpm: 128, tracks: [kickTrack] })
 * ```
 *
 * @see {@link Kick}, {@link Snare}, {@link Synth} — instrument descriptor factories
 * @see {@link Song} — pass the resulting TrackComponent in the `tracks` array
 */
export const Track = (component: AudioComponent, props?: TrackProps): TrackComponent => ({
  _type: 'TrackComponent',
  component,
  ...(props?.volume !== undefined && { volume: props.volume }),
  ...(props?.pan    !== undefined && { pan:    props.pan }),
  ...(props?.mute   !== undefined && { mute:   props.mute }),
  ...(props?.solo   !== undefined && { solo:   props.solo }),
})
