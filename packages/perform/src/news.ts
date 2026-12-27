import { inOneLine } from './reason.js'
import type { Problem } from './reason.js'

/** Something that happened to a performance. Bars are counted from 0, as in the plans. */
export type News =
  | { readonly kind: 'playing'; readonly bpm: number; readonly seed: number }
  /** An edit plays from `bar`. `seed` is there when the edit changed it. */
  | { readonly kind: 'edited'; readonly bar: number; readonly seed?: number }
  | { readonly kind: 'reseeded'; readonly bar: number; readonly seed: number }
  /** A change that does not play. The song goes on as it was. */
  | { readonly kind: 'refused'; readonly change: 'edit' | 'seed'; readonly problem: Problem }
  /** The song failed in a later bar, so the engine repeats the last one. */
  | { readonly kind: 'stuck'; readonly problem: Problem }
  /** What the song asks for that nobody will hear. Never empty. */
  | { readonly kind: 'unheard'; readonly lines: ReadonlyArray<string> }

const REFUSED = { edit: 'Edit not played', seed: 'Seed not changed' } as const

/** People count bars from 1. */
const barNumber = (bar: number): string => String(bar + 1)

/**
 * Say the news as lines of text, for the command line.
 *
 * @param news - What happened.
 * @returns One or more lines.
 */
export const inWords = (news: News): ReadonlyArray<string> => {
  switch (news.kind) {
    case 'playing': return [
      `Playing at ${String(news.bpm)} BPM. Save the song to change it, Ctrl+C to stop.`,
      `Seed ${String(news.seed)}. Type new for another, or a number to go back to one.`,
    ]
    case 'edited':   return [`Edit plays from bar ${barNumber(news.bar)}${news.seed === undefined ? '' : ` with seed ${String(news.seed)}`}.`]
    case 'reseeded': return [`Seed ${String(news.seed)} plays from bar ${barNumber(news.bar)}.`]
    case 'refused':  return [`${REFUSED[news.change]}: ${inOneLine(news.problem)}`]
    case 'stuck':    return [`The song failed, so the last bar repeats: ${inOneLine(news.problem)}`]
    case 'unheard':  return news.lines
  }
}
