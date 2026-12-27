import type { ShowEvent, SongCode, SoundingBar } from '@score/studio'
import type { Rooms } from './room/rooms.js'

type RoomEvent = Extract<ShowEvent, { readonly type: 'answered' | 'lost' }>

/** Works out what a song would start with, and plays nothing. */
export type Preview = {
  /** Look at a version of a song. What was asked before does not matter any more. */
  readonly look: (song: SongCode, version: number) => void
  /** Whether the answer was for this one. */
  readonly takes: (event: RoomEvent) => boolean
}

/** Milliseconds a song has to be read. One that takes longer is not shown. */
const TIME = 4_000

/**
 * Show a song before it is played.
 *
 * Its code runs in a room as it does when it plays, with none of our rights. A song with a mistake shows what it had
 * before, because Play is there to say what is wrong.
 *
 * BOUNDARY — it remembers which room it asked last.
 *
 * @param rooms - Where songs run. The rooms for music have numbers from 0 up, and these go down from -1.
 * @param show - Takes the first bar.
 * @returns The preview.
 */
export const createPreview = (rooms: () => Rooms, show: (bar: SoundingBar) => void): Preview => {
  const state = { room: 0, version: 0 }
  return {
    look: (song, version) => {
      if (state.room < 0) rooms().dismiss(state.room)
      state.room -= 1
      state.version = version
      rooms().ask(state.room, { request: 0, what: { type: 'start', song } }, TIME)
    },
    takes: event => {
      if (event.room >= 0) return false
      if (event.room !== state.room) return true
      rooms().dismiss(event.room)
      const score = event.type === 'answered' && event.answer.problem === undefined ? event.answer.bars[0]?.score : undefined
      if (score !== undefined) show({ score, version: state.version, since: 0 })
      return true
    },
  }
}
