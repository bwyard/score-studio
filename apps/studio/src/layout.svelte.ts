import { MediaQuery } from 'svelte/reactivity'

/** How the window is divided. */
export type Layout = {
  /** How wide the code is, in percent. */
  readonly split: number
  /** Whether the steps are beside the code. */
  readonly hasSteps: boolean
  /** Whether the panels are under the code. */
  readonly isNarrow: boolean
  /** Whether there is only room for one panel at a time. */
  readonly isSingle: boolean
  readonly divide: (split: number) => void
  readonly flipSteps: () => void
  /** Keep it for the next time. */
  readonly keep: () => void
}

export const LEAST = 30
export const MOST = 75
export const USUAL = 58

const NAME = 'layout'

type Kept = { readonly split: number; readonly hasSteps: boolean }

const isKept = (value: unknown): value is Kept => {
  if (typeof value !== 'object' || value === null) return false
  const { split, hasSteps } = value as Partial<Record<keyof Kept, unknown>>
  return typeof split === 'number' && split >= LEAST && split <= MOST && typeof hasSteps === 'boolean'
}

/** A window that may keep nothing starts as a new one. */
const read = (): Kept => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(NAME) ?? 'null')
    return isKept(kept) ? kept : { split: USUAL, hasSteps: true }
  } catch {
    return { split: USUAL, hasSteps: true }
  }
}

/**
 * Make the layout, as it was the last time.
 *
 * BOUNDARY — it reads and writes what the window remembers.
 *
 * @returns The layout.
 */
export const createLayout = (): Layout => {
  const kept = read()
  let split = $state(kept.split)
  let hasSteps = $state(kept.hasSteps)
  const narrow = new MediaQuery('(width < 40rem)')
  const single = new MediaQuery('(width < 40rem) or (height < 32rem)')

  const keep = (): void => {
    try {
      localStorage.setItem(NAME, JSON.stringify({ split, hasSteps } satisfies Kept))
    } catch {
      // Then it is as usual the next time.
    }
  }

  return {
    get split() { return split },
    get hasSteps() { return hasSteps },
    get isNarrow() { return narrow.current },
    get isSingle() { return single.current },
    divide: to => { split = to },
    flipSteps: () => {
      hasSteps = !hasSteps
      keep()
    },
    keep,
  }
}
