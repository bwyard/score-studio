import type { BarPlan } from '@score/bar-plan'
import { newSeed } from '@score/dsl'
import type { SongDefinition } from '@score/dsl'
import { barStarted, beforeEdit, seedAfterEdit, seedChanged, songEdited, songReplaced, startLive, writtenSeed } from '@score/live'
import type { LiveSession, LiveUpdate } from '@score/live'
import { unheard } from '@score/resolver'
import { inWords } from './news.js'
import type { News } from './news.js'
import { problemOf } from './reason.js'
import type { Problem } from './reason.js'

/** A song that was read with a seed, and whether it used chance while it was being read. */
export type Loaded = { readonly song: SongDefinition; readonly usedChance: boolean }

/** What a performance needs from outside. */
export type Stage = {
  /** Read the song again, with `Math.random` following `seed`. */
  readonly load: (seed: number) => Promise<Loaded>
  readonly send: (plan: BarPlan) => void
  /** Called once, when every bar has been sent for good. */
  readonly finish: () => void
  readonly tell: (news: News) => void
  readonly bars: number
  /** Finds the line of the song that an error is about. Without it, only errors that say their line have one. */
  readonly explain?: (error: unknown) => Problem
}

/** Everything that has to be known, besides the song, to go on with a performance somewhere else. Plain data. */
export type Continuation = Omit<LiveSession, 'song' | 'writtenSeed'> & {
  readonly seed: number
  /** The swells and fade-ins of the song, for an edit. */
  readonly rises: ReadonlyArray<string>
  readonly writtenSeed?: number
  readonly usedChance: boolean
}

/** A song being played, and everything that can happen to it. */
export type Performance = {
  /** The engine started a bar. */
  readonly bar: (bar: number) => void
  /** The song was changed. */
  readonly edited: () => Promise<void>
  /** Somebody wants other chances: a seed, or `new` for any other. */
  readonly reseeded: (seed: number | 'new') => Promise<void>
  /** Where it is now, to {@link resume} it. */
  readonly now: () => Continuation
}

/** Read a song with the seed it will play. A song that writes its own is only known once it has been read. */
const loadFor = async (
  load: Stage['load'], seed: number, choose: (song: SongDefinition) => number,
): Promise<Loaded & { readonly seed: number }> => {
  const loaded = await load(seed)
  const chosen = choose(loaded.song)
  return { ...(chosen !== seed && loaded.usedChance ? await load(chosen) : loaded), seed: chosen }
}

/**
 * Read a song for the first time, and settle which seed it plays.
 *
 * @param load - Reads the song with a seed.
 * @param seed - A seed, `new` for a fresh one, or nothing for the song's own.
 * @returns The song and its seed.
 * @throws When the song cannot be read.
 */
export const openSong = (load: Stage['load'], seed?: number | 'new'): Promise<Loaded & { readonly seed: number }> => {
  const asked = seed === 'new' ? newSeed() : seed
  const fresh = asked ?? newSeed()
  return loadFor(load, fresh, song => asked ?? writtenSeed(song) ?? fresh)
}

type Change = { readonly update: () => LiveUpdate; readonly usedChance: boolean; readonly news: (bar: number) => News }

type Playing = Performance & {
  readonly begin: (first: LiveUpdate, news: News) => void
}

