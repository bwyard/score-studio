import { addTrack, controlsOf, switchStep, volumeOf, withValue } from '@score/edits'
import type { Control } from '@score/edits'
import { changeBetween, hitsOf, switchTrack, switched, withChanges, withHits } from '@score/studio'
import type { Place, Row, ScoreTrack, SoundingBar, Switch, TextChange, Version } from '@score/studio'
import { SvelteMap } from 'svelte/reactivity'
import type { SongEditor } from './editor/editor.js'

/** What somebody changes with the mouse instead of by typing. All of it is written in the song. */
export type Hands = {
  /** The volume of a track, or `undefined` when a control cannot write it. */
  readonly volume: (track: ScoreTrack) => Control | undefined
  readonly controls: (track: ScoreTrack) => ReadonlyArray<Control> | undefined
  /** Whether the code of a track was taken out since the bar on the screen was made. */
  readonly isGone: (track: ScoreTrack) => boolean
  /** Write a number while a control is held. */
  readonly turn: (track: ScoreTrack, command: string, value: number) => void
  /** The control is let go. All of it is one step to undo, or without `keep` nothing happened. */
  readonly rest: (keep: boolean) => void
  /** Whether the text has a number of a control that is played in a moment. */
  readonly isWaiting: () => boolean
  /** Whether a click switches the steps of a row. */
  readonly canSwitch: (row: Row) => boolean
  readonly switchStep: (row: Row, step: number) => void
  /** The row with the steps that were clicked and are not heard yet. */
  readonly asClicked: (row: Row) => Row
  readonly add: (word: string) => void
  readonly flip: (action: Switch, track: string) => void
}

/** What the hands need of the window. */
export type HandsParts = {
  readonly editor: SongEditor
  /** The text on the screen, which changes with every letter. */
  readonly text: () => string
  /** The bar on the screen. */
  readonly bar: () => SoundingBar | undefined
  /** The version that was run last, when it is of the song on the screen. */
  readonly newest: () => Version | undefined
  /** Give the text and the version that plays their changes, and play that. Gives the number of the new version. */
  readonly write: (inText: ReadonlyArray<TextChange>, inVersion: ReadonlyArray<TextChange>) => number
  /** Make all that was turned one step to undo, or without `keep` take it back. */
  readonly release: (keep: boolean) => void
}

/** Milliseconds between two versions while something is turned. Each is heard from the next bar. */
const BETWEEN = 400

type Change = (code: string, nameAt: Place) => ReadonlyArray<TextChange>

/** Steps that somebody clicked, and the version that has them. */
type Clicked = { readonly hits: ReadonlyArray<number>; readonly version: number }

/** A number that the text has, and the version that plays not yet. */
type Next = { readonly control: string; readonly changes: () => ReadonlyArray<TextChange> }

/** What played before a control was taken, and the last version that is from the control. */
type Before = { readonly code: string; readonly version: number }

const NOTHING: ReadonlyArray<TextChange> = []

/**
 * Let somebody play the window: turn, click and add.
 *
 * The song is the only thing that says how it sounds. A control reads it there and writes it there, so typing and
 * turning are the same.
 *
 * BOUNDARY — it remembers what is held, and keeps a timer.
 *
 * @param parts - What it needs.
 * @returns What can be done.
 */
