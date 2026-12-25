const STEP = 0x6D2B79F5

/** The nth random number of a seed (close to Mulberry32), computed directly instead of by stepping through the ones before it. */
export const roll = (seed: number, n = 0): number => {
  const s = (seed + Math.imul(n + 1, STEP)) >>> 0
  const mixed = Math.imul(s ^ (s >>> 15), 1 | s)
  const t = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) >>> 0
  return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
}

/** A number from 0 to 2^32 that depends on every part of a key (FNV-1a). */
export const hash = (key: string): number =>
  Array.from(key).reduce((sum, letter) => Math.imul(sum ^ (letter.codePointAt(0) ?? 0), 0x01000193) >>> 0, 0x811C9DC5)

/** A source of chance, and how often it has been used. */
export type Chance = { readonly random: () => number; readonly used: () => number }

/**
 * Make a stand-in for `Math.random` that gives the same numbers for the same key.
 *
 * @param key - What the numbers depend on.
 * @returns The stand-in, and a count of the numbers taken from it.
 *
 * @example
 * ```ts
 * chanceFrom('7/bar 2').random() === chanceFrom('7/bar 2').random() // → true
 * ```
 */
export const chanceFrom = (key: string): Chance => {
  const seed = hash(key)
  const count = { taken: 0 }
  return {
    random: () => {
      const value = roll(seed, count.taken)
      count.taken += 1
      return value
    },
    used: () => count.taken,
  }
}

/**
 * Run a song's own function with `Math.random` following a key.
 *
 * BOUNDARY — replaces a global for as long as `run` takes. `run` must not be async.
 */
export const withChance = <T>(key: string, run: () => T): T => {
  const original = Math.random
  Math.random = chanceFrom(key).random
  try {
    return run()
  } finally {
    Math.random = original
  }
}
