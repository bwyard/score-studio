import { StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Extension } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import type { LitPlace } from '@score/studio'
import { lineNow, placesNow } from './versions.js'

/** Places in a version of the song. */
type Lit = { readonly version: number; readonly places: ReadonlyArray<LitPlace> }
type Wrong = { readonly version: number; readonly line: number }

const lit = (family: LitPlace['family']): Decoration => Decoration.mark({ class: `cm-lit cm-lit-${family}` })
const wrong = Decoration.line({ class: 'cm-wrong' })

const decorationsOf = <T>(effect: ReturnType<typeof StateEffect.define<T>>, draw: (state: EditorState, value: T) => DecorationSet) =>
  StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update: (drawn, transaction) => {
      const asked = transaction.effects.flatMap(one => one.is(effect) ? [one.value] : []).at(-1)
      return asked === undefined ? drawn.map(transaction.changes) : draw(transaction.state, asked)
    },
    provide: field => EditorView.decorations.from(field),
  })

/** Light these places up, and no others. */
export const light = StateEffect.define<Lit>()

/** Show the line with a mistake, or none. */
export const pointOut = StateEffect.define<Wrong | 'nothing'>()

export const marks: Extension = [
  decorationsOf(light, (state, { version, places }) => Decoration.set(placesNow(state, version, places).map(({ from, to, family }) => lit(family).range(from, to)))),
  decorationsOf(pointOut, (state, what) => {
    const at = what === 'nothing' ? undefined : lineNow(state, what.version, what.line)
    return at === undefined ? Decoration.none : Decoration.set(wrong.range(at))
  }),
]