export const createHands = ({ editor, text, bar, newest, write, release }: HandsParts): Hands => {
  const clicked = new SvelteMap<string, Clicked>()
  /** What to play next, what was played before the control was taken, and the text of then. */
  const held: { next?: Next; timer?: ReturnType<typeof setTimeout>; before?: Before; text?: string } = {}

  const placeOf = ({ nameAt }: ScoreTrack): Place | undefined => {
    const now = text()
    const version = bar()?.version
    return nameAt === undefined || version === undefined || now === '' ? undefined : editor.placeNow(version, nameAt)
  }

  /** The same change in the version that plays, where the track can be in another place. */
  const inNewest = (at: Place, change: Change): ReadonlyArray<TextChange> => {
    const version = newest()
    const then = version === undefined ? undefined : editor.placeThen(version.version, at)
    return version === undefined || then === undefined ? NOTHING : change(version.code, then)
  }

  const writeAt = (track: ScoreTrack, change: Change): number | undefined => {
    const at = placeOf(track)
    const changes = at === undefined ? NOTHING : change(text(), at)
    return at === undefined || changes.length === 0 ? undefined : write(changes, inNewest(at, change))
  }

  /** Play what is turned to by now. The text has it already. */
  const flush = (): void => {
    clearTimeout(held.timer)
    delete held.timer
    const changes = held.next?.changes() ?? NOTHING
    delete held.next
    if (changes.length === 0) return
    const isOurs = held.before?.version === newest()?.version
    const version = write(NOTHING, changes)
    if (held.before !== undefined && isOurs) held.before = { ...held.before, version }
  }

  /** What to play of a track later. Something in front of its name can change before that. */
  const later = (shown: number, name: Place, change: Change) => (): ReadonlyArray<TextChange> => {
    const now = editor.placeNow(shown, name)
    return now === undefined ? NOTHING : inNewest(now, change)
  }

  /** Remember what plays before a control is turned, with what is still to be played. */
  const remember = (): void => {
    const version = newest()
    if (version !== undefined) held.before ??= { code: withChanges(version.code, held.next?.changes() ?? NOTHING), version: version.version }
  }

  const turn = (track: ScoreTrack, command: string, value: number): void => {
    const [at, shown, name] = [placeOf(track), bar()?.version, track.nameAt]
    if (at === undefined || shown === undefined || name === undefined) return
    // Numbers are written as they were before, because on its way a `.8` can be a `1`.
    const like = held.text ??= text()
    const change: Change = (code, nameAt) => withValue(code, nameAt, { command, value, like })
    const changes = change(text(), at)
    if (changes.length === 0) return
    const control = `${track.id} ${command}`
    if (held.next !== undefined && held.next.control !== control) flush()
    remember()
    editor.hold()
    write(changes, NOTHING)
    held.next = { control, changes: later(shown, name, change) }
    held.timer ??= setTimeout(flush, BETWEEN)
  }

  return {
    volume: track => {
      const at = placeOf(track)
      return at === undefined ? undefined : volumeOf(text(), at)
    },
    controls: track => {
      const at = placeOf(track)
      return at === undefined ? undefined : controlsOf(text(), at)
    },
    isGone: track => track.nameAt !== undefined && placeOf(track) === undefined,
    turn,
    rest: keep => {
      const { before } = held
      delete held.before
      delete held.text
      release(keep)
      // It is played when its time comes.
      if (keep) return
      delete held.next
      const playing = newest()
      if (before === undefined || playing === undefined) return
      // Somebody ran the text while it was held, so that is what has to play.
      const wanted = before.version === playing.version ? before.code : text()
      const back = changeBetween(playing.code, wanted)
      if (back.length > 0) write(NOTHING, back)
    },
    isWaiting: () => held.next !== undefined,
    canSwitch: row => {
      const at = placeOf(row.track)
      return at !== undefined && switchStep(text(), at, 0, hitsOf(row)).length > 0
    },
    switchStep: (row, step) => {
      const hits = hitsOf(row)
      const version = writeAt(row.track, (code, at) => switchStep(code, at, step, hits))
      if (version !== undefined) clicked.set(row.track.id, { hits: hits.includes(step) ? hits.filter(one => one !== step) : [...hits, step], version })
    },
    asClicked: row => {
      const click = clicked.get(row.track.id)
      return click === undefined || (bar()?.version ?? 0) >= click.version ? row : withHits(row, click.hits)
    },
    add: word => { write(addTrack(text(), word), newest() === undefined ? NOTHING : addTrack(newest()?.code ?? '', word)) },
    flip: (action, track) => {
      const isOn = !switched(newest()?.code ?? text(), action).has(track)
      const change = (code: string): ReadonlyArray<TextChange> => switchTrack(code, action, track, isOn)
      write(change(text()), newest() === undefined ? NOTHING : change(newest()?.code ?? ''))
    },
  }
}
