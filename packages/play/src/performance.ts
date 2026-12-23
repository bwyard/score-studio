import type { BarPlan } from '@score/bar-plan'
import { newSeed } from '@score/dsl'
import type { SongDefinition } from '@score/dsl'
import { barStarted, seedAfterEdit, seedChanged, songEdited, startLive, writtenSeed } from '@score/live'
import type { LiveSession, LiveUpdate } from '@score/live'
import { unheard } from '@score/resolver'
import { readSeed } from './options.js'

/** A song that was read with a seed, and whether it used chance while it was being read. */
export type Loaded = { readonly song: SongDefinition; readonly usedChance: boolean }

/** What a performance needs from outside. */
export type Stage = {
  /** Read the song again, with `Math.random` following `seed`. */
  readonly load: (seed: number) => Promise<Loaded>
  readonly send: (plan: BarPlan) => void
  /** Called once, when every bar has been sent for good. */
  readonly finish: () => void
  readonly say: (message: string) => void
  readonly bars: number
}

/** A song being played, and everything that can happen to it. */
export type Performance = {
  /** The engine started a bar. */
  readonly bar: (bar: number) => void
  /** The song file was saved. */
  readonly saved: () => Promise<void>
  /** Something was typed: `new` or a seed. */
  readonly typed: (line: string) => Promise<void>
}

const reason = (error: unknown): string => error instanceof Error ? error.message : String(error)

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

/**
 * Start playing a song that can change at any time.
 *
 * A change that fails is explained, and the song goes on as it was. Each problem is said once.
 *
 * @param stage - Where the song comes from and where the bars go.
 * @param seed  - A seed, `new` for a fresh one, or nothing for the song's own.
 * @returns The performance.
 * @throws When the song cannot be played at all.
 */
export const perform = async (stage: Stage, seed?: number | 'new'): Promise<Performance> => {
  const loaded = await openSong(stage.load, seed)
  const first = startLive(loaded.song, loaded.seed)

  // BOUNDARY: what is playing now.
  const state: { session: LiveSession; usedChance: boolean; problem?: string; latest: number; finished: boolean; told: ReadonlySet<string> } =
    { session: first.session, usedChance: loaded.usedChance, latest: 0, finished: false, told: new Set() }

  const send = ({ session, plans }: LiveUpdate): void => {
    state.session = session
    if (!state.finished) plans.filter(({ bar }) => bar < stage.bars).forEach(stage.send)
  }

  const finishAfter = (bar: number): void => {
    // Bars can change until they start, so the end is only settled once the last one is playing.
    if (state.finished || bar < stage.bars - 1) return
    state.finished = true
    stage.finish()
  }

  const explain = (message: string, error: unknown): void => {
    const problem = `${message}: ${reason(error)}`
    if (problem !== state.problem) stage.say(problem)
    state.problem = problem
  }

  const tellUnheard = (): void => {
    const lines = unheard(state.session.song).filter(line => !state.told.has(line))
    lines.forEach(stage.say)
    state.told = new Set([...state.told, ...lines])
  }

  const nextBar = (): string => String(state.session.bar + 2)

  const change = async (failure: string, make: () => Promise<{ readonly update: () => LiveUpdate; readonly usedChance: boolean; readonly done: () => string }>): Promise<void> => {
    state.latest += 1
    const request = state.latest
    try {
      const { update, usedChance, done } = await make()
      if (request !== state.latest) return
      send(update())
      state.usedChance = usedChance
      delete state.problem
      stage.say(done())
      tellUnheard()
    } catch (error) {
      if (request === state.latest) explain(failure, error)
    }
  }

  send(first)
  stage.say(`Playing at ${String(state.session.song.bpm)} BPM. Save the song to change it, Ctrl+C to stop.`)
  stage.say(`Seed ${String(loaded.seed)}. Type new for another, or a number to go back to one.`)
  tellUnheard()
  finishAfter(0)

  return {
    bar: bar => {
      try {
        send(barStarted(state.session, bar))
      } catch (error) {
        state.session = { ...state.session, bar }
        explain('The song failed, so the last bar repeats', error)
      }
      finishAfter(bar)
    },

    saved: () => change('Edit not played', async () => {
      const before = state.session.song.seed
      const edit = await loadFor(stage.load, before, song => seedAfterEdit(state.session, song))
      return {
        update: () => songEdited(state.session, edit.song, edit.seed),
        usedChance: edit.usedChance,
        done: () => `Edit plays from bar ${nextBar()}${edit.seed === before ? '' : ` with seed ${String(edit.seed)}`}.`,
      }
    }),

    typed: async line => {
      const text = line.trim()
      if (text === '') return
      const choice = readSeed(text)
      if (choice === undefined) {
        stage.say('Type new for another seed, or a whole number to go back to one.')
        return
      }
      const next = choice === 'new' ? newSeed() : choice
      await change('Seed not changed', async () => {
        const edit = state.usedChance ? await stage.load(next) : undefined
        return {
          update: () => edit === undefined ? seedChanged(state.session, next) : songEdited(state.session, edit.song, next),
          usedChance: state.usedChance,
          done: () => `Seed ${String(next)} plays from bar ${nextBar()}.`,
        }
      })
    },
  }
}
