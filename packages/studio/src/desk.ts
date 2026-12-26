import type { LastSession, OpenedSong } from './generated/studio-engine.js'

/** A song somebody can go to. */
export type Destination = { readonly from: 'file' } | { readonly from: 'new' } | { readonly from: 'example'; readonly name: string }

/** What lies over the song. */
export type Panel =
  | { readonly is: 'examples' }
  | { readonly is: 'keys' }
  /** The song has changes that are not in its file. */
  | { readonly is: 'leaving'; readonly to: Destination }
  /** Another program wrote to the file, and somebody wanted to save. `to` is where to go after it. */
  | { readonly is: 'changed'; readonly to?: Destination }

/** Something that happened to the file, to tell once. */
export type Notice = { readonly kind: 'problem' | 'done'; readonly text: string }

/** The song on the screen and its file. */
export type Desk = {
  readonly song: OpenedSong
  /**
   * The text that needs no saving: what the file says, or how a song without a file began. Absent for unsaved work that
   * came back and has no file.
   */
  readonly saved?: string
  readonly isUnsaved: boolean
  readonly panel?: Panel
  readonly notice?: Notice
  /** Counts the songs that were opened, so that the editor knows when it gets another one. */
  readonly opened: number
}

export type DeskEvent =
  | { readonly type: 'edited' }
  /** Nobody typed for a moment, and this is the text. */
  | { readonly type: 'rests'; readonly text: string }
  | { readonly type: 'goes'; readonly to: Destination }
  /** The answer to what should happen with the changes. */
  | { readonly type: 'leaves'; readonly how: 'save' | 'discard' }
  | { readonly type: 'opened'; readonly song: OpenedSong }
  | { readonly type: 'saves'; readonly as: 'here' | 'another' }
  /** `to` is where to go after it. */
  | { readonly type: 'saved'; readonly song: OpenedSong; readonly to?: Destination }
  /** It was not saved, because another program changed the file. */
  | { readonly type: 'changed'; readonly to?: Destination }
  /** The answer to what should happen with that version. */
  | { readonly type: 'settles'; readonly how: 'over' | 'another' }
  | { readonly type: 'failed'; readonly text: string }
  | { readonly type: 'shows'; readonly panel: 'examples' | 'keys' }
  | { readonly type: 'closes' }

export type DeskEffect =
  | { readonly type: 'fetch'; readonly to: Destination }
  /** `over` replaces what another program wrote. */
  | { readonly type: 'save'; readonly as: 'here' | 'over' | 'another'; readonly to?: Destination }

type Step = readonly [Desk, ReadonlyArray<DeskEffect>]

/**
 * What to call a song. Without a file it has no file name either.
 *
 * @param song - The song.
 * @returns Its name.
 */
export const titleOf = ({ name, folder }: OpenedSong): string => folder === undefined ? name.replace(/\.m?js$/, '') : name

/**
 * The desk when the app starts.
 *
 * @param session - What was on the screen the last time, if anything was.
 * @param first - The song for somebody who was never here.
 * @returns The desk. Unsaved work is back, and it says so.
 */
export const openDesk = (session: LastSession | undefined, first: OpenedSong): Desk => {
  if (session === undefined) return { song: first, saved: first.text, isUnsaved: false, opened: 0 }
  const { song, saved } = session
  const isFile = song.folder !== undefined
  const isKept = !isFile || saved !== undefined
  return {
    song,
    ...(isFile ? { saved: saved ?? song.text } : {}),
    isUnsaved: isKept,
    opened: 0,
    ...(isKept ? { notice: { kind: 'done', text: `Your unsaved changes to ${titleOf(song)} are back.` } } : {}),
  }
}

/** Everything but what lies over it and what was said about it. */
const plain = ({ song, saved, isUnsaved, opened }: Desk): Desk => ({ song, isUnsaved, opened, ...(saved === undefined ? {} : { saved }) })

/** `Saved` is no longer so after an edit. */
const withoutNews = (desk: Desk): Desk => desk.notice?.kind === 'done' ? { ...plain(desk), ...(desk.panel === undefined ? {} : { panel: desk.panel }) } : desk

const leave = (desk: Desk, to: Destination): Step =>
  desk.isUnsaved ? [{ ...plain(desk), panel: { is: 'leaving', to } }, []] : [plain(desk), [{ type: 'fetch', to }]]

const answerLeaving = (desk: Desk, how: 'save' | 'discard'): Step => {
  if (desk.panel?.is !== 'leaving') return [desk, []]
  const { to } = desk.panel
  return [plain(desk), [how === 'save' ? { type: 'save', as: 'here', to } : { type: 'fetch', to }]]
}

const settle = (desk: Desk, as: 'over' | 'another'): Step => {
  if (desk.panel?.is !== 'changed') return [desk, []]
  const { to } = desk.panel
  return [plain(desk), [{ type: 'save', as, ...(to === undefined ? {} : { to }) }]]
}

type On = { readonly [Type in DeskEvent['type']]: (desk: Desk, event: Extract<DeskEvent, { readonly type: Type }>) => Step }

const ON: On = {
  edited: desk => [desk.isUnsaved && desk.notice?.kind !== 'done' ? desk : { ...withoutNews(desk), isUnsaved: true }, []],
  rests: (desk, { text }) => [desk.isUnsaved === (text !== desk.saved) ? desk : { ...desk, isUnsaved: text !== desk.saved }, []],
  goes: (desk, { to }) => leave(desk, to),
  leaves: (desk, { how }) => answerLeaving(desk, how),
  opened: ({ opened }, { song }) => [{ song, saved: song.text, isUnsaved: false, opened: opened + 1 }, []],
  saves: (desk, { as }) => [plain(desk), [{ type: 'save', as }]],
  saved: (desk, { song, to }) => [
    { ...plain(desk), song, saved: song.text, isUnsaved: false, notice: { kind: 'done', text: `Saved ${titleOf(song)}.` } },
    to === undefined ? [] : [{ type: 'fetch', to }],
  ],
  changed: (desk, { to }) => [{ ...plain(desk), panel: { is: 'changed', ...(to === undefined ? {} : { to }) } }, []],
  settles: (desk, { how }) => settle(desk, how),
  failed: (desk, { text }) => [{ ...plain(desk), notice: { kind: 'problem', text } }, []],
  shows: (desk, { panel }) => [{ ...plain(desk), panel: { is: panel } }, []],
  closes: desk => [plain(desk), []],
}

/**
 * What to do about something that happened to the song and its file.
 *
 * Nobody loses work by going to another song: changes that are not saved are asked about first.
 *
 * @param desk - How things are.
 * @param event - What happened.
 * @returns How things are now, and what has to be done.
 */
export const atDesk = (desk: Desk, event: DeskEvent): Step => (ON[event.type] as (desk: Desk, event: DeskEvent) => Step)(desk, event)
