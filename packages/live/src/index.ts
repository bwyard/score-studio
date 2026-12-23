import type { BarPlan } from '@score/bar-plan'
import type { SongDefinition } from '@score/dsl'
import { resolveBar, startsAfter } from '@score/resolver'
import type { Starts } from '@score/resolver'

/** Bars kept ready after the one playing. */
export const BARS_AHEAD = 2

/** A song that is playing and can change at any time. */
export type LiveSession = {
  /** The song, with the seed it is playing. */
  readonly song: SongDefinition
  /** The seed written in the song, if there is one. */
  readonly writtenSeed: number | undefined
  /** Where the swells and fade-ins count from that were added while it played. */
  readonly starts: Starts
  /** The bar playing now. */
  readonly bar: number
  /** The first bar that has not been sent to the engine. */
  readonly nextUnsent: number
}

/** The session after an event, and the bars to send to the engine because of it. */
export type LiveUpdate = {
  readonly session: LiveSession
  readonly plans: ReadonlyArray<BarPlan>
}

type Playing = Omit<LiveSession, 'nextUnsent'>

const sendFrom = (playing: Playing, first: number): LiveUpdate => {
  const end = playing.bar + BARS_AHEAD + 1
  const plans = Array.from({ length: Math.max(0, end - first) }, (_, i) => resolveBar(playing.song, first + i, playing.starts))
  return { session: { ...playing, nextUnsent: Math.max(first, end) }, plans }
}

/**
 * The seed a song chose itself.
 *
 * @param song - The song to look at.
 * @returns Its seed, or `undefined` when it was picked for the song.
 */
export const writtenSeed = ({ seed, autoSeed }: SongDefinition): number | undefined => autoSeed === true ? undefined : seed

/**
 * Start a song at bar 0.
 *
 * @param song - The song to play.
 * @param seed - Plays this seed instead of the song's own, to hear an earlier version again.
 * @returns The session and the first bars to send.
 * @throws When one of those bars cannot be worked out.
 *
 * @example
 * ```ts
 * const { session, plans } = startLive(song)
 * plans.map(plan => plan.bar) // → [0, 1, 2]
 * ```
 */
export const startLive = (song: SongDefinition, seed: number = song.seed): LiveUpdate =>
  sendFrom({ song: { ...song, seed }, writtenSeed: writtenSeed(song), starts: {}, bar: 0 }, 0)

/**
 * Tell the session that the engine has started a bar.
 *
 * @param session - The session so far.
 * @param bar     - The bar that started.
 * @returns The next session and any bars to send.
 * @throws When a bar cannot be worked out. The session passed in is still good.
 *
 * @example
 * ```ts
 * barStarted(session, 1).plans.map(plan => plan.bar) // → [3]
 * ```
 */
export const barStarted = (session: LiveSession, bar: number): LiveUpdate =>
  sendFrom({ ...session, bar }, Math.max(session.nextUnsent, bar))

/**
 * The seed an edit will play: the one playing now, unless the edit writes a different one.
 *
 * @param session - The session so far.
 * @param edit    - The new version of the song.
 * @returns The seed.
 */
export const seedAfterEdit = (session: LiveSession, edit: SongDefinition): number => {
  const written = writtenSeed(edit)
  return written === undefined || written === session.writtenSeed ? session.song.seed : written
}

/**
 * Change the song. The edit is heard from the next bar line.
 *
 * The seed stays as it is, so an edit does not change the parts that use chance. Only writing a
 * different seed in the song changes it. A swell or fade-in that is new starts where the edit does.
 *
 * @param session - The session so far.
 * @param edit    - The new version of the song.
 * @param seed    - Plays this seed instead.
 * @returns The next session and the bars to send again.
 * @throws When the edit cannot be played. The session passed in is still good.
 *
 * @example
 * ```ts
 * songEdited(session, edit).plans.map(plan => plan.bar) // → [1, 2]
 * ```
 */
export const songEdited = (
  session: LiveSession,
  edit: SongDefinition,
  seed: number = seedAfterEdit(session, edit),
): LiveUpdate =>
  sendFrom({
    song: { ...edit, seed }, writtenSeed: writtenSeed(edit), bar: session.bar, starts: startsAfter(session, edit, session.bar + 1),
  }, session.bar + 1)

/**
 * Play the same song with other chances, from the next bar line.
 *
 * @param session - The session so far.
 * @param seed    - The new seed.
 * @returns The next session and the bars to send again.
 * @throws When a bar cannot be worked out. The session passed in is still good.
 *
 * @example
 * ```ts
 * seedChanged(session, 482913).session.song.seed // → 482913
 * ```
 */
export const seedChanged = (session: LiveSession, seed: number): LiveUpdate =>
  sendFrom({ ...session, song: { ...session.song, seed } }, session.bar + 1)
