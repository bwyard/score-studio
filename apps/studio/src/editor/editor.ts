import { closeBrackets, closeBracketsKeymap, closeCompletion } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands'
import { javascriptLanguage } from '@codemirror/lang-javascript'
import { bracketMatching, indentOnInput } from '@codemirror/language'
import { search, searchKeymap } from '@codemirror/search'
import { ChangeSet, EditorState, Transaction } from '@codemirror/state'
import type { Extension, Text } from '@codemirror/state'
import { EditorView, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import type { LitPlace, Place, TextChange } from '@score/studio'
import { explainHere, helpIn, writeInto } from './help.js'
import type { Insertion, Range, SongHelp } from './help.js'
import { look } from './look.js'
import { light, marks, pointOut } from './marks.js'
import { asVersion, lineNow, markVersion, placesNow, placeThen, remembering, showVersion, varied } from './versions.js'
import type { Variation } from './versions.js'

export type SongEditor = {
  /** Put the editor in an element. Gives what takes it out again. */
  readonly mount: (element: HTMLElement) => () => void
  readonly text: () => string
  /** Show another song. Nothing of the one before it can be undone or lights up any more. */
  readonly open: (text: string) => void
  /** Remember the text as a version, so that its places can be found while somebody types on. Gives that text. */
  readonly mark: (version: number) => string
  /** Change the text, and make the same change to a version that plays, if there is one. */
  readonly vary: (changes: ReadonlyArray<TextChange>, variation?: Variation) => void
  readonly light: (version: number, places: ReadonlyArray<LitPlace>) => void
  /** Mark the line with a mistake, or no line. */
  readonly pointOut: (version: number, line: number | undefined) => void
  /** Scroll to a line of a version, and leave the cursor where it is. */
  readonly reveal: (version: number, line: number) => void
  /** Put the cursor on a line of a version. */
  readonly goTo: (version: number, line: number) => void
  /** Put the cursor in front of a place of a version. When it is gone, the cursor stays where it is. */
  readonly goToPlace: (version: number, place: Place) => void
  /** This version is on the screen, so its places are kept until another one is. */
  readonly showing: (version: number) => void
  /** Put the cursor in front of a place of the text as it is now. */
  readonly show: (place: Place) => void
  /** Where a place of a version is now, or `undefined` when it is gone. */
  readonly placeNow: (version: number, place: Place) => Place | undefined
  /** Where a place of the text was in a version, or `undefined` when it was not there. */
  readonly placeThen: (version: number, place: Place) => Place | undefined
  /** From here on every change is one step to undo, until {@link SongEditor.release}. */
  readonly hold: () => void
  /** Without `keep` the text goes back to how it was. */
  readonly release: (keep: boolean) => void
  readonly focus: () => void
  /** Take away the list of words. */
  readonly closeList: () => void
  /** Where the cursor is, in characters from the start. */
  readonly cursor: () => number
  /** Say what the word by the cursor does. */
  readonly explain: () => void
  /** Write something in place of a part of the text. */
  readonly insert: (place: Range, insertion: Insertion) => void
}

export type SongEditorOptions = {
  readonly text: string
  /** What a screen reader calls the editor. */
  readonly label: string
  readonly onedit: () => void
  readonly help?: SongHelp
  /** Somebody wants to read all about a word. */
  readonly onmore?: (id: string) => void
}

const nobody = (): void => undefined

/** Tab is not here, because it leaves the editor. */
const keys = keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap])

const extensionsFor = ({ label, onedit, help, onmore = nobody }: SongEditorOptions): Extension => [
  lineNumbers(), highlightActiveLineGutter(), history(), indentOnInput(), bracketMatching(), closeBrackets(), search(), keys,
  javascriptLanguage, look, remembering, marks,
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({ 'aria-label': label, tabindex: '0' }),
  EditorView.updateListener.of(({ docChanged, transactions }) => {
    if (docChanged && transactions.length > 0) onedit()
  }),
  ...(help === undefined ? [] : [helpIn(help, onmore)]),
]

