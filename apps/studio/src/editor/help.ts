import { autocompletion, pickedCompletion } from '@codemirror/autocomplete'
import type { Completion } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import { hoverTooltip } from '@codemirror/view'
import type { EditorView } from '@codemirror/view'
import { withImport } from '@score/studio'

/** Something that can be written. */
export type Suggestion = {
  /** What the list says, and what is written when there is no `insert`. */
  readonly word: string
  readonly insert?: string
  /** Where the cursor goes, counted from the start of what is written. The end when it is not there. */
  readonly cursor?: number
  /** The package that a song with imports has to import the word from. */
  readonly importFrom?: string
  /** A few words about it, in the list. */
  readonly short?: string
  /** A sentence or two, next to the list. */
  readonly about?: string
}

/** What can be written at a place in the code. All of it takes the place of the text from `from` to `to`. */
export type Suggestions = { readonly from: number; readonly to: number; readonly words: ReadonlyArray<Suggestion> }

/** What a word in the code does. */
export type About = { readonly from: number; readonly to: number; readonly text: string }

/** Knows the commands of a song. Both functions get the text and a place in it, and give nothing when they know nothing. */
export type SongHelp = {
  readonly suggest: (code: string, at: number) => Suggestions | undefined
  readonly explain: (code: string, at: number) => About | undefined
}

const boxWith = (text: string): HTMLElement => {
  const box = document.createElement('div')
  box.className = 'cm-about'
  box.textContent = text
  return box
}

const write = ({ word, insert = word, cursor = insert.length, importFrom }: Suggestion) =>
  (view: EditorView, picked: Completion, from: number, to: number): void => {
    const { state } = view
    const imports = importFrom === undefined ? [] : withImport(state.doc.toString(), word, importFrom)
    const changes = state.changes([...imports, { from, to, insert }])
    view.dispatch({
      changes,
      selection: { anchor: changes.mapPos(from, -1) + cursor },
      scrollIntoView: true,
      userEvent: 'input.complete',
      annotations: pickedCompletion.of(picked),
    })
  }

const inList = (suggestion: Suggestion): Completion => ({
  label: suggestion.word,
  apply: write(suggestion),
  ...(suggestion.short === undefined ? {} : { detail: suggestion.short }),
  ...(suggestion.about === undefined ? {} : { info: suggestion.about }),
})

/**
 * Show help while somebody writes.
 *
 * Nothing in the list is chosen until somebody goes to it with the arrow keys, so Enter is a new line for everybody who
 * just types on.
 *
 * @param help - What knows the commands.
 * @returns The part of the editor that asks it.
 */
export const songHelp = ({ suggest, explain }: SongHelp): Extension => [
  autocompletion({
    override: [({ state, pos }) => {
      const found = suggest(state.doc.toString(), pos)
      return found === undefined ? null : { from: found.from, to: found.to, options: found.words.map(inList) }
    }],
    icons: false,
    selectOnOpen: false,
    // Keys may work at once, because none of them picks by accident.
    interactionDelay: 0,
  }),
  hoverTooltip(({ state }, pos) => {
    const found = explain(state.doc.toString(), pos)
    return found === undefined ? null : { pos: found.from, end: found.to, above: true, create: () => ({ dom: boxWith(found.text) }) }
  }),
]
