import { describe, expect, it } from 'vitest'
import { atDesk, openDesk } from '../src/index.js'
import type { Desk, DeskEvent } from '../src/index.js'

const FIRST = { name: 'new-song.js', text: "kick('x*4')" }
const FILE = { name: 'set.js', folder: '/songs', text: 'from the file' }
const fresh = openDesk(undefined, FIRST)
const after = (desk: Desk, ...events: ReadonlyArray<DeskEvent>): Desk => events.reduce((now, event) => atDesk(now, event)[0], desk)
const effectsOf = (desk: Desk, event: DeskEvent) => atDesk(desk, event)[1]
const EDITED: DeskEvent = { type: 'edited' }

describe('starting', () => {
  it('shows a song to somebody who was never here', () => {
    expect(fresh).toEqual({ song: FIRST, saved: FIRST.text, isUnsaved: false, opened: 0 })
  })

  it('opens the last file as it is', () => {
    expect(openDesk({ song: FILE }, FIRST)).toEqual({ song: FILE, saved: FILE.text, isUnsaved: false, opened: 0 })
  })

  it('brings unsaved work back, and says so', () => {
    const back = openDesk({ song: { ...FILE, text: 'more' }, saved: 'from the file' }, FIRST)
    expect(openDesk({ song: FIRST }, FIRST).notice?.text).toBe('Your unsaved changes to new-song are back.')
    expect(back).toMatchObject({ saved: 'from the file', isUnsaved: true, notice: { text: 'Your unsaved changes to set.js are back.' } })
    expect(openDesk({ song: FIRST }, FIRST)).toMatchObject({ isUnsaved: true })
  })
})

describe('going to another song', () => {
  it('goes at once when everything is saved', () => {
    expect(effectsOf(fresh, { type: 'goes', to: { from: 'file' } })).toEqual([{ type: 'fetch', to: { from: 'file' } }])
  })

  it('asks first when something is not saved', () => {
    const asked = after(fresh, EDITED, { type: 'goes', to: { from: 'new' } })
    expect(asked.panel).toEqual({ is: 'leaving', to: { from: 'new' } })
    expect(effectsOf(asked, { type: 'leaves', how: 'discard' })).toEqual([{ type: 'fetch', to: { from: 'new' } }])
    expect(effectsOf(asked, { type: 'leaves', how: 'save' })).toEqual([{ type: 'save', as: 'here', to: { from: 'new' } }])
    expect(after(asked, { type: 'closes' })).toMatchObject({ isUnsaved: true, song: FIRST })
    expect(after(asked, { type: 'closes' }).panel).toBeUndefined()
  })

  it('goes on after the song is saved', () => {
    expect(effectsOf(after(fresh, EDITED), { type: 'saved', song: FILE, to: { from: 'new' } })).toEqual([{ type: 'fetch', to: { from: 'new' } }])
  })

  it('has nothing to answer when nobody asked', () => {
    expect(atDesk(fresh, { type: 'leaves', how: 'save' })).toEqual([fresh, []])
  })

  it('gives the editor another song', () => {
    expect(after(fresh, EDITED, { type: 'opened', song: FILE })).toEqual({ song: FILE, saved: FILE.text, isUnsaved: false, opened: 1 })
  })
})

describe('the mark of unsaved work', () => {
  const rests = (text: string): DeskEvent => ({ type: 'rests', text })

  it('is there from the first letter, and goes when the text is as it was', () => {
    expect(after(fresh, EDITED)).toMatchObject({ isUnsaved: true })
    expect(after(fresh, EDITED, rests('more'))).toMatchObject({ isUnsaved: true })
    expect(after(fresh, EDITED, rests(FIRST.text))).toMatchObject({ isUnsaved: false })
  })

  it('stays on work that came back without a file, because only that has it', () => {
    expect(after(openDesk({ song: FIRST }, FIRST), EDITED, rests(FIRST.text))).toMatchObject({ isUnsaved: true })
  })

  it('takes the word that it is saved away, but not a problem', () => {
    expect(after(fresh, { type: 'saved', song: FILE }, EDITED).notice).toBeUndefined()
    expect(after(fresh, { type: 'failed', text: 'The disk is full.' }, EDITED).notice?.text).toBe('The disk is full.')
  })
})

