import { Channel, invoke } from '@tauri-apps/api/core'
import { readEngineEvent, readLastSession, readOpenedSong } from '@score/studio'
import type { EngineEvent, LastSession, OpenedSong } from '@score/studio'

/** Everything the window can ask of the app around it. What fails says so in a sentence to show. */
export type Outside = {
  /** Start the engine with these bars. A take that played before is over. */
  readonly play: (take: number, lines: ReadonlyArray<string>, tell: (event: EngineEvent) => void) => void
  readonly send: (take: number, lines: ReadonlyArray<string>) => void
  /** Fade out and stop. */
  readonly stop: () => void
  readonly silence: () => void
  /** Ask for a file and open it. `undefined` when somebody changed their mind, also below. */
  readonly openSong: () => Promise<OpenedSong | undefined>
  readonly saveSong: (text: string, name: string, another: boolean) => Promise<OpenedSong | undefined>
  readonly newSong: () => Promise<void>
  /** Keep unsaved work for the next time. Without a text there is none. */
  readonly keepWork: (name: string, text: string | undefined) => Promise<void>
  readonly lastSession: () => Promise<LastSession | undefined>
}

/**
 * The app around the window, as Tauri gives it.
 *
 * BOUNDARY — the only module that calls Tauri.
 *
 * @returns What the window can ask for.
 */
export const tauriOutside = (): Outside => {
  const line: { before: Promise<unknown> } = { before: Promise.resolve() }
  // Calls that are made at the same time can arrive in any order, and bars must not.
  const inTurn = (command: string, given?: Record<string, unknown>): void => {
    line.before = line.before.then(() => invoke(command, given)).catch(() => undefined)
  }
  return {
    play: (take, lines, tell) => {
      const events = new Channel<unknown>(value => {
        const event = readEngineEvent(value)
        if (event !== undefined) tell(event)
      })
      inTurn('play', { take, lines, events })
    },
    send: (take, lines) => { inTurn('send', { take, lines }) },
    stop: () => { inTurn('stop') },
    // Now, because this has to work when nothing else does. And in turn, for a song that was about to start.
    silence: () => {
      void invoke('silence').catch(() => undefined)
      inTurn('silence')
    },
    openSong: async () => readOpenedSong(await invoke('open_song')),
    saveSong: async (text, name, another) => readOpenedSong(await invoke('save_song', { text, name, another })),
    newSong: () => invoke('new_song'),
    keepWork: (name, text) => invoke('keep_work', { name, text: text ?? null }),
    lastSession: async () => readLastSession(await invoke('last_session')),
  }
}
