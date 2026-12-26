import { EditorState } from '@codemirror/state'
import * as fc from 'fast-check'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createSongEditor } from '../src/editor/editor.js'
import type { SongEditorOptions } from '../src/editor/editor.js'
import { asVersion, lineNow, markVersion, placesNow, varied, versions } from '../src/editor/versions.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(unmount => { unmount() }) })

const show = (text: string, more: Partial<SongEditorOptions> = {}) => {
  const editor = createSongEditor({ text, label: 'Song', onedit: () => undefined, ...more })
  mounted.push(editor.mount(document.body))
  editor.focus()
  return editor
}

const lit = (): ReadonlyArray<string> => [...page.getByRole('textbox', { name: 'Song' }).element().querySelectorAll('.cm-lit')].map(({ textContent }) => textContent)

const stateOf = (doc: string): EditorState => {
  const state = EditorState.create({ doc, extensions: versions })
  return state.update({ effects: markVersion.of(asVersion(state, 1)) }).state
}

describe('places in a version', () => {
  const edit = fc.record({ at: fc.nat(40), length: fc.nat(5), insert: fc.string({ maxLength: 5 }) })

  it('are found again whatever was typed since, as long as nobody touched them', () => {
    fc.assert(fc.property(fc.array(edit, { maxLength: 12 }), edits => {
      const start = stateOf('// the start\nkick("STEP")\n// the end\n')
      const from = start.doc.toString().indexOf('STEP')
      const end = edits.reduce((state, { at, length, insert }) => {
        const step = state.doc.toString().indexOf('STEP')
        const [a, b] = [Math.min(at, state.doc.length), Math.min(at + length, state.doc.length)]
        const touches = b > step && a < step + 4
        return touches ? state : state.update({ changes: { from: a, to: b, insert: insert.replaceAll('STEP', '') } }).state
      }, start)
      const found = placesNow(end, 1, [{ from, to: from + 4 }])
      expect(found.map(place => end.sliceDoc(place.from, place.to))).toEqual(['STEP'])
    }))
  })

  it('are gone when they were deleted, and unknown for a version of another song', () => {
    const state = stateOf('kick("x")')
    expect(placesNow(state.update({ changes: { from: 6, to: 7 } }).state, 1, [{ from: 6, to: 7 }])).toEqual([])
    expect(placesNow(state, 2, [{ from: 6, to: 7 }])).toEqual([])
    expect(placesNow(state, 1, [{ from: 6, to: 700 }])).toEqual([])
  })

  it('are right in a version that was changed on its own, with what was typed still in the text', () => {
    const state = stateOf("kick('x')\n").update({ changes: { from: 0, insert: '// typed\n' } }).state
    const changes = [{ from: state.doc.length, to: state.doc.length, insert: "mute('kick')\n" }]
    const known = varied(state, { from: 1, version: 2, changes: [{ from: 10, to: 10, insert: "mute('kick')\n" }] }, changes)
    expect(known?.doc.toString()).toBe("kick('x')\nmute('kick')\n")
    const next = state.update({ changes }).state
    const after = next.update({ effects: markVersion.of(known!) }).state
    expect(placesNow(after, 2, [{ from: 6, to: 7 }]).map(({ from, to }) => after.sliceDoc(from, to))).toEqual(['x'])
    expect(lineNow(after, 2, 1)).toBe(9)
    expect(varied(state, { from: 9, version: 2, changes: [] }, [])).toBeUndefined()
  })

  it('know their line until that is deleted', () => {
    const state = stateOf('one\ntwo\nthree')
    expect(lineNow(state.update({ changes: { from: 0, insert: 'zero\n' } }).state, 1, 2)).toBe(9)
    expect(lineNow(state.update({ changes: { from: 3, to: 9 } }).state, 1, 2)).toBeUndefined()
    expect(lineNow(state, 1, 9)).toBeUndefined()
  })
})

describe('the editor', () => {
  it('lights up places of the version that plays, and nothing after another song is opened', () => {
    const editor = show("kick('x ~')")
    editor.mark(1)
    editor.light(1, [{ from: 6, to: 7 }])
    expect(lit()).toEqual(['x'])
    editor.open("kick('x ~')")
    editor.light(1, [{ from: 6, to: 7 }])
    expect(lit()).toEqual([])
  })

  it('says that somebody typed, and not that a song was opened or a light went on', async () => {
    const onedit = vi.fn()
    const editor = show('a', { onedit })
    editor.open('b')
    editor.mark(1)
    editor.light(1, [{ from: 0, to: 1 }])
    expect(onedit).not.toHaveBeenCalled()
    await userEvent.keyboard('c')
    expect(onedit).toHaveBeenCalledOnce()
    expect(editor.text()).toBe('cb')
  })

  it('offers words and explains them, when it is given something that knows them', async () => {
    const suggest = vi.fn((code: string, at: number) => ({ from: at - 1, words: [{ word: `${code}ick`, short: 'a drum', about: 'A low drum.' }] }))
    const editor = show('', { help: { suggest, explain: () => ({ from: 0, to: 4, text: 'A low drum.' }) } })
    await userEvent.keyboard('k')
    await expect.element(page.getByRole('option', { name: /^kick/ })).toBeVisible()
    // The list takes no key in its first moments, so that nobody picks by accident.
    await expect.poll(async () => { await userEvent.keyboard('{Enter}'); return editor.text().trim() }).toBe('kick')
    expect(suggest).toHaveBeenCalledWith('k', 1)
  })
})
