import type { BarPlan, NotePlan, TrackPlan } from '@score/bar-plan'
import { familyOf } from '@score/instruments'
import { originOf } from '@score/resolver'
import type { Place, Score, ScoreNote, ScoreTrack } from '../generated/song-room.js'
import { MOST_NOTES, MOST_PLACES } from '../limits.js'
import type { CodePlaces } from './places.js'

/** A layer has the id of its track in front. */
const trackOf = ({ id }: Pick<TrackPlan, 'id'>): string => id.split('/')[0] ?? id

/** `kick-1` is just kick, and `kick-2` the second one. */
const nameOf = (id: string): string => id.replace(/-(\d+)$/, (_, number: string) => number === '1' ? '' : ` ${number}`)

/** A list as long as this is not read by anybody, so nothing in it has to light up. */
const MOST_FOR_NOTE = 16
const MOST_BEATS = 1024
const LAST_BEAT = 2048
const MOST_TRACKS = 128
const LONGEST_NAME = 200
const LONGEST_NOTE = 100_000
const LOUDEST = 1000

/** A long id, cut. Its number among the tracks keeps it apart from others that start the same. */
const shortId = (id: string, index: number): string =>
  id.length <= LONGEST_NAME ? id : `${id.slice(0, LONGEST_NAME - 5)}…${String(index)}`

const placesOf = (note: NotePlan, track: string, places: CodePlaces): ReadonlyArray<Place> => {
  const origin = originOf(note)
  if (origin === undefined) return []
  return 'text' in origin
    ? places.textAt(origin.text, track).map(start => ({ from: start + origin.from, to: start + origin.to }))
    : places.stepAt(origin.list, origin.step, track)
}

/** An accent has no number of its own, because each instrument does it in its own way. */
const ACCENT = 1.25

const lookOf = ({ beat, seconds, level = 1, accent = false }: NotePlan, bpm: number): ScoreNote => {
  const loud = Math.min(accent ? level * ACCENT : level, LOUDEST)
  return {
    beat: Math.min(beat, LAST_BEAT),
    ...(seconds === undefined ? {} : { length: Math.min(seconds * bpm / 60, LONGEST_NOTE) }),
    ...(loud === 1 ? {} : { level: loud }),
  }
}

const noteIn = (places: CodePlaces, bpm: number, most: number) => (track: string) => (note: NotePlan): ScoreNote => {
  const written = placesOf(note, track, places)
  return { ...lookOf(note, bpm), ...(written.length === 0 || written.length > most ? {} : { places: written }) }
}

/**
 * Take what a window shows out of a bar: each track once, with when it plays and what was written for it.
 *
 * @param plan - A bar as `resolveBar` gave it, because its notes remember where they come from.
 * @param places - Where everything is in the code.
 * @returns The bar to show.
 */
export const scoreOf = (plan: BarPlan, places: CodePlaces): Score => {
  const heard = plan.tracks.filter(({ instrument }) => instrument !== 'bus')
  const ids = [...new Set(heard.map(trackOf))].slice(0, MOST_TRACKS)
  const most = Math.floor(MOST_NOTES / Math.max(1, ids.length))
  const parts = ids.map(id => {
    const layers = heard.filter(track => trackOf(track) === id)
    const loud = layers.filter(({ muted }) => !muted)
    return { id, family: familyOf(layers[0]?.instrument ?? ''), silent: loud.length === 0, notes: (loud.length === 0 ? layers : loud).flatMap(({ notes }) => notes).slice(0, most) }
  })
  const count = parts.reduce((sum, { notes }) => sum + notes.length, 0)
  const mostForNote = Math.min(MOST_FOR_NOTE, Math.floor(MOST_PLACES / Math.max(1, count)))
  const show = noteIn(places, plan.bpm, mostForNote)
  return {
    bar: plan.bar,
    bpm: plan.bpm,
    beats: Math.min(plan.beatsPerBar, MOST_BEATS),
    tracks: parts.map(({ id, family, silent, notes }, index): ScoreTrack => {
      const nameAt = places.nameAt(id)
      return {
        id: shortId(id, index),
        name: nameOf(id).slice(0, LONGEST_NAME),
        family,
        silent,
        ...(nameAt === undefined ? {} : { nameAt }),
        notes: notes.map(show(id)),
      }
    }),
  }
}
