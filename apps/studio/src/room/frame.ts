import { READY } from './orders.js'
import type { Order } from './orders.js'
import SongWorker from './worker.ts?worker&inline'

const workers = new Map<number, Worker>()

addEventListener('message', ({ source, data, ports }: MessageEvent<Order>) => {
  if (source !== parent) return
  if (data.type === 'close') {
    workers.get(data.key)?.terminate()
    workers.delete(data.key)
    return
  }
  const worker = new SongWorker()
  workers.set(data.key, worker)
  worker.postMessage(undefined, [...ports])
})

// A page without an address can only be written to, and only write, with `*`.
parent.postMessage(READY, '*')
