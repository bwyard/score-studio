import type { BarPlan, NotePlan, TrackPlan } from '@score/bar-plan'
import { originOf } from '@score/resolver'
import type { Place, Score, ScoreNote, ScoreTrack } from '../generated/song-room.js'
import type { CodePlaces } from './places.js'

/** A layer has the id of its track in front. */
const trackOf = ({ id }: Pick<TrackPlan, 'id'>): string => id.split('/')[0] ?? id

/** `kick-1` is just kick, and `kick-2` the second one. */
const nameOf = (id: string): string => id.replace(/-(\d+)$/, (_, number: string) => number === '1' ? '' : ` ${number}`)

/** A list as long as this is not read by anybody, so nothing in it has to light up. */
const MOST_PLACES = 16
/** In a bar. The tracks share it. */
const MOST_NOTES = 4096
const MOST_BEATS = 1024
const MOST_TRACKS = 128
const LONGEST_NAME = 200

const placesOf = (note: NotePlan, track: string, places: CodePlaces): ReadonlyArray<Place> => {
  const origin = originOf(note)
  if (origin === undefined) return []
  return 'text' in origin
    ? places.textAt(origin.text, track).map(start => ({ from: start + origin.from, to: start + origin.to }))
    : places.stepAt(origin.list, origin.step, track)
}

const noteIn = (places: CodePlaces, track: string) => (note: NotePlan): ScoreNote => {
  const written = placesOf(note, track, places)
  return { beat: note.beat, ...(written.length === 0 || written.length > MOST_PLACES ? {} : { places: written }) }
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
  return {
    bar: plan.bar,
    bpm: plan.bpm,
    beats: Math.min(plan.beatsPerBar, MOST_BEATS),
    tracks: ids.map((id): ScoreTrack => {
      const layers = heard.filter(track => trackOf(track) === id)
      const nameAt = places.nameAt(id)
      return {
        id,
        name: nameOf(id).slice(0, LONGEST_NAME),
        silent: layers.every(({ muted }) => muted),
        ...(nameAt === undefined ? {} : { nameAt }),
        notes: layers.filter(({ muted }) => !muted).flatMap(({ notes }) => notes).slice(0, most).map(noteIn(places, id)),
      }
    }),
  }
}
