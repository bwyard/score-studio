/** What the window asks of the page that songs run in. A port comes with `open`, to talk with the song's worker. */
export type Order = { readonly type: 'open'; readonly key: number } | { readonly type: 'close'; readonly key: number }

/** What that page says once it listens. */
export const READY = 'ready'