/**
 * Make an editor for songs.
 *
 * It lives in a shadow root, because there it needs no inline styles, which the policy of the window forbids.
 *
 * BOUNDARY — it owns a part of the page.
 *
 * @param options - The text, and what to tell.
 * @returns What can be done with it.
 */
export const createSongEditor = (options: SongEditorOptions): SongEditor => {
  /** What changed since something is held, and the text before that. */
  const held: { since?: { readonly doc: Text; readonly changes: ChangeSet } } = {}
  const extensions = [
    extensionsFor(options),
    EditorView.updateListener.of(({ changes }) => {
      if (held.since !== undefined) held.since = { ...held.since, changes: held.since.changes.compose(changes) }
    }),
  ]
  const stateOf = (doc: string): EditorState => EditorState.create({ doc, extensions })
  const host = document.createElement('div')
  host.className = 'h-full'
  const root = host.attachShadow({ mode: 'open' })
  const view = new EditorView({ state: stateOf(options.text), root, parent: root })
  return {
    mount: element => {
      element.append(host)
      view.requestMeasure()
      return () => { host.remove() }
    },
    text: () => view.state.doc.toString(),
    open: text => {
      delete held.since
      view.setState(stateOf(text))
    },
    mark: version => {
      const known = asVersion(view.state, version)
      view.dispatch({ effects: markVersion.of(known) })
      return known.doc.toString()
    },
    vary: (changes, variation) => {
      const known = variation === undefined ? undefined : varied(view.state, variation, changes)
      view.dispatch({ changes: [...changes], ...(held.since === undefined ? {} : { annotations: Transaction.addToHistory.of(false) }) })
      if (known !== undefined) view.dispatch({ effects: markVersion.of(known) })
    },
    light: (version, places) => { view.dispatch({ effects: light.of({ version, places }) }) },
    pointOut: (version, line) => { view.dispatch({ effects: pointOut.of(line === undefined ? 'nothing' : { version, line }) }) },
    reveal: (version, line) => {
      const at = lineNow(view.state, version, line)
      if (at !== undefined) view.dispatch({ effects: EditorView.scrollIntoView(at, { yMargin: 40 }) })
    },
    goTo: (version, line) => {
      const at = lineNow(view.state, version, line)
      if (at !== undefined) view.dispatch({ selection: { anchor: at }, scrollIntoView: true })
      view.focus()
    },
    goToPlace: (version, place) => {
      const [now] = placesNow(view.state, version, [place])
      if (now !== undefined) view.dispatch({ selection: { anchor: now.from }, effects: EditorView.scrollIntoView(now.from, { y: 'nearest', yMargin: 40 }) })
      view.focus()
    },
    showing: version => { view.dispatch({ effects: showVersion.of(version) }) },
    show: ({ from }) => {
      view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'nearest', yMargin: 40 }) })
      view.focus()
    },
    placeNow: (version, place) => placesNow(view.state, version, [place])[0],
    placeThen: (version, place) => placeThen(view.state, version, place),
    hold: () => { held.since ??= { doc: view.state.doc, changes: ChangeSet.empty(view.state.doc.length) } },
    release: keep => {
      const { since } = held
      if (since === undefined) return
      delete held.since
      // The steps in between are taken out, and all of them put back as one.
      view.dispatch({ changes: since.changes.invert(since.doc), annotations: Transaction.addToHistory.of(false) })
      if (keep) view.dispatch({ changes: since.changes, annotations: isolateHistory.of('full') })
    },
    focus: () => { view.focus() },
    closeList: () => { closeCompletion(view) },
    cursor: () => view.state.selection.main.head,
    explain: () => { if (options.help !== undefined) explainHere(view, options.help, options.onmore ?? nobody) },
    insert: (place, insertion) => { writeInto(view, place, insertion) },
  }
}
