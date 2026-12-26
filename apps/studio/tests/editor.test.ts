import { EditorState } from '@codemirror/state'
import * as fc from 'fast-check'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import '../src/app.css'
import { createSongEditor } from '../src/editor/editor.js'
import type { SongEditorOptions } from '../src/editor/editor.js'
import type { About, Suggestion } from '../src/editor/help.js'
import { asVersion, lineNow, markVersion, placesNow, remembering, varied } from '../src/editor/versions.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(unmount => { unmount() }) })

const show = (text: string, more: Partial<SongEditorOptions> = {}) => {
  const editor = createSongEditor({ text, label: 'Song', onedit: () => undefined, ...more })
  const window = document.createElement('div')
  window.style.height = '400px'
  document.body.append(window)
  const unmount = editor.mount(window)
  mounted.push(() => { unmount(); window.remove() })
  editor.focus()
  return editor
}

const lit = (): ReadonlyArray<string> => [...page.getByRole('textbox', { name: 'Song' }).element().querySelectorAll('.cm-lit')].map(({ textContent }) => textContent)

const stateOf = (doc: string): EditorState => {
  const state = EditorState.create({ doc, extensions: remembering })
  return state.update({ effects: markVersion.of(asVersion(state, 1)) }).state
}

describe('places in a version', () => {
  const edit = fc.record({ at: fc.nat(40), length: fc.nat(5), insert: fc.string({ maxLength: 5 }) })

  it('are found again whatever was typed since, as long as nobody touched them', async () => {
    await fc.assert(fc.property(fc.array(edit, { maxLength: 12 }), edits => {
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
    expect(placesNow(state, 1, [{ from: 6, to: 700 }, { from: 700, to: 6 }])).toEqual([])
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
    editor.light(1, [{ from: 6, to: 7, family: 'kick' }])
    expect(lit()).toEqual(['x'])
    editor.open("kick('x ~')")
    editor.light(1, [{ from: 6, to: 7, family: 'kick' }])
    expect(lit()).toEqual([])
  })

  it('says that somebody typed, and not that a song was opened or a light went on', async () => {
    const onedit = vi.fn()
    const editor = show('a', { onedit })
    editor.open('b')
    editor.mark(1)
    editor.light(1, [{ from: 0, to: 1, family: 'kick' }])
    expect(onedit).not.toHaveBeenCalled()
    await userEvent.keyboard('c')
    expect(onedit).toHaveBeenCalledOnce()
    expect(editor.text()).toBe('cb')
  })

  const drum = { word: 'kick', insert: "kick('')", cursor: 6, short: 'a drum', details: { texts: ['A low drum, as in `x*4`.'], example: "kick('x*4')" } }
  const helpWith = (word: Suggestion, back = 1) => ({
    suggest: vi.fn((_: string, at: number) => ({ from: at - back, to: at, words: [word] })),
    explain: vi.fn((_: string, _at: number): About | undefined => ({ from: 0, to: 4, id: 'kick', title: 'kick', texts: ['A low drum.'], warning: 'It does nothing here.' })),
  })
  const announced = (): string => page.getByRole('textbox', { name: 'Song' }).element().closest('.cm-editor')?.querySelector('[aria-live]')?.textContent ?? ''

  it('offers words and writes the one that somebody goes to, with the cursor where it is needed', async () => {
    const help = helpWith(drum)
    const editor = show('', { help })
    await userEvent.keyboard('k')
    await expect.element(page.getByRole('option', { name: /^kick/ })).toBeVisible()
    expect(help.suggest).toHaveBeenCalledWith('k', 1, false)
    expect(announced()).toBe('1 suggestion')
    await expect.element(page.getByText('A low drum, as in x*4.')).not.toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByText('A low drum, as in x*4.')).toBeVisible()
    await userEvent.keyboard('{Enter}')
    expect(editor.text()).toBe("kick('')")
    await userEvent.keyboard('x')
    expect(editor.text()).toBe("kick('x')")
  })

  it('makes a new line with Enter when nobody went to a word', async () => {
    const editor = show('', { help: helpWith(drum) })
    await userEvent.keyboard('k')
    await expect.element(page.getByRole('option', { name: /^kick/ })).toBeVisible()
    await userEvent.keyboard('{Enter}')
    expect(editor.text()).toBe('k\n')
  })

  it('can be asked for words, and says so to what knows them', async () => {
    const help = helpWith(drum, 0)
    show('', { help })
    await userEvent.keyboard('{Control>} {/Control}')
    await expect.element(page.getByRole('option', { name: /^kick/ })).toBeVisible()
    expect(help.suggest).toHaveBeenCalledWith('', 0, true)
  })

  it('explains the word by the cursor until somebody goes on, and leads to more', async () => {
    const onmore = vi.fn()
    const help = helpWith(drum)
    const editor = show('kick()', { help, onmore })
    editor.explain()
    await expect.element(page.getByText('A low drum.')).toBeVisible()
    expect(announced()).toBe('kick. A low drum. It does nothing here.')
    await page.getByRole('button', { name: 'Read more' }).click()
    expect(onmore).toHaveBeenCalledWith('kick')
    editor.focus()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('A low drum.')).not.toBeInTheDocument()
    help.explain.mockReturnValue(undefined)
    editor.explain()
    await expect.element(page.getByText(/Put the cursor on a word/)).toBeVisible()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(page.getByText(/Put the cursor on a word/)).not.toBeInTheDocument()
  })

  it('writes in place of a part of the text, with the cursor in it', () => {
    const editor = show("kick('x').")
    editor.insert({ from: 9, to: 10 }, { text: '.vol()', cursor: 5 })
    expect(editor.text()).toBe("kick('x').vol()")
    expect(editor.cursor()).toBe(14)
  })

  it('takes back what was typed after it first, and then all of it', async () => {
    const editor = show("kick('x')")
    editor.insert({ from: 9, to: 9 }, { text: '.vol()', cursor: 5 })
    await userEvent.keyboard('1')
    expect(editor.text()).toBe("kick('x').vol(1)")
    await userEvent.keyboard('{Control>}z{/Control}')
    expect(editor.text()).toBe("kick('x').vol()")
    await userEvent.keyboard('{Control>}z{/Control}')
    expect(editor.text()).toBe("kick('x')")
  })

  it('takes a word with Tab only when somebody went to it', async () => {
    const editor = show('', { help: helpWith(drum) })
    await userEvent.keyboard('k')
    await expect.element(page.getByRole('option', { name: /^kick/ })).toBeVisible()
    await userEvent.keyboard('{ArrowDown}{Tab}')
    expect(editor.text()).toBe("kick('')")
    await userEvent.keyboard('k')
    await expect.element(page.getByRole('option', { name: /^kick/ })).toBeVisible()
    await userEvent.keyboard('{Tab}')
    expect(editor.text()).toBe("kick('k')")
    expect(document.activeElement?.shadowRoot ?? null).toBeNull()
  })

  it('explains the last command when the cursor is behind it', () => {
    const help = helpWith(drum)
    help.explain.mockReturnValueOnce(undefined)
    const editor = show("kick('x').vol(.5)", { help })
    editor.insert({ from: 17, to: 17 }, { text: ' ' })
    editor.explain()
    expect(help.explain.mock.calls).toEqual([["kick('x').vol(.5) ", 18], ["kick('x').vol(.5) ", 10]])
  })

  it('imports a word that the song has not imported yet', async () => {
    const start = "import { Song } from '@score/dsl'\n"
    const editor = show(start, { help: helpWith({ word: 'Kick', insert: 'Kick()', cursor: 5, importFrom: '@score/dsl' }) })
    await userEvent.keyboard('{Control>}{End}{/Control}K')
    await expect.element(page.getByRole('option', { name: 'Kick' })).toBeVisible()
    await userEvent.keyboard('{ArrowDown}{Enter}4')
    expect(editor.text()).toBe("import { Song, Kick } from '@score/dsl'\nKick(4)")
  })
})
