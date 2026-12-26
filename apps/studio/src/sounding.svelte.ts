import { beatAt, lightsAt } from '@score/studio'
import type { Heard, Lights, Place, SoundingBar } from '@score/studio'
import { prefersReducedMotion } from 'svelte/motion'
import { SvelteSet } from 'svelte/reactivity'

/** Follows what is heard. */
export type Sounding = {
  /** The bar that is heard. */
  readonly bar: SoundingBar | undefined
  /** The beat in it, counted from 0. */
  readonly beat: number
  /** Ids of the tracks that sound now. */
  readonly tracks: ReadonlySet<string>
  readonly hear: (heard: Heard | undefined) => void
}

type Light = (version: number, places: ReadonlyArray<Place>) => void

const nameOf = ({ places, tracks }: Lights): string => `${places.map(({ from, to }) => `${String(from)}-${String(to)}`).join()} ${tracks.join()}`

const DARK = nameOf({ places: [], tracks: [] })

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
  const tracks = new SvelteSet<string>()
  const drawn: { before?: SoundingBar; name: string; frame?: number } = { name: DARK }

  const draw = (version: number, lights: Lights): void => {
    const name = nameOf(lights)
    if (name === drawn.name) return
    drawn.name = name
    light(version, lights.places)
    ;[...tracks].filter(track => !lights.tracks.includes(track)).forEach(track => { tracks.delete(track) })
    lights.tracks.forEach(track => { tracks.add(track) })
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
    tracks,
    hear: heard => {
      if (drawn.frame !== undefined) cancelAnimationFrame(drawn.frame)
      drawn.before = heard === undefined ? undefined : bar
      bar = heard === undefined ? undefined : { score: { ...heard.score, bar: heard.bar }, version: heard.version, since: performance.now() }
      if (heard === undefined) draw(0, { places: [], tracks: [] })
      step()
    },
  }
}
