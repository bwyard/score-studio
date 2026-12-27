/**
 * Say what went wrong, and how to fix it when the error knows.
 *
 * @param error - Anything that was thrown.
 * @returns One line to show. Many messages already end with the advice, and then it is not repeated.
 */
export const reason = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error)
  const { fix } = (error as { context?: { fix?: unknown } }).context ?? {}
  return typeof fix !== 'string' || error.message.includes(fix) ? error.message : `${error.message}. ${fix}`
}

/** What went wrong, and the line of the song it is about, if that is known. */
export type Problem = { readonly message: string; readonly line?: number }

/**
 * Take the line out of an explanation that starts with one.
 *
 * @param error - Anything that was thrown while a song was read or played.
 * @returns The problem.
 *
 * @example
 * ```ts
 * problemOf(new Error('line 3: kik is not defined')) // → { line: 3, message: 'kik is not defined' }
 * ```
 */
export const problemOf = (error: unknown): Problem => {
  const text = reason(error)
  const [start = '', line] = /^line (\d+): /.exec(text) ?? []
  return line === undefined ? { message: text } : { message: text.slice(start.length), line: Number(line) }
}

/**
 * Say a problem in one line, with the line of the song in front.
 *
 * @param problem - What went wrong.
 * @returns The text.
 */
export const inOneLine = ({ message, line }: Problem): string => line === undefined ? message : `line ${String(line)}: ${message}`
