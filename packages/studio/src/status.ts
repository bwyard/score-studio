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
  if (stage.waiting !== undefined) return { is: 'waiting', text: `Edit plays from bar ${String(stage.waiting.bar + 1)}` }
  return { is: 'playing', text: 'Playing' }
}

/**
 * Say what to do about an edit that nobody hears yet.
 *
 * @param status - How playing goes.
 * @param hasEdits - Whether the text is another one than the version that plays.
 * @returns The state, in other words when there is something to do.
 */
export const withEdits = (status: Status, hasEdits: boolean): Status =>
  status.is === 'playing' && hasEdits ? { ...status, text: 'Run plays your edit' } : status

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
