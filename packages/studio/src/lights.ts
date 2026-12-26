import type { Place, Score, ScoreNote } from './generated/song-room.js'

/** A bar that is heard, and when it started, in milliseconds. */
export type SoundingBar = { readonly score: Score; readonly version: number; readonly since: number }

/** What lights up, and in which version of the code. */
export type Lights = {
  readonly places: ReadonlyArray<Place>
  /** Ids of the tracks that sound. */
  readonly tracks: ReadonlyArray<string>
}

/**
 * How long a step stays lit, in milliseconds. A step that is hit again before this is over just stays lit. So nothing
 * goes on and off more than three times in a second, however fast the music is.
 */
export const GLOW = 340

const MS_PER_MINUTE = 60_000

const msOf = (beats: number, { bpm }: Score): number => beats * MS_PER_MINUTE / bpm

/**
 * Where in its bar the music is.
 *
 * @param bar - The bar that is heard.
 * @param now - The time, in milliseconds.
 * @returns Beats from the bar line. It waits at the end when the next bar is not there yet.
 */
export const beatAt = ({ score, since }: SoundingBar, now: number): number =>
  Math.min(Math.max(0, (now - since) * score.bpm / MS_PER_MINUTE), score.beats)

type IsLit = (note: ScoreNote) => boolean

const lightsIn = ({ score }: SoundingBar, isLit: IsLit): Lights => {
  const lit = score.tracks.map(({ id, nameAt, notes }) => ({ id, nameAt, notes: notes.filter(isLit) })).filter(({ notes }) => notes.length > 0)
  return {
    tracks: lit.map(({ id }) => id),
    // A note that was not written anywhere lights up the name of its track.
    places: lit.flatMap(({ nameAt, notes }) => notes.flatMap(({ places }) => places ?? (nameAt === undefined ? [] : [nameAt]))),
  }
}

const samePlace = (a: Place) => (b: Place): boolean => a.from === b.from && a.to === b.to
const eachOnce = (places: ReadonlyArray<Place>): ReadonlyArray<Place> => places.filter((place, i) => places.findIndex(samePlace(place)) === i)

const NONE: Lights = { places: [], tracks: [] }

/**
 * What to light up now.
 *
 * @param bars - The bar that is heard, and the one before it, whose last steps may still be lit.
 * @param now - The time, in milliseconds.
 * @param isCalm - Light everything a bar plays for as long as the bar, so that it changes only once in a bar.
 * @returns The lights. A step is there once, also when it plays a chord.
 */
export const lightsAt = (bars: { readonly bar?: SoundingBar; readonly before?: SoundingBar }, now: number, isCalm: boolean): Lights => {
  const { bar, before } = bars
  if (bar === undefined) return NONE
  if (isCalm) {
    const all = lightsIn(bar, () => true)
    return { ...all, places: eachOnce(all.places) }
  }
  const isGlowing = (sounding: SoundingBar): IsLit => ({ beat }) => {
    const age = now - sounding.since - msOf(beat, sounding.score)
    return age >= 0 && age < GLOW
  }
  const own = lightsIn(bar, isGlowing(bar))
  // The places of another version are not the places of this one.
  const rest = before === undefined || before.version !== bar.version ? NONE : lightsIn(before, isGlowing(before))
  return { places: eachOnce([...own.places, ...rest.places]), tracks: [...new Set([...own.tracks, ...rest.tracks])] }
}
