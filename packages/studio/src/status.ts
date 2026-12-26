import type { Show, Version } from './conductor.js'

/** What the window says about playing, in one state and its words. */
export type Status = {
  readonly is: 'stopped' | 'opening' | 'playing' | 'trying' | 'waiting'
  readonly text: string
}

/**
 * Say how playing goes.
 *
 * @param show - How things are.
 * @returns The state. Bars are counted from 1, as musicians do.
 */
export const statusOf = ({ stage }: Show): Status => {
  if (stage.is === 'stopped') return { is: 'stopped', text: 'Stopped' }
  if (stage.is === 'opening') return { is: 'opening', text: 'Reading the song' }
  if (stage.candidate !== undefined) return { is: 'trying', text: 'Checking the edit' }
  if (stage.waiting !== undefined) return { is: 'waiting', text: `The edit plays from bar ${String(stage.waiting.bar + 1)}` }
  return { is: 'playing', text: 'Playing' }
}

/**
 * Find the version that somebody ran last and that was not refused.
 *
 * @param show - How things are.
 * @returns The version, or `undefined` when nothing plays.
 */
export const newestOf = ({ stage }: Show): Version | undefined => {
  if (stage.is === 'stopped') return undefined
  return stage.is === 'opening' ? stage.song : (stage.candidate ?? stage.player).song
}
