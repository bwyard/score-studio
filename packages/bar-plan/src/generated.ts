// Generated from schema/bar-plan.schema.json by `pnpm generate`. Do not edit.

/**
 * Everything the engine needs to play one bar of a song. Plain data, no functions.
 */
export type BarPlan = {
/**
 * Format version. The engine refuses versions it does not know.
 */
  readonly version: number
/**
 * Bar number, counted from 0 at the start of the song.
 */
  readonly bar: number
  readonly bpm: number
  readonly beatsPerBar: number
/**
 * Song seed. All noise and variation in the engine derives from it.
 */
  readonly seed: number
  readonly tracks: ReadonlyArray<TrackPlan>
}
/**
 * One instrument for one bar.
 */
export type TrackPlan = {
/**
 * Stays the same between bars and between edits, so a sounding note carries across both.
 */
  readonly id: string
  readonly instrument: string
/**
 * True when mute, solo, the arrangement or the bar range silences this track.
 */
  readonly muted: boolean
/**
 * Track volume. Absent means the instrument's own default.
 */
  readonly gain?: number
/**
 * -1 is left, 1 is right. Absent means centre.
 */
  readonly pan?: number
/**
 * A hit on one track in the group cuts off the others.
 */
  readonly chokeGroup?: string
  readonly fade?: Fade
/**
 * Instrument settings, passed through as the song wrote them.
 */
  readonly params: {
  readonly [k: string]: unknown
}
/**
 * Effects in the order the sound passes through them.
 */
  readonly effects: ReadonlyArray<EffectPlan>
  readonly notes: ReadonlyArray<NotePlan>
}
/**
 * Straight-line level change across the bar, on top of the track gain.
 */
export type Fade = {
  readonly from: number
  readonly to: number
}
/**
 * One effect and its settings.
 */
export type EffectPlan = {
  readonly effect: string
  readonly params: {
  readonly [k: string]: unknown
}
}
/**
 * One hit or note.
 */
export type NotePlan = {
/**
 * Start, in beats from the start of the bar. Swing and jitter are already included.
 */
  readonly beat: number
/**
 * Pitch in Hz. Absent for drums, and when the instrument should use its own default.
 */
  readonly frequency?: number
/**
 * Time until release. Absent when the sound rings out by itself.
 */
  readonly seconds?: number
/**
 * Play this note harder.
 */
  readonly accent?: boolean
/**
 * Hold this note and glide into the next one on the track.
 */
  readonly slide?: boolean
}
