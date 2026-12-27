import { createRoom } from '../src/room/index.js'
import type { Answer } from '../src/generated/song-room.js'
import { newReader } from './reader.js'
import type { TestRoom } from './performed.js'

/** A room without a browser. */
export const newRoom = (): TestRoom => {
  const { read, explain } = newReader()
  const state: { count: number; waiting: ReadonlyMap<number, (answer: Answer) => void> } = { count: 0, waiting: new Map() }
  const ask = createRoom({ read, explain, post: answer => { state.waiting.get(answer.request)?.(answer) } })
  return {
    ask: what => new Promise(done => {
      state.count += 1
      state.waiting = new Map([...state.waiting, [state.count, done]])
      ask({ request: state.count, what })
    }),
  }
}
