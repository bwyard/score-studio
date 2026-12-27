import { SHELF, songReader } from '../src/room/index.js'

/** Reads songs as the app does. Node has no addresses for code in memory but these. */
export const newReader = () => songReader(SHELF, {
  // The number keeps two that say the same apart.
  urlFor: js => `data:text/javascript;charset=utf-8,${encodeURIComponent(js)}#${String(Math.floor(performance.now() * 1000))}`,
  load: url => import(/* @vite-ignore */ url) as Promise<Record<string, unknown>>,
})
