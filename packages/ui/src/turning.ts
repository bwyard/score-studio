import { createAttachmentKey } from 'svelte/attachments'
import type { Attachment } from 'svelte/attachments'

/** What a control tells while somebody turns it. */
export type Turned = {
  /** It is dragged to this place, from 0 to 1. */
  readonly onturn: (share: number) => void
  /** So many steps up or down, by the keyboard. */
  readonly onstep: (by: number) => void
  /** It is let go. Without `keep` everything since it was taken goes back to how it was. */
  readonly onrest: (keep: boolean) => void
}

type Pointer = PointerEvent & { readonly currentTarget: HTMLElement }

/** What an element needs to be turned. */
export type Handlers = {
  readonly onpointerdown: (event: Pointer) => void
  readonly onpointermove: (event: Pointer) => void
  readonly onlostpointercapture: () => void
  readonly onkeydown: (event: KeyboardEvent) => void
  readonly [attachment: symbol]: Attachment<HTMLElement>
}

/** Pixels up from one end of a knob to the other. */
const FULL = 160
/** With Shift the hand moves this much further for the same. */
const FINER = 8
const PAGE = 10
/** More steps than there are from one end to the other. */
const ALL = 1000

const KEYS: Readonly<Record<string, number>> = {
  ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: PAGE, PageDown: -PAGE, End: ALL, Home: -ALL,
}

const within = (share: number): number => Math.min(1, Math.max(0, share))

type Move = (event: Pointer, share: number, before: number) => number

/** A knob turns by moving up, from wherever it is taken. */
const upward: Move = ({ clientY, shiftKey }, share, before) => share + (before - clientY) / FULL / (shiftKey ? FINER : 1)

/** A fader goes to where the hand is. */
const across: Move = ({ clientX, currentTarget }) => {
  const { left, width } = currentTarget.getBoundingClientRect()
  return (clientX - left) / width
}

/**
 * Turn something with the mouse, a finger or the keyboard.
 *
 * BOUNDARY — it remembers how far it is turned while it is held.
 *
 * @param way - A knob is moved up and down, and a fader to a place.
 * @param shareNow - How far it is turned now, from 0 to 1.
 * @param told - Takes what somebody does.
 * @returns What to listen to on the element.
 */
export const turning = (way: 'up' | 'across', shareNow: () => number, { onturn, onstep, onrest }: Turned): Handlers => {
  const state: { held?: { share: number; y: number } } = {}
  const move = way === 'up' ? upward : across

  const turn = (event: Pointer): void => {
    if (state.held === undefined) return
    const share = within(move(event, state.held.share, state.held.y))
    state.held = { share, y: event.clientY }
    onturn(share)
  }

  const rest = (keep: boolean): void => {
    if (state.held === undefined) return
    delete state.held
    onrest(keep)
  }

  return {
    onpointerdown: event => {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      event.currentTarget.focus()
      event.preventDefault()
      state.held = { share: shareNow(), y: event.clientY }
      if (way === 'across') turn(event)
    },
    onpointermove: turn,
    onlostpointercapture: () => { rest(true) },
    // An element that goes away while it is held does not hear that it is let go.
    [createAttachmentKey()]: () => () => { rest(true) },
    onkeydown: event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const by = KEYS[event.key]
      if (event.key === 'Escape' && state.held !== undefined) rest(false)
      else if (by !== undefined) onstep(by)
      else return
      event.preventDefault()
    },
  }
}
