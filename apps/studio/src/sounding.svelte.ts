import { beatAt, heldOver, lightsAt } from '@score/studio'
import type { Heard, Lights, LitPlace, SoundingBar } from '@score/studio'
import { prefersReducedMotion } from 'svelte/motion'
import { SvelteMap } from 'svelte/reactivity'

/** Follows what is heard. */
export type Sounding = {
  /** The bar that is heard. */
  readonly bar: SoundingBar | undefined
  /** The beat in it, counted from 0. */
  readonly beat: number
  /** The beats that each track hits now, by its id. */
  readonly lit: ReadonlyMap<string, ReadonlyArray<number>>
  /** The beats that notes of the bar before go on in this one, by the id of their track. */
  readonly held: ReadonlyMap<string, number> | undefined
  readonly hear: (heard: Heard | undefined) => void
}

type Light = (version: number, places: ReadonlyArray<LitPlace>) => void

const nameOf = ({ places, steps }: Lights): string =>
  `${places.map(({ from, to }) => `${String(from)}-${String(to)}`).join()} ${steps.map(({ track, beats }) => `${track}:${beats.join()}`).join(' ')}`

const NOTHING: Lights = { places: [], steps: [] }
const DARK = nameOf(NOTHING)

/**
 * Follow the bars as they are heard, and light up what they play.
 *
 * BOUNDARY — it looks at the clock before each frame, while something plays.
 *
 * @param light - Lights up places in a version of the code, and no others.
 * @returns What is heard now.
 */
export const followSound = (light: Light): Sounding => {
  let bar = $state.raw<SoundingBar>()
  let beat = $state(0)
  let held = $state.raw<ReadonlyMap<string, number>>()
  const lit = new SvelteMap<string, ReadonlyArray<number>>()
  const drawn: { before?: SoundingBar; name: string; frame?: number } = { name: DARK }

  const draw = (version: number, lights: Lights): void => {
    const name = nameOf(lights)
    if (name === drawn.name) return
    drawn.name = name
    light(version, lights.places)
    ;[...lit.keys()].filter(id => lights.steps.every(({ track }) => track !== id)).forEach(id => { lit.delete(id) })
    // Only the rows that change are drawn again.
    lights.steps.filter(({ track, beats }) => lit.get(track)?.join() !== beats.join()).forEach(({ track, beats }) => { lit.set(track, beats) })
  }

  const step = (): void => {
    if (bar === undefined) return
    const now = performance.now()
    beat = Math.min(Math.floor(beatAt(bar, now)), bar.score.beats - 1)
    draw(bar.version, lightsAt({ bar, ...(drawn.before === undefined ? {} : { before: drawn.before }) }, now, prefersReducedMotion.current))
    drawn.frame = requestAnimationFrame(step)
  }

  return {
    get bar() { return bar },
    get beat() { return beat },
    lit,
    get held() { return held },
    hear: heard => {
      if (drawn.frame !== undefined) cancelAnimationFrame(drawn.frame)
      held = heard === undefined || bar === undefined ? undefined : heldOver(bar.score, held)
      drawn.before = heard === undefined ? undefined : bar
      bar = heard === undefined ? undefined : { score: { ...heard.score, bar: heard.bar }, version: heard.version, since: performance.now() }
      if (heard === undefined) draw(0, NOTHING)
      step()
    },
  }
}
