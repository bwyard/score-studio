/** The text of a song, and the folder its sound files are named from. A song that was never saved has none. */
export type SongCode = { readonly code: string; readonly folder?: string }

/** Where a song that is playing is, for a worker that has not played it. `bar` is the one that plays, which `now` may not know yet. */
export type Position = { readonly now: string; readonly bar: number }

/** What the window asks of the worker that runs a song. */
export type RoomRequest =
  | { readonly type: 'start'; readonly song: SongCode }
  /** Go on where another worker was, with a new version of its song. */
  | { readonly type: 'change'; readonly from: Position; readonly song: SongCode }
  /** Go on where another worker was, with the same song. */
  | { readonly type: 'resume'; readonly from: Position; readonly song: SongCode }
  /** The engine started a bar. */
  | { readonly type: 'bar'; readonly bar: number }

/** A request and its number. The answer has the same number. */
export type Asked = { readonly request: number; readonly what: RoomRequest }
