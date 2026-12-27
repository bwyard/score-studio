import type { Place, Score, ScoreNote, ScoreTrack } from './generated/song-room.js'

/** A bar that is heard, and when it started, in milliseconds. */
export type SoundingBar = { readonly score: Score; readonly version: number; readonly since: number }

/** A place in the code that lights up, and the sort of sound it makes. */
export type LitPlace = Place & { readonly family: ScoreTrack['family'] }

/** What lights up, and in which version of the code. */
export type Lights = {
  readonly places: ReadonlyArray<LitPlace>
  /** The beats of the steps that are hit, for each track that hits one. */
  readonly steps: ReadonlyArray<{ readonly track: string; readonly beats: ReadonlyArray<number> }>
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

/** A track that is muted has its notes here as well, but nobody hears them. */
const litTracks = ({ score }: SoundingBar, isLit: IsLit): ReadonlyArray<ScoreTrack> =>
  score.tracks.filter(({ silent }) => !silent).map(track => ({ ...track, notes: track.notes.filter(isLit) })).filter(({ notes }) => notes.length > 0)

/** A note that was not written anywhere lights up the name of its track. */
const placesIn = (tracks: ReadonlyArray<ScoreTrack>): ReadonlyArray<LitPlace> =>
  eachOnce(tracks.flatMap(({ nameAt, family, notes }) => notes.flatMap(({ places }) => (places ?? (nameAt === undefined ? [] : [nameAt])).map(({ from, to }) => ({ from, to, family })))))

const samePlace = (a: Place) => (b: Place): boolean => a.from === b.from && a.to === b.to
const eachOnce = (places: ReadonlyArray<LitPlace>): ReadonlyArray<LitPlace> => places.filter((place, i) => places.findIndex(samePlace(place)) === i)

const beatsOf = (tracks: ReadonlyArray<ScoreTrack>): ReadonlyArray<number> => [...new Set(tracks.flatMap(({ notes }) => notes.map(({ beat }) => beat)))]

/** The steps of the bar before that the row of the new bar has as well. */
const alsoIn = ({ score }: SoundingBar, before: ReadonlyArray<ScoreTrack>): ReadonlyArray<ScoreTrack> => before
  .map(track => {
    const beats = beatsOf(score.tracks.filter(({ id, silent }) => id === track.id && !silent))
    return { ...track, notes: track.notes.filter(({ beat }) => beats.includes(beat)) }
  })
  .filter(({ notes }) => notes.length > 0)

const NONE: Lights = { places: [], steps: [] }

/**
 * What to light up now.
 *
 * @param bars - The bar that is heard, and the one before it, whose last steps may still be lit.
 * @param now - The time, in milliseconds.
 * @param isCalm - Light everything a bar plays in the code for as long as the bar, so that it changes only once in a bar.
 * @returns The lights. A step is there once, also when it plays a chord.
 */
export const lightsAt = (bars: { readonly bar?: SoundingBar; readonly before?: SoundingBar }, now: number, isCalm: boolean): Lights => {
  const { bar, before } = bars
  if (bar === undefined) return NONE
  // The rows of the tracks then stay as they are.
  if (isCalm) return { places: placesIn(litTracks(bar, () => true)), steps: [] }
  const isGlowing = (sounding: SoundingBar): IsLit => ({ beat }) => {
    const age = now - sounding.since - msOf(beat, sounding.score)
    return age >= 0 && age < GLOW
  }
  const own = litTracks(bar, isGlowing(bar))
  // The places of another version are not the places of this one.
  const rest = before === undefined || before.version !== bar.version ? [] : litTracks(before, isGlowing(before))
  const lit = [...own, ...alsoIn(bar, rest)]
  const steps = [...new Set(lit.map(({ id }) => id))].map(id => ({ track: id, beats: beatsOf(lit.filter(track => track.id === id)) }))
  return { places: placesIn([...own, ...rest]), steps }
}
