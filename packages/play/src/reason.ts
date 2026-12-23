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
