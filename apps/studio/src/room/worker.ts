import './quiet.js'
import './missing.js'
import type { Asked } from '@score/studio'
import { createRoom, SHELF, songReader } from '@score/studio/room'

addEventListener('message', ({ ports: [port] }: MessageEvent) => {
  if (port === undefined) return
  const { read, explain } = songReader(SHELF, {
    urlFor: js => URL.createObjectURL(new Blob([js], { type: 'text/javascript' })),
    load: url => import(/* @vite-ignore */ url) as Promise<Readonly<Record<string, unknown>>>,
  })
  const take = createRoom({ read, explain, post: answer => { port.postMessage(answer) } })
  port.onmessage = ({ data }: MessageEvent<Asked>) => { take(data) }
  // It would reach the frame, which has nothing to hear from a song.
  Reflect.deleteProperty(globalThis, 'postMessage')
  port.postMessage({ type: 'ready' })
}, { once: true })