const playing = (stage: Stage, session: LiveSession, usedChance: boolean): Playing => {
  const { explain = problemOf } = stage
  // BOUNDARY: what is playing now.
  const state: { session: LiveSession; usedChance: boolean; problem?: string; latest: number; finished: boolean; told: ReadonlySet<string> } =
    { session, usedChance, latest: 0, finished: false, told: new Set() }

  const send = ({ session: next, plans }: LiveUpdate): void => {
    state.session = next
    if (!state.finished) plans.filter(({ bar }) => bar < stage.bars).forEach(stage.send)
  }

  const finishAfter = (bar: number): void => {
    // Bars can change until they start, so the end is only settled once the last one is playing.
    if (state.finished || bar < stage.bars - 1) return
    state.finished = true
    stage.finish()
  }

  /** Each problem is told once, until something works again. */
  const complain = (news: News): void => {
    const problem = inWords(news).join('\n')
    if (problem !== state.problem) stage.tell(news)
    state.problem = problem
  }

  const tellUnheard = (): void => {
    const lines = unheard(state.session.song).filter(line => !state.told.has(line))
    if (lines.length > 0) stage.tell({ kind: 'unheard', lines })
    state.told = new Set([...state.told, ...lines])
  }

  const change = async (kind: 'edit' | 'seed', make: () => Promise<Change>): Promise<void> => {
    state.latest += 1
    const request = state.latest
    try {
      const { update, usedChance: chance, news } = await make()
      if (request !== state.latest) return
      send(update())
      state.usedChance = chance
      delete state.problem
      stage.tell(news(state.session.bar + 1))
      tellUnheard()
    } catch (error) {
      if (request === state.latest) complain({ kind: 'refused', change: kind, problem: explain(error) })
    }
  }

  return {
    begin: (first, news) => {
      send(first)
      stage.tell(news)
      tellUnheard()
      finishAfter(state.session.bar)
    },

    now: () => {
      const { writtenSeed: written, ...before } = beforeEdit(state.session)
      return { ...before, nextUnsent: state.session.nextUnsent, usedChance: state.usedChance, ...(written === undefined ? {} : { writtenSeed: written }) }
    },

    bar: bar => {
      try {
        send(barStarted(state.session, bar))
      } catch (error) {
        state.session = { ...state.session, bar }
        complain({ kind: 'stuck', problem: explain(error) })
      }
      finishAfter(bar)
    },

    edited: () => change('edit', async () => {
      const before = state.session.song.seed
      const edit = await loadFor(stage.load, before, song => seedAfterEdit(beforeEdit(state.session), song))
      return {
        update: () => songEdited(state.session, edit.song, edit.seed),
        usedChance: edit.usedChance,
        news: bar => ({ kind: 'edited', bar, ...(edit.seed === before ? {} : { seed: edit.seed }) }),
      }
    }),

    reseeded: seed => change('seed', async () => {
      const next = seed === 'new' ? newSeed() : seed
      const edit = state.usedChance ? await stage.load(next) : undefined
      return {
        update: () => edit === undefined ? seedChanged(state.session, next) : songEdited(state.session, edit.song, next),
        usedChance: state.usedChance,
        news: bar => ({ kind: 'reseeded', bar, seed: next }),
      }
    }),
  }
}

/**
 * Start playing a song that can change at any time.
 *
 * A change that fails is explained, and the song goes on as it was. Each problem is told once.
 *
 * @param stage - Where the song comes from and where the bars go.
 * @param seed  - A seed, `new` for a fresh one, or nothing for the song's own.
 * @returns The performance.
 * @throws When the song cannot be played at all.
 */
export const perform = async (stage: Stage, seed?: number | 'new'): Promise<Performance> => {
  const loaded = await openSong(stage.load, seed)
  const first = startLive(loaded.song, loaded.seed)
  const { begin, ...performance } = playing(stage, first.session, loaded.usedChance)
  begin(first, { kind: 'playing', bpm: loaded.song.bpm, seed: loaded.seed })
  return performance
}

/**
 * Go on with a performance somewhere else, with a new version of the song. The version before it is not needed, so it
 * does not matter what that does.
 *
 * @param stage - Where the new version comes from and where the bars go.
 * @param from - What {@link Performance} `now` gave, with the bar that plays now.
 * @returns The performance. The new version is heard from the next bar.
 * @throws When the new version cannot be played.
 */
export const takeOver = async (stage: Stage, from: Continuation): Promise<Performance> => {
  const before = { ...from, writtenSeed: from.writtenSeed }
  const edit = await loadFor(stage.load, from.seed, song => seedAfterEdit(before, song))
  const first = songReplaced(before, edit.song, edit.seed)
  const { begin, ...performance } = playing(stage, first.session, edit.usedChance)
  begin(first, { kind: 'edited', bar: from.bar + 1, ...(edit.seed === from.seed ? {} : { seed: edit.seed }) })
  return performance
}

/**
 * Go on with a performance somewhere else, as if it had never moved. It sends nothing until something happens.
 *
 * @param stage - Where the song comes from and where the bars go. It has to read the song that was playing.
 * @param from - What {@link Performance} `now` gave.
 * @returns The performance.
 * @throws When the song cannot be read.
 */
export const resume = async (stage: Stage, from: Continuation): Promise<Performance> => {
  const { seed, usedChance, writtenSeed: written, rises: _rises, ...rest } = from
  const { song } = await stage.load(seed)
  const { begin: _, ...performance } = playing(stage, { ...rest, writtenSeed: written, song: { ...song, seed } }, usedChance)
  return performance
}
