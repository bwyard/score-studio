import { autocompletion } from '@codemirror/autocomplete'
import { hoverTooltip } from '@codemirror/view'
import type { Extension } from '@codemirror/state'

/** A word that can be written. */
export type Suggestion = {
  readonly word: string
  /** A few words about it, in the list. */
  readonly short?: string
  /** A sentence or two, next to the list. */
  readonly about?: string
}

/** The words for a place in the code. `from` is where the word that is being written starts. */
export type Suggestions = { readonly from: number; readonly words: ReadonlyArray<Suggestion> }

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

/**
 * Show help while somebody writes.
 *
 * @param help - What knows the commands.
 * @returns The part of the editor that asks it.
 */
export const songHelp = ({ suggest, explain }: SongHelp): Extension => [
  autocompletion({
    override: [({ state, pos }) => {
      const found = suggest(state.doc.toString(), pos)
      return found === undefined ? null : {
        from: found.from,
        options: found.words.map(({ word, short, about }) => ({
          label: word, ...(short === undefined ? {} : { detail: short }), ...(about === undefined ? {} : { info: about }),
        })),
      }
    }],
    icons: false,
  }),
  hoverTooltip(({ state }, pos) => {
    const found = explain(state.doc.toString(), pos)
    return found === undefined ? null : { pos: found.from, end: found.to, above: true, create: () => ({ dom: boxWith(found.text) }) }
  }),
]
