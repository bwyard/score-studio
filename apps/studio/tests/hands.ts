import type { Hands } from '../src/hands.svelte.js'

/** Hands that change nothing, for tracks that only have to be seen. */
export const still: Hands = {
  volume: () => undefined,
  controls: () => undefined,
  turn: () => undefined,
  rest: () => undefined,
  isGone: () => false, isWaiting: () => false,
  canSwitch: () => false,
  switchStep: () => undefined,
  asClicked: row => row,
  add: () => undefined,
  flip: () => undefined,
}
