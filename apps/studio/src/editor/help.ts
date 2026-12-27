import {
  acceptCompletion, autocompletion, completionStatus, currentCompletions, pickedCompletion, selectedCompletion,
} from '@codemirror/autocomplete'
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { isolateHistory } from '@codemirror/commands'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, hoverTooltip, keymap, showTooltip, tooltips } from '@codemirror/view'
import type { Rect, Tooltip } from '@codemirror/view'
import { withImport } from '@score/studio'
import { callBefore } from './code.js'

/** Something that can be written. */
export type Suggestion = {
  /** What the list says, and what is written when there is no `insert`. */
  readonly word: string
  readonly insert?: string
  /** Where the cursor goes, counted from the start of what is written. The end when it is not there. */
  readonly cursor?: number
  /** The package that a song with imports has to import the word from. */
  readonly importFrom?: string
  /** What sort of word it is, or that it does nothing here. */
  readonly sort?: string
  /** Whether it does something here. */
  readonly fits?: boolean
  /** A few words about it, in the list. */
  readonly short?: string
  /** More about it, next to the list when somebody goes to it. */
  readonly details?: { readonly texts: ReadonlyArray<string>; readonly example?: string }
}

/** What can be written at a place in the code. All of it takes the place of the text from `from` to `to`. */
export type Suggestions = { readonly from: number; readonly to: number; readonly words: ReadonlyArray<Suggestion> }

/** What a word in the code does. */
export type About = {
  readonly from: number
  readonly to: number
  /** What the guide calls it. */
  readonly id: string
  readonly title: string
  readonly texts: ReadonlyArray<string>
  /** Why it does not work here. */
  readonly warning?: string
}

/** Knows the commands of a song. Both functions get the text and a place in it, and give nothing when they know nothing. */
export type SongHelp = {
  /** `isAsked` when somebody pressed the key for it, and did not only type. */
  readonly suggest: (code: string, at: number, isAsked: boolean) => Suggestions | undefined
  readonly explain: (code: string, at: number) => About | undefined
}

/** Something to write into a song. */
export type Insertion = {
  readonly text: string
  /** Where the cursor goes in it. The end when it is not there. */
  readonly cursor?: number
  /** Names that a song with imports needs for it, each with its package. */
  readonly imports?: ReadonlyArray<readonly [name: string, from: string]>
  /** It goes on a line of its own. */
  readonly isLine?: boolean
}

/** A part of the text. */
export type Range = { readonly from: number; readonly to: number }

/** Write something, with its imports, and put the cursor in it. */
export const writeInto = (view: EditorView, { from, to }: Range, { text, cursor = text.length, imports = [] }: Insertion, picked?: Completion): void => {
  const { state } = view
  const code = state.doc.toString()
  const changes = state.changes([...imports.flatMap(([name, pack]) => withImport(code, name, pack)), { from, to, insert: text }])
  view.dispatch({
    changes,
    selection: { anchor: changes.mapPos(from, -1) + cursor },
    scrollIntoView: true,
    userEvent: 'input.complete',
    // One undo takes back this and nothing that was typed before it.
    annotations: [isolateHistory.of('full'), ...(picked === undefined ? [] : [pickedCompletion.of(picked)])],
  })
}

// ── What is shown ─────────────────────────────────────────────────────────────

const element = (name: string, className: string, ...inside: ReadonlyArray<Node | string>): HTMLElement => {
  const made = document.createElement(name)
  made.className = className
  made.append(...inside)
  return made
}

/** A text with its code, which has backticks around it. */
const paragraph = (text: string, className = ''): HTMLElement =>
  element('p', className, ...text.split('`').map((piece, i) => i % 2 === 1 ? element('code', '', piece) : piece))

const detailsBox = ({ texts, example }: NonNullable<Suggestion['details']>): HTMLElement =>
  element('div', 'cm-about', ...texts.map(text => paragraph(text)), ...(example === undefined ? [] : [element('pre', '', example)]))

/** A completion of the editor that still knows what it was made from. */
type Offered = Completion & Pick<Suggestion, 'sort' | 'fits'>

const inList = ({ word, insert = word, cursor, importFrom, short, details, sort, fits = true }: Suggestion): Offered => ({
  label: word,
  apply: (view, picked, from, to) => {
    writeInto(view, { from, to }, {
      text: insert, ...(cursor === undefined ? {} : { cursor }), imports: importFrom === undefined ? [] : [[word, importFrom]],
    }, picked)
  },
  fits,
  ...(sort === undefined ? {} : { sort }),
  ...(short === undefined ? {} : { detail: short }),
  ...(details === undefined ? {} : { info: () => detailsBox(details) }),
})

/** The list for a place in the code. It is made again with every letter, so the arrow keys work at once. */
const listFor = (suggest: SongHelp['suggest']) => ({ state, pos, explicit }: CompletionContext): CompletionResult | null => {
  const found = suggest(state.doc.toString(), pos, explicit)
  // They are in order already.
  return found === undefined ? null : {
    from: found.from, to: found.to, options: found.words.map(inList), filter: false,
    update: (...[, , , context]) => listFor(suggest)(context),
  }
}

/** The least room, in pixels, that the details need beside the list. */
const BESIDE = 200
/** And above or below it. With less, the list alone is more use, and F2 tells the rest. */
const BEYOND = 64
/** A line of the details, and what is around all of them, in pixels. The same as in the look of the editor. */
const [LINE, AROUND] = [20, 18]

/**
 * Above or below the list there are as many whole lines as fit. The keyboard stays in the code, so nobody could scroll
 * to the others with it.
 */
