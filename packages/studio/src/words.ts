import type { Trouble } from './conductor.js'

/** A problem in the words of the window. */
export type Explained = {
  readonly title: string
  readonly message: string
  readonly line?: number
  /** What goes on, and what to do now. */
  readonly next: string
}

const TITLES: Readonly<Record<Trouble['from'], string>> = {
  edit: 'This version does not play',
  song: 'The song failed in a later bar',
  sound: 'The sound stopped',
}

const nextFor = (from: Trouble['from'], isPlaying: boolean): string => {
  if (from === 'sound') return 'Press Play to start again.'
  if (from === 'song') return 'The last bar repeats until the song goes on. Change the song and run it.'
  return isPlaying ? 'The version before it plays on. Change the song and run it again.' : 'Change the song and press Play.'
}

/** Browsers say it in two ways, and neither says what to do. */
const UNKNOWN = /^(?:([^ ]+) is not defined|Can't find variable: ([^ ]+))$/

/** Songs in the window do not have these, however they are spelled. */
const NETWORK = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts'])
const PROGRAMS = new Set(['Worker', 'SharedWorker', 'BroadcastChannel'])

const plainly = (message: string): string => {
  const found = UNKNOWN.exec(message)
  if (found === null) return message
  const name = found[1] ?? found[2] ?? ''
  if (NETWORK.has(name)) return `A song cannot use the network, so there is no ${name}.`
  if (PROGRAMS.has(name)) return `A song runs on its own, so there is no ${name}.`
  return `There is no ${name}. Check how it is spelled.`
}

/**
 * Say what is wrong, what still works and what to do.
 *
 * @param trouble - What went wrong.
 * @param isPlaying - Whether there is music.
 * @returns The words.
 */
export const explain = ({ from, message, line }: Trouble, isPlaying: boolean): Explained =>
  ({ title: TITLES[from], message: plainly(message), ...(line === undefined ? {} : { line }), next: nextFor(from, isPlaying) })

/**
 * Say a problem in one go, for somebody who hears the window instead of seeing it.
 *
 * @param explained - The problem.
 * @returns One text.
 */
export const spoken = ({ title, message, line, next }: Explained): string =>
  `${title}. ${line === undefined ? '' : `Line ${String(line)}: `}${message.replace(/[.\s]*$/, '')}. ${next}`
