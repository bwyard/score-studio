import {
  atDesk, conduct, explain, hasSwitches, intentOf, leftOut, newestOf, openDesk, SILENT, spoken, statusOf, switched, tempoIn, withChanges, withEdits, withTempo,
} from '@score/studio'
import type {
  Action, Desk, DeskEffect, DeskEvent, Destination, Explained, Heard, LastSession, OpenedSong, Show, ShowEffect, ShowEvent, SoundingBar, Spot, Status, Switch, TextChange, Trouble, Version,
} from '@score/studio'
import { tick } from 'svelte'
import { createSongEditor } from './editor/editor.js'
import type { SongEditor } from './editor/editor.js'
import type { SongHelp } from './editor/help.js'
import { createGuide } from './guide/guide.svelte.js'
import type { Guide } from './guide/guide.svelte.js'
import { EXAMPLES, newSong } from './examples.js'
import { createHands } from './hands.svelte.js'
import type { Hands } from './hands.svelte.js'
import { soonAfter } from './keeper.js'
import type { Outside } from './outside.js'
import { createPreview } from './preview.js'
import type { RoomEvent, Rooms } from './room/rooms.js'
import { followSound } from './sounding.svelte.js'
import type { Sounding } from './sounding.svelte.js'

/** What the parts of the window show and do. */
export type Studio = {
  readonly editor: SongEditor
  readonly guide: Guide
  readonly desk: Desk
  readonly status: Status
  readonly sounding: Sounding
  /** The bar on the screen: what is heard, or what the song starts with when nothing plays. */
  readonly bar: SoundingBar | undefined
  readonly hands: Hands
  /** Whether a track can be added by a click. */
  readonly canAdd: boolean
  readonly problem: Explained | undefined
  readonly leftOut: ReadonlyArray<string>
  /** Whether the text is another one than the version that plays. */
  readonly hasEdits: boolean
  /** The tracks that each switch is on for, or `undefined` when the song on the screen has no such words or is not the one that plays. */
  readonly switches: Readonly<Record<Switch, ReadonlySet<string>>> | undefined
  /** The tempo of the version that was run last, or of the text when that song does not play. */
  readonly tempo: number | undefined
  /** Whether the song says its tempo as a number, so that it can be changed. */
  readonly canSetTempo: boolean
  /** For a screen reader, when something changed that somebody should know. */
  readonly news: string
  readonly act: (action: Action) => void
  readonly tell: (event: DeskEvent) => void
  /** Go to a note of the step grid in the code. */
  readonly pick: (spot: Spot) => void
  /** Write another tempo in the song, and play it from the next bar. */
  readonly setTempo: (bpm: number) => void
  /** Put the cursor where the problem is. */
  readonly goToProblem: () => void
  /** Keep unsaved work now, because the window may go. */
  readonly keep: () => void
}

export type StudioParts = {
  readonly outside: Outside
  readonly roomsFor: (tell: (event: RoomEvent) => void) => Rooms
  readonly session: LastSession | undefined
  readonly help?: SongHelp
}

/** A screen reader only hears about what lasts, and an edit is told once. */
const newsOf = (before: Status, now: Status): string | undefined => {
  if (before.is === now.is || (before.is === 'waiting' && now.is === 'playing')) return undefined
  return now.is === 'trying' || now.is === 'opening' ? '' : now.text
}

/** A song can work its tempo out, and then only the music tells. */
const tempoOf = (version: Version | undefined, bar: SoundingBar | undefined): number | undefined => tempoIn(version?.code ?? '') ?? bar?.score.bpm

/** What the switches of the tracks change: the version that plays, or the text when nothing does. Nothing while another song plays. */
const switchesIn = (newest: Version | undefined, isSameSong: boolean, text: string): Studio['switches'] => {
  const code = newest === undefined ? text : newest.code
  if ((newest !== undefined && !isSameSong) || !hasSwitches(code)) return undefined
  return { mute: switched(code, 'mute'), solo: switched(code, 'solo') }
}

const heardIn = ({ stage }: Show): Heard | undefined => stage.is === 'playing' ? stage.heard : undefined

const reasonOf = (error: unknown): string => typeof error === 'string' ? error : 'That did not work. Try it again.'

/**
 * Put the parts of the app together: what happens goes to the functions that decide, and what they ask for is done.
 *
 * BOUNDARY — it remembers how things are.
 *
 * @param parts - The app around the window, the rooms for songs, and what was open the last time.
 * @returns What the window needs.
 */