const inBrief = (side: string, room: number): { style: string; class: string } =>
  ({ style: `${side}: 100%; left: 0; max-width: 100%; --lines: ${String(Math.floor((room - AROUND) / LINE))}`, class: 'cm-brief' })

/** Where the details go: beside the list when there is room, and else above or below it. They never cover it. */
const placeDetails = (...[, list, , , space]: [EditorView, Rect, Rect, Rect, Rect]): { style: string; class: string } => {
  const right = space.right - list.right
  const above = list.top - space.top
  const below = space.bottom - list.bottom
  const beyond = Math.max(above, below)
  if (right >= BESIDE) return { style: `top: 0; left: 100%; max-width: ${String(right)}px`, class: '' }
  if (list.left - space.left >= BESIDE) return { style: `top: 0; right: 100%; max-width: ${String(list.left - space.left)}px`, class: '' }
  if (beyond < BEYOND) return { style: 'display: none', class: '' }
  return inBrief(above > below ? 'bottom' : 'top', beyond)
}

/** Lists and help stay over the code and its sides, so that Run and Stop are always in reach. */
const overTheCode = tooltips({
  tooltipSpace: ({ dom }) => {
    const { top, bottom } = dom.getBoundingClientRect()
    return { top, bottom, left: 0, right: document.documentElement.clientWidth }
  },
})

const inWords = ({ title, texts, warning }: About): string => [title, ...texts, ...(warning === undefined ? [] : [warning])].join('. ').replaceAll('..', '.').replaceAll('`', '')

// ── Help with a key ───────────────────────────────────────────────────────────

const showAbout = StateEffect.define<Tooltip | null>()

/** What somebody asked about, until they go on. */
const asked = StateField.define<Tooltip | null>({
  create: () => null,
  update: (shown, { effects, docChanged, selection }) => {
    const told = effects.find(effect => effect.is(showAbout))
    if (told !== undefined) return told.value
    return docChanged || selection !== undefined ? null : shown
  },
  provide: field => showTooltip.from(field),
})

/**
 * Explain the word by the cursor, for eyes and for ears.
 *
 * @param view - The editor.
 * @param help - What knows the commands.
 * @param onmore - Somebody wants to read all of it.
 */
export const explainHere = (view: EditorView, { explain }: SongHelp, onmore: (id: string) => void): void => {
  const { state } = view
  const { head } = state.selection.main
  const code = state.doc.toString()
  const about = explain(code, head) ?? explain(code, callBefore(code, head) ?? head)
  const nothing = 'Put the cursor on a word of the song to read about it.'
  const tooltip: Tooltip = {
    pos: about?.from ?? head, above: true, create: () => ({ dom: about === undefined ? detailsBox({ texts: [nothing] }) : aboutBox(about, onmore) }),
  }
  view.dispatch({ effects: [showAbout.of(tooltip), EditorView.announce.of(about === undefined ? nothing : inWords(about))] })
}

const aboutBox = ({ id, title, texts, warning }: About, onmore: (id: string) => void): HTMLElement => {
  const more = element('button', '', 'Read more')
  more.setAttribute('type', 'button')
  // The code keeps the keyboard, which has a key of its own for this.
  more.tabIndex = -1
  more.addEventListener('click', () => { onmore(id) })
  return element('div', 'cm-about', element('strong', '', title), ...texts.map(text => paragraph(text)),
    ...(warning === undefined ? [] : [paragraph(warning, 'cm-warning')]), more)
}

/** Tab leaves the code, unless somebody went to a word of the list. */
const takeWithTab = keymap.of([{ key: 'Tab', run: view => selectedCompletion(view.state) !== null && acceptCompletion(view) }])

const closeAbout = keymap.of([{
  key: 'Escape',
  run: view => {
    if (view.state.field(asked) === null) return false
    view.dispatch({ effects: showAbout.of(null) })
    return true
  },
}])

/** Says how many there are when a list opens. A screen reader reads each when somebody goes to it. */
const countWords = EditorView.updateListener.of(({ startState, state, view }) => {
  if (completionStatus(state) !== 'active' || completionStatus(startState) === 'active') return
  const count = currentCompletions(state).length
  view.dispatch({ effects: EditorView.announce.of(count === 1 ? '1 suggestion' : `${String(count)} suggestions`) })
})

/**
 * Show help while somebody writes.
 *
 * Nothing in the list is chosen until somebody goes to it with the arrow keys, so Enter is a new line for everybody who
 * just types on.
 *
 * @param help - What knows the commands.
 * @param onmore - Somebody wants to read all about a word.
 * @returns The part of the editor that asks it.
 */
export const helpIn = ({ suggest, explain }: SongHelp, onmore: (id: string) => void): Extension => [
  autocompletion({
    override: [listFor(suggest)],
    icons: false,
    positionInfo: placeDetails,
    selectOnOpen: false,
    // Keys may work at once, because none of them picks by accident.
    interactionDelay: 0,
    addToOptions: [{ render: ({ sort = '' }: Offered) => element('span', 'cm-sort', sort), position: 90 }],
    optionClass: ({ fits }: Offered) => fits === false ? 'cm-unfit' : '',
  }),
  overTheCode,
  EditorState.phrases.of({ Completions: 'Suggestions' }),
  countWords,
  asked,
  closeAbout,
  takeWithTab,
  hoverTooltip(({ state }, pos) => {
    const about = explain(state.doc.toString(), pos)
    return about === undefined ? null : { pos: about.from, end: about.to, above: true, create: () => ({ dom: aboutBox(about, onmore) }) }
  }),
]
