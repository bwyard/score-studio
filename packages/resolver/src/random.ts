const STEP = 0x6D2B79F5

/** Mulberry32's nth value for a seed, computed directly instead of by stepping through the ones before it. */
export const roll = (seed: number, n = 0): number => {
  const s = (seed + Math.imul(n + 1, STEP)) >>> 0
  const mixed = Math.imul(s ^ (s >>> 15), 1 | s)
  const t = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) >>> 0
  return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
}
