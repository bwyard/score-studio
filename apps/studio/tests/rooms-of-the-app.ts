import type { Answer } from '@score/studio'
import type { TestRoom } from '../../../packages/studio/tests/performed.ts'
import { createRooms } from '../src/room/rooms.js'
import type { RoomEvent, Rooms } from '../src/room/rooms.js'

/** The real rooms: a frame without an address, with a worker for each version of a song. */
export const openRooms = (tell: (event: RoomEvent) => void): { readonly rooms: Rooms; readonly close: () => void } => {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.src = '/room.html'
  const rooms = createRooms(frame, tell)
  document.body.append(frame)
  return { rooms, close: () => { rooms.close(); frame.remove() } }
}

/** Rooms to play in, one for each version. */
export const roomMaker = (): { readonly newRoom: () => TestRoom; readonly close: () => void } => {
  const state = { count: 0 }
  const waiting = new Map<number, (answer: Answer | Error) => void>()
  const { rooms, close } = openRooms(event => {
    if (event.type === 'answered') waiting.get(event.answer.request)?.(event.answer)
    else waiting.get(event.request ?? -1)?.(new Error('The room did not answer.'))
  })
  return {
    close,
    newRoom: () => {
      const room = state.count++
      return {
        close: () => { rooms.dismiss(room) },
        ask: what => new Promise((done, fail) => {
          const request = state.count++
          waiting.set(request, answer => { if (answer instanceof Error) fail(answer); else done(answer) })
          rooms.ask(room, { request, what }, 10_000)
        }),
      }
    },
  }
}
