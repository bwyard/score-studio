import { entryOf, helpAt, REFERENCE, search } from '@score/reference'
import type { Entry } from '@score/reference'
import type { SongEditor } from '../editor/editor.js'
import type { Insertion } from '../editor/help.js'
import { placeFor } from './placing.js'
import { kindOfSong } from './words.js'

/** Every word of the language beside the code. Closed until somebody asks for it. */
export type Guide = {
  readonly isOpen: boolean
  /** Goes up each time somebody asks for it, also when it is there already. */
  readonly turn: number
  readonly query: string
  readonly song: ReturnType<typeof kindOfSong>
  /** What was found, the best first. Without a query, what songs use most. */
  readonly found: ReadonlyArray<Entry>
  /** The one that is being read. */
  readonly entry: Entry | undefined
  /** Open it at an entry, or at the word by the cursor. */
  readonly open: (id?: string) => void
  readonly close: () => void
  /** Close it, and leave the keyboard where it is. */
  readonly leave: () => void
  readonly look: (query: string) => void
  /** Read an entry, or with nothing go back to the list. */
  readonly read: (id?: string) => void
  readonly insert: (insertion: Insertion) => void
  /** Why nothing was inserted. Each time is another one, so that it is told again. */
  readonly refusal: { readonly text: string } | undefined
}

const OFTEN = 12

/**
 * Make the guide.
 *
 * BOUNDARY — it remembers what somebody looked for.
 *
 * @param editor - Where words are inserted, and what tells the word by the cursor.
 * @returns The guide.
 */
export const createGuide = (editor: Pick<SongEditor, 'text' | 'cursor' | 'insert' | 'focus'>): Guide => {
  let isOpen = $state(false)
  let turn = $state(0)
  let query = $state('')
  let song = $state<Guide['song']>('live')
  let id = $state<string>()
  let refusal = $state.raw<Guide['refusal']>()

  const words = $derived(REFERENCE.filter(({ songs }) => songs.includes(song)))
  const found = $derived(query.trim() === ''
    ? words.toSorted((a, b) => b.uses - a.uses).slice(0, OFTEN)
    : search(query).filter(({ songs }) => songs.includes(song)))
  const entry = $derived(id === undefined ? undefined : entryOf(id))

  const close = (): void => {
    isOpen = false
    editor.focus()
  }

  return {
    get isOpen() { return isOpen },
    get turn() { return turn },
    get query() { return query },
    get song() { return song },
    get found() { return found },
    get entry() { return entry },
    get refusal() { return refusal },
    open: asked => {
      const code = editor.text()
      song = kindOfSong(code)
      id = asked ?? helpAt(code, editor.cursor())?.id
      refusal = undefined
      isOpen = true
      turn += 1
    },
    close,
    leave: () => { isOpen = false },
    look: text => { query = text },
    read: next => {
      id = next
      refusal = undefined
    },
    insert: insertion => {
      const placed = placeFor(editor.text(), editor.cursor(), insertion)
      refusal = placed === undefined ? { text: 'Put the cursor on a sound first.' } : undefined
      if (placed === undefined) return
      editor.insert(placed.place, placed.insertion)
      editor.focus()
    },
  }
}
