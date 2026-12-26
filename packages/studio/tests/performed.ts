import type { Answer } from '../src/generated/song-room.js'
import type { Position, RoomRequest, SongCode } from '../src/requests.js'

/** What happens to a song while it plays: a bar starts, or the song is changed. */
export type Step = { readonly bar: number } | { readonly code: string }

/** A room of its own, as each version of a song has in the app. */
export type TestRoom = { readonly ask: (what: RoomRequest) => Promise<Answer>; readonly close?: () => void }
type NewRoom = () => TestRoom

type Playing = { readonly room: TestRoom; readonly song: SongCode; readonly position: Position; readonly lines: ReadonlyArray<string> }

const plansIn = ({ bars }: Answer): ReadonlyArray<string> => bars.map(({ plan }) => plan)

const step = (newRoom: NewRoom) => async ({ room, song: before, position, lines }: Playing, what: Step): Promise<Playing> => {
  if ('bar' in what) {
    const answer = await room.ask({ type: 'bar', bar: what.bar })
    return { room, song: before, position: { ...position, now: answer.now ?? '', bar: what.bar }, lines: [...lines, ...plansIn(answer)] }
  }
  const next = newRoom()
  const song: SongCode = { ...before, code: what.code }
  const answer = await next.ask({ type: 'change', from: position, song })
  ;(answer.problem === undefined ? room : next).close?.()
  return answer.problem === undefined
    ? { room: next, song, position: { now: answer.now ?? '', bar: position.bar }, lines: [...lines, ...plansIn(answer)] }
    : { room, song: before, position, lines }
}

/** Every line the app sends to the engine for a song and what happens to it. */
export const performedIn = (newRoom: NewRoom) => async (song: SongCode, steps: ReadonlyArray<Step>): Promise<ReadonlyArray<string>> => {
  const room = newRoom()
  const answer = await room.ask({ type: 'start', song })
  if (answer.problem !== undefined) throw new Error(answer.problem.message)
  const start: Playing = { room, song, position: { now: answer.now ?? '', bar: 0 }, lines: plansIn(answer) }
  const end = await steps.reduce(async (before, what) => step(newRoom)(await before, what), Promise.resolve(start))
  end.room.close?.()
  return end.lines
}

export const importsOf = (code: string): ReadonlyArray<string> => [...code.matchAll(/from '(@score\/[a-z-]+)'/g)].map(([, name = '']) => name)
