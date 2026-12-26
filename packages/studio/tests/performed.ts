import { createRoom } from '../src/room/index.js'
import type { Answer } from '../src/generated/song-room.js'
import type { Position, RoomRequest, SongCode } from '../src/requests.js'
import { newReader } from './reader.js'

/** What happens to a song while it plays: a bar starts, or the song is changed. */
export type Step = { readonly bar: number } | { readonly code: string }

export type TestRoom = { readonly ask: (what: RoomRequest) => Promise<Answer> }

/** A room of its own, as each version of a song has in the app. */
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

type Playing = { readonly room: TestRoom; readonly position: Position; readonly lines: ReadonlyArray<string> }

const plansIn = ({ bars }: Answer): ReadonlyArray<string> => bars.map(({ plan }) => plan)

const step = async ({ room, position, lines }: Playing, what: Step): Promise<Playing> => {
  if ('bar' in what) {
    const answer = await room.ask({ type: 'bar', bar: what.bar })
    return { room, position: { ...position, now: answer.now ?? '' }, lines: [...lines, ...plansIn(answer)] }
  }
  const next = newRoom()
  const song: SongCode = { ...position.song, code: what.code }
  const answer = await next.ask({ type: 'change', from: position, song })
  return answer.problem === undefined
    ? { room: next, position: { song, now: answer.now ?? '', bars: [] }, lines: [...lines, ...plansIn(answer)] }
    : { room, position, lines }
}

/** Every line the app sends to the engine for a song and what happens to it. */
export const performed = async (song: SongCode, steps: ReadonlyArray<Step>): Promise<ReadonlyArray<string>> => {
  const room = newRoom()
  const answer = await room.ask({ type: 'start', song })
  if (answer.problem !== undefined) throw new Error(answer.problem.message)
  const start: Playing = { room, position: { song, now: answer.now ?? '', bars: [] }, lines: plansIn(answer) }
  return (await steps.reduce(async (before, what) => step(await before, what), Promise.resolve(start))).lines
}

export const importsOf = (code: string): ReadonlyArray<string> => [...code.matchAll(/from '(@score\/[a-z-]+)'/g)].map(([, name = '']) => name)
