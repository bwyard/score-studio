import { closeBrackets, closeBracketsKeymap, closeCompletion } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { javascriptLanguage } from '@codemirror/lang-javascript'
import { bracketMatching, indentOnInput } from '@codemirror/language'
import { search, searchKeymap } from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import type { LitPlace, Place, TextChange } from '@score/studio'
import { explainHere, helpIn, writeInto } from './help.js'
import type { Insertion, Range, SongHelp } from './help.js'
import { look } from './look.js'
import { light, marks, pointOut } from './marks.js'
import { asVersion, lineNow, markVersion, placesNow, varied, versions } from './versions.js'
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
  javascriptLanguage, look, versions, marks,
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
  const extensions = extensionsFor(options)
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
    open: text => { view.setState(stateOf(text)) },
    mark: version => {
      const known = asVersion(view.state, version)
      view.dispatch({ effects: markVersion.of(known) })
      return known.doc.toString()
    },
    vary: (changes, variation) => {
      const known = variation === undefined ? undefined : varied(view.state, variation, changes)
      view.dispatch({ changes: [...changes] })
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
    focus: () => { view.focus() },
    closeList: () => { closeCompletion(view) },
    cursor: () => view.state.selection.main.head,
    explain: () => { if (options.help !== undefined) explainHere(view, options.help, options.onmore ?? nobody) },
    insert: (place, insertion) => { writeInto(view, place, insertion) },
  }
}
