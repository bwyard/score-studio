import { Channel, invoke } from '@tauri-apps/api/core'
import { readEngineEvent, readLastSession, readOpenedSong, readSaving } from '@score/studio'
import type { EngineEvent, LastSession, OpenedSong, Saving } from '@score/studio'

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
  /** Save to the song's own file, over what another program wrote there, or to another file. */
  readonly saveSong: (text: string, name: string, place: 'here' | 'over' | 'another') => Promise<Saving>
  readonly newSong: () => Promise<void>
  /** Keep unsaved work for the next time. Without a text there is none. */
  readonly keepWork: (name: string, text: string | undefined) => Promise<void>
  readonly lastSession: () => Promise<LastSession | undefined>
}

const newNumber = (): number => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0

/**
 * The app around the window, as Tauri gives it.
 *
 * BOUNDARY — the only module that calls Tauri.
 *
 * @returns What the window can ask for.
 */
export const tauriOutside = (): Outside => {
  const line: { before: Promise<unknown> } = { before: Promise.resolve() }
  // Work that is kept can arrive after the song it is from has gone, or after newer work. The app sees that by these.
  const now = { song: newNumber(), turn: 0 }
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
    openSong: async () => {
      const song = newNumber()
      const opened = readOpenedSong(await invoke('open_song', { song }))
      if (opened !== undefined) now.song = song
      return opened
    },
    saveSong: async (text, name, place) => readSaving(await invoke('save_song', { text, name, place, turn: ++now.turn })) ?? { type: 'cancelled' },
    newSong: async () => {
      const song = newNumber()
      await invoke('new_song', { song })
      now.song = song
    },
    keepWork: (name, text) => invoke('keep_work', { name, text: text ?? null, song: now.song, turn: ++now.turn }),
    lastSession: async () => readLastSession(await invoke('last_session', { song: now.song })),
  }
}