describe('saving', () => {
  it('takes the mark away and says it', () => {
    const saved = after(fresh, EDITED, { type: 'saved', song: FILE })
    expect(saved).toMatchObject({ isUnsaved: false, saved: FILE.text, notice: { kind: 'done', text: 'Saved set.js.' } })
    expect(saved.opened).toBe(0)
  })

  it('keeps the mark when it fails, and says why', () => {
    const failed = after(fresh, EDITED, { type: 'saves', as: 'here' }, { type: 'failed', text: 'The disk is full.' })
    expect(failed).toMatchObject({ isUnsaved: true, notice: { kind: 'problem', text: 'The disk is full.' } })
    expect(effectsOf(fresh, { type: 'saves', as: 'another' })).toEqual([{ type: 'save', as: 'another' }])
  })
})

describe('a file that another program changed', () => {
  const asked = after(fresh, EDITED, { type: 'saves', as: 'here' }, { type: 'changed' })

  it('is asked about, and stays as it is until somebody answers', () => {
    expect(asked).toMatchObject({ panel: { is: 'changed' }, isUnsaved: true })
    expect(effectsOf(asked, { type: 'saves', as: 'here' })).toEqual([{ type: 'save', as: 'here' }])
    expect(after(asked, { type: 'closes' })).toMatchObject({ isUnsaved: true })
    expect(atDesk(fresh, { type: 'settles', how: 'over' })).toEqual([fresh, []])
  })

  it('is replaced, or the song gets a file of its own', () => {
    expect(effectsOf(asked, { type: 'settles', how: 'over' })).toEqual([{ type: 'save', as: 'over' }])
    expect(effectsOf(asked, { type: 'settles', how: 'another' })).toEqual([{ type: 'save', as: 'another' }])
  })

  it('is asked about on the way to another song, and the way goes on', () => {
    const leaving = after(fresh, EDITED, { type: 'changed', to: { from: 'new' } })
    expect(effectsOf(leaving, { type: 'settles', how: 'over' })).toEqual([{ type: 'save', as: 'over', to: { from: 'new' } }])
  })
})

describe('what is known about the file', () => {
  it('stays when a panel opens and closes', () => {
    const looked = after(fresh, EDITED, { type: 'shows', panel: 'keys' }, { type: 'closes' })
    expect(looked).toEqual({ song: FIRST, saved: FIRST.text, isUnsaved: true, opened: 0 })
  })

  it('stays when the word that it is saved goes', () => {
    const edited = after(fresh, { type: 'saved', song: FILE }, EDITED)
    expect(edited).toEqual({ song: FILE, saved: FILE.text, isUnsaved: true, opened: 0 })
  })

  it('no longer says that unsaved work is back once somebody goes on with it', () => {
    const back = openDesk({ song: { ...FILE, text: 'more' }, saved: 'from the file' }, FIRST)
    expect(after(back, EDITED)).toEqual({ song: { ...FILE, text: 'more' }, saved: 'from the file', isUnsaved: true, opened: 0 })
  })

  it('marks a text that rests as another one, also when no letter was seen', () => {
    expect(after(fresh, { type: 'rests', text: 'more' })).toMatchObject({ isUnsaved: true })
  })

  it('has nothing to do after a song is saved and nobody wants to leave', () => {
    expect(effectsOf(after(fresh, EDITED), { type: 'saved', song: FILE })).toEqual([])
  })
})

it('shows one panel at a time', () => {
  expect(after(fresh, { type: 'shows', panel: 'keys' }, { type: 'shows', panel: 'examples' }).panel).toEqual({ is: 'examples' })
})
