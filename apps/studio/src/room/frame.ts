import { READY } from './orders.js'
import type { Order } from './orders.js'
import SongWorker from './worker.ts?worker&inline'

// Tauri puts its doors in every page. This one has no business with the app, which refuses it as well. Those of Tauri
// itself cannot be taken away, but they lead nowhere without the ones of the browser: `chrome` or `webkit`.
const DOORS = ['__TAURI_INTERNALS__', '__TAURI_EVENT_PLUGIN_INTERNALS__', '__TAURI__', 'ipc', 'chrome', 'webkit']
DOORS.forEach(door => { Reflect.deleteProperty(window, door) })

const workers = new Map<number, Worker>()

addEventListener('message', ({ source, data, ports }: MessageEvent<Order>) => {
  if (source !== parent) return
  if (data.type === 'close') {
    workers.get(data.key)?.terminate()
    workers.delete(data.key)
    return
  }
  const worker = new SongWorker()
  // Workers keep their errors to themselves, so one that comes here is broken.
  worker.onerror = event => {
    event.preventDefault()
    worker.terminate()
  }
  workers.set(data.key, worker)
  worker.postMessage(undefined, [...ports])
})

// A page without an address can only be written to, and only write, with `*`.
parent.postMessage(READY, '*')
