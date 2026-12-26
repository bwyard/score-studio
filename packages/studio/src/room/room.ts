import type { BarPlan } from '@score/bar-plan'
import { createLoader, isModule, perform, problemOf, readCode, resume, withFilesFrom } from '@score/perform'
import type { Continuation, News, Performance, Problem, Stage } from '@score/perform'
import type { Answer, ReadyBar } from '../generated/song-room.js'
import type { Asked, RoomRequest, SongCode } from '../requests.js'
import { findPlaces } from './places.js'
import type { CodePlaces } from './places.js'
import { scoreOf } from './score.js'

/** What the room needs from outside. */
export type RoomTools = {
  /** Runs the text of a song and gives what it exports. */
  readonly read: (code: string) => Promise<unknown>
  readonly post: (answer: Answer) => void
  /** Finds the line of the song that an error is about. */
  readonly explain?: (error: unknown) => Problem
}

/** The version that is playing, and where everything is in its code. */
type Version = { readonly song: SongCode; readonly places?: CodePlaces }

/** What one request brought about. */
type Collected = { readonly plans: ReadonlyArray<ReadyBar>; readonly news: ReadonlyArray<News> }

const NOTHING: Collected = { plans: [], news: [] }

const idsOf = ({ tracks }: BarPlan): ReadonlyArray<string> =>
  [...new Set(tracks.filter(({ instrument }) => instrument !== 'bus').map(({ id }) => id.split('/')[0] ?? id))]

/** A mistake in what is only shown must not stop a song. */
const placesOf = ({ code }: SongCode, plan: BarPlan): CodePlaces => {
  try {
    return findPlaces(code, isModule(readCode(code)), idsOf(plan))
  } catch {
    return { textAt: () => [], stepAt: () => [], nameAt: () => undefined }
  }
}

const problemIn = (news: ReadonlyArray<News>): Problem | undefined =>
  news.flatMap(one => one.kind === 'refused' || one.kind === 'stuck' ? [one.problem] : [])[0]

const answerFrom = (request: number, { plans, news }: Collected, performance: Performance | undefined): Answer => {
  const problem = problemIn(news)
  const from = news.flatMap(one => one.kind === 'edited' ? [one.bar] : [])[0]
  return {
    type: 'answer',
    request,
    bars: plans,
    unheard: news.flatMap(one => one.kind === 'unheard' ? one.lines : []),
    ...(performance === undefined ? {} : { now: JSON.stringify(performance.now()) }),
    ...(from === undefined ? {} : { from }),
    ...(problem === undefined ? {} : { problem }),
  }
}

/**
 * Make the room where a song's code runs. It takes one request at a time, in order, and answers each once.
 *
 * It has the same performance as the command line, so the same song and edits give the engine the same lines.
 *
 * BOUNDARY — it remembers the performance.
 *
 * @param tools - How to run code and where the answers go.
 * @returns A function that takes requests.
 */
export const createRoom = ({ read, post, explain = problemOf }: RoomTools): ((asked: Asked) => void) => {
  const state: { version: Version; collected: Collected; performance?: Performance; before: Promise<void> } =
    { version: { song: { code: '' } }, collected: NOTHING, before: Promise.resolve() }

  const show = (plan: BarPlan): ReadyBar => {
    const { song, places = placesOf(song, plan) } = state.version
    state.version = { song, places }
    const { folder } = song
    return { plan: JSON.stringify(folder === undefined ? plan : withFilesFrom(folder)(plan)), score: scoreOf(plan, places) }
  }

  const stage: Stage = {
    load: createLoader(() => read(state.version.song.code)),
    send: plan => { state.collected = { ...state.collected, plans: [...state.collected.plans, show(plan)] } },
    finish: () => undefined,
    tell: news => { state.collected = { ...state.collected, news: [...state.collected.news, news] } },
    bars: Infinity,
    explain,
  }

  const goOn = async (from: Extract<RoomRequest, { readonly type: 'resume' }>['from']): Promise<Performance> => {
    state.version = { song: from.song }
    const performance = await resume(stage, JSON.parse(from.now) as Continuation)
    from.bars.forEach(performance.bar)
    return performance
  }

  const run: { readonly [Type in RoomRequest['type']]: (what: Extract<RoomRequest, { readonly type: Type }>) => Promise<void> } = {
    start: async ({ song }) => {
      state.version = { song }
      state.performance = await perform(stage)
    },
    resume: async ({ from }) => { state.performance = await goOn(from) },
    change: async ({ from, song }) => {
      const performance = await goOn(from)
      state.version = { song }
      await performance.edited()
      state.performance = performance
    },
    bar: ({ bar }) => {
      state.performance?.bar(bar)
      return Promise.resolve()
    },
  }

  const take = async ({ request, what }: Asked): Promise<void> => {
    state.collected = NOTHING
    try {
      await (run[what.type] as (what: RoomRequest) => Promise<void>)(what)
      post(answerFrom(request, state.collected, state.performance))
    } catch (error) {
      post({ type: 'answer', request, bars: [], unheard: [], problem: explain(error) })
    }
  }

  return asked => { state.before = state.before.then(() => take(asked)) }
}
