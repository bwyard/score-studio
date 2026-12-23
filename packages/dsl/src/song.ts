import { ScoreError } from '@score/core'
import type { SongProps, SongDefinition, TrackComponent, InstrumentDescriptor } from './types.js'
import type { ChainablePart } from './chain.js'

/** Track types accepted by the `Song()` shorthand positional form. */
type ShorthandTrack = TrackComponent | InstrumentDescriptor | ChainablePart

const OPTIONAL_FIELDS = ['key', 'genre', 'backend', 'xdj', 'theme', 'palette'] as const

const optionalFields = (props: SongProps): Partial<SongDefinition> =>
  Object.fromEntries(OPTIONAL_FIELDS.flatMap(field => props[field] === undefined ? [] : [[field, props[field]]]))

const isSeed = (seed: number): boolean => Number.isSafeInteger(seed) && seed >= 0

/**
 * Pick a seed: a number from 1 to 999999, short enough to read out or write down.
 *
 * BOUNDARY — not a pure function. Everything after it is.
 *
 * @returns A new seed.
 *
 * @example
 * ```ts
 * newSeed() // → 482913
 * ```
 */
export const newSeed = (): number => 1 + Math.floor(Math.random() * 999_999)

/**
 * Define a complete song — the top-level DSL entry point.
 * Returns a {@link SongDefinition} that the engine renders to audio.
 *
 * Validates that `bpm` is positive and that at least one track is provided.
 * All other fields are optional — `arrangement` defaults to an empty array
 * (the engine loops all tracks indefinitely).
 *
 * **Two call forms:**
 * ```ts
 * // Object form — full control over all props
 * export default Song({ bpm: 128, key: 'Am', tracks: [kick, snare] })
 *
 * // Shorthand form — bpm + tracks as positional args (live coding)
 * export default Song(128, [kick, snare, hihat, bass])
 * ```
 *
 * @param propsOrBpm - Either a full {@link SongProps} object, or a BPM number for the shorthand form.
 * @param shorthandTracks - When `propsOrBpm` is a number, the tracks array for the shorthand form.
 * @returns A validated {@link SongDefinition}.
 * @throws `ScoreError` if `bpm` is missing or non-positive.
 * @throws `ScoreError` if `tracks` is empty.
 * @throws `ScoreError` if `seed` is not a whole number of 0 or more.
 *
 * @example
 * ```ts
 * export default Song({
 *   bpm: 128,
 *   key: 'Am',
 *   tracks: [kick, snare, hihat, bass],
 *   arrangement: [Intro(4, [kick]), Drop(16, [kick, snare, hihat, bass])],
 * })
 * ```
 *
 * @see {@link Kick}, {@link Snare}, {@link HiHat}, {@link Synth} — instrument factories
 * @see {@link Track} — wrap an instrument with mix settings before passing to tracks
 * @see {@link Intro}, {@link Drop}, {@link Outro} — section factories for arrangement
 */
export const Song = (
  propsOrBpm: SongProps | number,
  shorthandTracks?: ReadonlyArray<ShorthandTrack>,
): SongDefinition => {
  const props: SongProps = typeof propsOrBpm === 'number'
    ? { bpm: propsOrBpm, tracks: (shorthandTracks ?? []) as ReadonlyArray<TrackComponent | InstrumentDescriptor> }
    : propsOrBpm
  if (!props.bpm || props.bpm <= 0) {
    throw ScoreError('Song bpm must be a positive number', {
      received: props.bpm,
      fix: 'Provide a positive bpm — e.g. Song({ bpm: 140, tracks: [...] })',
      docs: 'https://score.dev/docs/dsl/song',
    })
  }
  if (props.tracks.length === 0) {
    throw ScoreError('Song requires at least one track', {
      received: props.tracks,
      fix: 'Provide an array of tracks — e.g. Song({ bpm: 140, tracks: [kick] })',
      docs: 'https://score.dev/docs/dsl/song',
    })
  }
  if (props.seed !== undefined && !isSeed(props.seed)) {
    throw ScoreError('Song seed must be a whole number of 0 or more', {
      received: props.seed,
      fix: 'Provide a whole number — e.g. Song({ bpm: 140, seed: 42, tracks: [...] }) — or leave it out',
      docs: 'https://score.dev/docs/dsl/song',
    })
  }
  return {
    _type: 'SongDefinition',
    bpm: props.bpm,
    tracks: props.tracks,
    arrangement: props.arrangement ?? [],
    // Whoever plays the song shows the seed, so a version can be heard again.
    ...(props.seed === undefined ? { seed: newSeed(), autoSeed: true } : { seed: props.seed }),
    ...optionalFields(props),
  }
}
