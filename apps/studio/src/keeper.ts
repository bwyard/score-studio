/** Milliseconds between a letter and the moment when it is safe. This is what a crash can cost. */
const PAUSE = 300

/**
 * Do something a moment after it is needed, and only once for everything that needs it until then.
 *
 * BOUNDARY — it keeps a timer.
 *
 * @param act - What to do.
 * @returns `soon` asks for it, and `now` does it at once if somebody asked.
 */
export const soonAfter = (act: () => void): { readonly soon: () => void; readonly now: () => void } => {
  const state: { timer?: ReturnType<typeof setTimeout> } = {}
  const now = (): void => {
    if (state.timer === undefined) return
    clearTimeout(state.timer)
    state.timer = undefined
    act()
  }
  return { now, soon: () => { state.timer ??= setTimeout(now, PAUSE) } }
}
