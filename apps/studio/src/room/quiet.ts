// This file has no imports, but its names are its own.
export {}

// The page has to deal with every error, every line for the console and every refused request of its workers, and a song
// can make them without an end. So they stop here, before a song runs.

// A song can replace these later.
const { apply, get } = Reflect
const methodOf = (name: string): (() => void) => get(Event.prototype, name) as () => void
const [prevent, stop] = [methodOf('preventDefault'), methodOf('stopImmediatePropagation')]

const swallow = (event: Event): void => {
  apply(prevent, event, [])
  apply(stop, event, [])
}

// The first listener is asked first, and nobody else can take it away.
const LOUD = ['error', 'unhandledrejection', 'rejectionhandled', 'messageerror', 'securitypolicyviolation']
LOUD.forEach(type => { addEventListener(type, swallow, { capture: true }) })

// Nobody can read it in the app.
const silent = (): undefined => undefined
Object.keys(console).forEach(name => { Reflect.set(console, name, silent) })

/** Ways out that lead nowhere in a room. Each try would be one more thing for the page to do. */
const WAYS_OUT = [
  'BroadcastChannel', 'EventSource', 'SharedWorker', 'WebSocket', 'WebSocketStream', 'WebTransport', 'Worker', 'XMLHttpRequest',
  'fetch', 'importScripts',
]

const removeFrom = (owner: object | null): void => {
  if (owner === null) return
  WAYS_OUT.forEach(name => { Reflect.deleteProperty(owner, name) })
  removeFrom(Object.getPrototypeOf(owner) as object | null)
}
removeFrom(globalThis)