export const createStudio = ({ outside, roomsFor, session, help }: StudioParts): Studio => {
  const first = openDesk(session, newSong())
  let show = $state.raw<Show>(SILENT)
  let desk = $state.raw(first)
  let hasEdits = $state(false)
  let news = $state(first.notice?.text ?? '')
  /** Which of the songs that were opened the newest version is from. */
  let ranFrom = $state(0)
  let written = $state(tempoIn(first.song.text))
  /** What is on the screen now. */
  let text = $state(first.song.text)
  const counted = { versions: 0 }

  // ── Playing ─────────────────────────────────────────────────────────────────

  /** What the song starts with, for when nothing plays. */
  let start = $state.raw<SoundingBar>()
  const rooms = roomsFor(event => { if (!preview.takes(event)) tellShow(event) })
  const preview = createPreview(() => rooms, bar => {
    start = bar
    if (sounding.bar === undefined) editor.showing(bar.version)
  })

  const doShow: { readonly [Type in ShowEffect['type']]: (effect: Extract<ShowEffect, { readonly type: Type }>) => void } = {
    ask: ({ room, asked, within }) => { rooms.ask(room, asked, within) },
    dismiss: ({ room }) => { rooms.dismiss(room) },
    play: ({ take, lines }) => { outside.play(take, lines, event => { tellShow({ type: 'engine', take, event }) }) },
    send: ({ take, lines }) => { outside.send(take, lines) },
    fade: outside.stop,
    silence: outside.silence,
  }

  const status = $derived(statusOf(show))
  const problem = $derived(show.trouble === undefined ? undefined : explain(show.trouble, show.stage.is === 'playing'))

  const tellShow = (event: ShowEvent): void => {
    const [before, was] = [show, status]
    const [next, effects] = conduct(show, event)
    show = next
    effects.forEach(effect => { (doShow[effect.type] as (effect: ShowEffect) => void)(effect) })
    const heard = heardIn(next)
    if (heard !== heardIn(before)) {
      sounding.hear(heard)
      if (heard !== undefined) editor.showing(heard.version)
    }
    if (next.trouble !== before.trouble) tellTrouble(next.trouble)
    else news = newsOf(was, status) ?? news
  }

  const tellTrouble = (trouble: Trouble | undefined): void => {
    editor.pointOut(trouble?.version ?? 0, trouble?.line)
    if (problem !== undefined) news = spoken(problem)
    if (trouble?.from === 'edit') void showMistake(trouble)
  }

  /** Once the problem is on the screen, because that leaves less room for the code. */
  const showMistake = async ({ version = 0, line }: Trouble): Promise<void> => {
    await tick()
    if (line !== undefined) editor.reveal(version, line)
  }

  const run = (): void => {
    const version = ++counted.versions
    const { folder } = desk.song
    ranFrom = desk.opened
    hasEdits = false
    editor.closeList()
    tellShow({ type: 'run', song: { version, code: editor.mark(version), ...(folder === undefined ? {} : { folder }) } })
  }

  // ── The song and its file ───────────────────────────────────────────────────

  const check = soonAfter(() => {
    const text = editor.text()
    tellDesk({ type: 'rests', text })
    if (hands.isWaiting()) check.soon()
    else hasEdits = text !== newestOf(show)?.code
    written = tempoIn(text)
    look()
    outside.keepWork(desk.song.name, desk.isUnsaved ? text : undefined).catch((error: unknown) => { tellDesk({ type: 'failed', text: reasonOf(error) }) })
  })

  const editor = createSongEditor({
    text: first.song.text,
    label: 'Song',
    onedit: () => {
      hasEdits = true
      text = editor.text()
      tellDesk({ type: 'edited' })
      check.soon()
    },
    onmore: id => { guide.open(id) },
    ...(help === undefined ? {} : { help }),
  })
  const guide = createGuide(editor)
  const sounding = followSound(editor.light)

  const fetchFrom: { readonly [From in Destination['from']]: (to: Extract<Destination, { readonly from: From }>) => Promise<OpenedSong | undefined> } = {
    file: outside.openSong,
    new: async () => {
      await outside.newSong()
      return newSong()
    },
    example: async ({ name }) => {
      await outside.newSong()
      const example = EXAMPLES.find(one => one.name === name)
      return example === undefined ? undefined : { name, text: example.text }
    },
  }

  const doDesk: { readonly [Type in DeskEffect['type']]: (effect: Extract<DeskEffect, { readonly type: Type }>) => Promise<DeskEvent | undefined> } = {
    fetch: async ({ to }) => {
      const song = await (fetchFrom[to.from] as (to: Destination) => Promise<OpenedSong | undefined>)(to)
      return song === undefined ? undefined : { type: 'opened', song }
    },
    save: async ({ as, to }) => {
      const saving = await outside.saveSong(editor.text(), desk.song.name, as)
      if (saving.type === 'cancelled') return undefined
      const then = to === undefined ? {} : { to }
      return saving.type === 'saved' ? { type: 'saved', song: saving.song, ...then } : { type: 'changed', ...then }
    },
  }

  const doForDesk = async (effect: DeskEffect): Promise<void> => {
    try {
      const event = await (doDesk[effect.type] as (effect: DeskEffect) => Promise<DeskEvent | undefined>)(effect)
      if (event !== undefined) tellDesk(event)
    } catch (error) {
      tellDesk({ type: 'failed', text: reasonOf(error) })
    }
  }

  const tellDesk = (event: DeskEvent): void => {
    const before = desk
    const [next, effects] = atDesk(desk, event)
    desk = next
    if (next.opened !== before.opened) {
      editor.open(next.song.text)
      written = tempoIn(next.song.text)
      text = next.song.text
      start = undefined
      look()
      hasEdits = true
      editor.focus()
    }
    if (next.notice !== undefined && next.notice !== before.notice) news = next.notice.text
    // Somebody may have typed while the file was written.
    if (event.type === 'saved') check.soon()
    effects.forEach(effect => { void doForDesk(effect) })
  }

  // ── What somebody can do ────────────────────────────────────────────────────

  /** Change the text for a control, which is not an edit that waits to be run. */
  const vary = (act: () => void): void => {
    const had = hasEdits
    act()
    hasEdits = had
  }

  /** What somebody typed and did not run yet stays as it is, and is still not heard. */
  const write = (inText: ReadonlyArray<TextChange>, inVersion: ReadonlyArray<TextChange>): number => {
    if (newest === undefined || inVersion.length === 0) {
      vary(() => { editor.vary(inText) })
      return counted.versions + 1
    }
    const [version, playing] = [++counted.versions, newest]
    vary(() => { editor.vary(inText, { from: playing.version, version, changes: inVersion }) })
    tellShow({ type: 'run', song: { ...playing, version, code: withChanges(playing.code, inVersion) } })
    return version
  }

  const newest = $derived(newestOf(show))
  const isSameSong = $derived(newest !== undefined && ranFrom === desk.opened)

  const tempo = $derived(isSameSong ? tempoOf(newest, sounding.bar) : written)

  const setTempo = (bpm: number): void => {
    const change = (code: string): ReadonlyArray<TextChange> => withTempo(code, bpm)
    write(change(editor.text()), newest !== undefined && isSameSong ? change(newest.code) : [])
    written = tempoIn(editor.text())
  }

  const switches = $derived(switchesIn(newest, isSameSong, text))

  const bar = $derived(sounding.bar ?? start)
  const hands = createHands({ editor, text: () => text, bar: () => bar, newest: () => isSameSong ? newest : undefined, write, release: keep => { vary(() => { editor.release(keep) }) } })

  /** Show what the song starts with, while nothing plays. */
  const look = (): void => {
    if (newest !== undefined) return
    const version = ++counted.versions
    const { folder } = desk.song
    preview.look({ code: editor.mark(version), ...(folder === undefined ? {} : { folder }) }, version)
  }
  look()

  const goTo = (to: Destination) => (): void => { tellDesk({ type: 'goes', to }) }
  const actions: Readonly<Record<Action, () => void>> = {
    run,
    stop: () => {
      tellShow({ type: 'stop' })
      look()
    },
    panic: () => {
      tellShow({ type: 'panic' })
      look()
    },
    new: goTo({ from: 'new' }),
    open: goTo({ from: 'file' }),
    save: () => { tellDesk({ type: 'saves', as: 'here' }) },
    saveAs: () => { tellDesk({ type: 'saves', as: 'another' }) },
    keys: () => { tellDesk({ type: 'shows', panel: 'keys' }) },
    explain: editor.explain,
    guide: () => { guide.open() },
  }

  return {
    editor,
    guide,
    sounding,
    hands,
    get bar() { return bar },
    get canAdd() { return hasSwitches(text) },
    get desk() { return desk },
    get status() { return isSameSong ? withEdits(status, hasEdits) : status },
    get problem() { return problem },
    get leftOut() { return leftOut(show) },
    get hasEdits() { return hasEdits },
    get switches() { return switches },
    get tempo() { return tempo },
    get canSetTempo() { return written !== undefined },
    get news() { return news },
    act: action => { actions[action]() },
    tell: tellDesk,
    setTempo,
    pick: spot => {
      const intent = intentOf(spot)
      if (intent.is === 'go') editor.goToPlace(bar?.version ?? 0, intent.to)
    },
    goToProblem: () => { if (show.trouble?.line !== undefined) editor.goTo(show.trouble.version ?? 0, show.trouble.line) },
    keep: check.now,
  }
}
