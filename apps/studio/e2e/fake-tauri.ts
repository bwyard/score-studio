import type { EngineEvent, LastSession, OpenedSong } from '@score/studio'

/** A call from the window. */
export type Call = { readonly command: string; readonly given: Readonly<Record<string, unknown>> }

/** What a test does with the app around the window. */
export type World = {
  readonly calls: Call[]
  /** Let the engine play one more bar. */
  readonly playBar: () => void
  /** Let the engine keep time by itself. */
  readonly keepTime: () => void
  /** Let the engine say something. */
  readonly say: (event: EngineEvent) => void
  /** What the next file dialog gives: a file, nothing because somebody closed it, or an error. */
  readonly choose: (file: OpenedSong | undefined) => void
  readonly breakSaving: (reason: string | undefined) => void
  /** Another program writes to the file. */
  readonly changeFile: () => void
  /** Saving takes until it is let go. */
  readonly holdSaving: () => void
  readonly letGo: () => void
}

declare global {
  interface Window { world: World }
}

/**
 * Tauri and everything behind it, made up. It runs in the page before the window does, so it can use nothing from here.
 *
 * The engine plays the newest line for each bar and repeats the last one when there is none, as the real one does.
 */
export const fakeTauri = (): void => {
  if (window !== window.top) return
  type Playing = { take: number; lines: string[]; bar: number; line: number; tell: (event: unknown) => void }
  const KEPT = 'kept'
  const callbacks = new Map<number, (value: unknown) => void>()
  const state: { playing?: Playing; choice?: OpenedSong; broken?: string; file?: OpenedSong; isChanged: boolean; held?: { until: Promise<void>; letGo: () => void }; count: number; keepsTime: boolean } = { count: 0, keepsTime: false, isChanged: false }
  const calls: Call[] = []

  const planOf = (line: string | undefined) => JSON.parse(line ?? '{"bar":-1}') as { bar: number; bpm: number; beatsPerBar: number }

  const playBar = (): void => {
    const { playing } = state
    if (playing === undefined) return
    const { bar } = playing
    const line = playing.lines.findLastIndex(one => planOf(one).bar === bar)
    playing.bar = bar + 1
    const isRepeated = line < 0
    if (!isRepeated) playing.line = line
    playing.tell({ type: 'bar', bar })
    playing.tell({ type: 'heard', bar, line: playing.line, repeated: isRepeated })
    if (state.keepsTime) {
      const { bpm, beatsPerBar } = planOf(playing.lines[playing.line])
      setTimeout(() => { if (state.playing === playing) playBar() }, beatsPerBar * 60_000 / bpm)
    }
  }

  const channel = (given: unknown): ((event: unknown) => void) => {
    const id = (given as { id: number }).id
    const count = { index: 0 }
    return message => { callbacks.get(id)?.({ index: count.index++, message }) }
  }

  const session = (): LastSession | null => JSON.parse(localStorage.getItem(KEPT) ?? 'null') as LastSession | null
  const remember = (what: LastSession | undefined): void => {
    if (what === undefined) localStorage.removeItem(KEPT)
    else localStorage.setItem(KEPT, JSON.stringify(what))
  }

  const does: Record<string, (given: Record<string, unknown>) => unknown> = {
    play: ({ take, lines, events }) => {
      state.playing = { take: take as number, lines: [...lines as string[]], bar: 0, line: 0, tell: channel(events) }
      if (state.keepsTime) playBar()
    },
    send: ({ take, lines }) => { if (state.playing?.take === take) state.playing?.lines.push(...lines as string[]) },
    stop: () => { delete state.playing },
    silence: () => { delete state.playing },
    open_song: () => {
      const { choice } = state
      if (choice === undefined) return null
      state.file = choice
      remember({ song: choice })
      return choice
    },
    save_song: async ({ text, place }) => {
      await state.held?.until
      if (state.broken !== undefined) throw state.broken
      const file = state.file !== undefined && place !== 'another' ? state.file : state.choice
      if (file === undefined) return { type: 'cancelled' }
      if (state.isChanged && place === 'here') return { type: 'changed' }
      state.isChanged = false
      state.file = { ...file, text: text as string }
      remember({ song: state.file })
      return { type: 'saved', song: state.file }
    },
    new_song: () => {
      delete state.file
      remember(undefined)
    },
    keep_work: ({ name, text }) => {
      if (text === null) return remember(state.file === undefined ? undefined : { song: state.file })
      remember({
        song: { name: name as string, ...(state.file?.folder === undefined ? {} : { folder: state.file.folder }), text: text as string },
        ...(state.file === undefined ? {} : { saved: state.file.text }),
      })
    },
    last_session: () => {
      const last = session()
      if (last?.song.folder !== undefined) state.file = { ...last.song, text: last.saved ?? last.song.text }
      return last
    },
  }

  Object.assign(window, {
    __TAURI_INTERNALS__: {
      transformCallback: (callback: (value: unknown) => void) => {
        state.count += 1
        callbacks.set(state.count, callback)
        return state.count
      },
      unregisterCallback: (id: number) => { callbacks.delete(id) },
      invoke: (command: string, given: Record<string, unknown> = {}) => {
        calls.push({ command, given })
        // Once over the border and back, as it is in the app.
        return Promise.resolve().then(() => does[command]?.(given))
      },
    },
    world: {
      calls,
      playBar,
      keepTime: () => { state.keepsTime = true },
      say: event => { state.playing?.tell(event) },
      choose: file => {
        if (file === undefined) delete state.choice
        else state.choice = file
      },
      breakSaving: reason => {
        if (reason === undefined) delete state.broken
        else state.broken = reason
      },
      changeFile: () => { state.isChanged = true },
      holdSaving: () => {
        const made = Promise.withResolvers<void>()
        state.held = { until: made.promise, letGo: made.resolve }
      },
      letGo: () => { state.held?.letGo() },
    } satisfies World,
  })
}
