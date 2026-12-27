import { flushSync, mount } from 'svelte'
import App from './App.svelte'
import type { SongHelp } from './editor/help.js'
import type { Outside } from './outside.js'
import { createRooms } from './room/rooms.js'
import { createStudio } from './studio.svelte.js'

/** The page for songs, in a frame without an address: it cannot reach this window, the network or Tauri. */
const roomFrame = (): HTMLIFrameElement => {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.src = '/room.html'
  frame.hidden = true
  frame.title = 'Room for songs'
  return frame
}

/**
 * Start the window.
 *
 * @param outside - The app around it.
 * @param help - What knows the commands of a song, for help while somebody writes.
 */
export const start = async (outside: Outside, help?: SongHelp): Promise<void> => {
  const session = await outside.lastSession().catch(() => undefined)
  const studio = createStudio({
    outside,
    session,
    roomsFor: tell => {
      const frame = roomFrame()
      const rooms = createRooms(frame, tell)
      document.body.append(frame)
      return rooms
    },
    ...(help === undefined ? {} : { help }),
  })
  const target = document.querySelector('#app')
  if (target === null) return
  mount(App, { target, props: { studio, isMac: navigator.userAgent.includes('Mac') } })
  flushSync()
  studio.editor.focus()
}
