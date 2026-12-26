import { describe, expect, it } from 'vitest'
import { actionFor, explain, keysOf, readEngineEvent, readLastSession, readOpenedSong, readRoomMessage, SHORTCUTS, spoken } from '../src/index.js'
import type { Pressed } from '../src/index.js'

const press = (key: string, more: Partial<Pressed> = {}): Pressed =>
  ({ key, code: '', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...more })

describe('keys', () => {
  it('finds what each key does', () => {
    expect(actionFor(press('Enter'), false)).toBe('run')
    expect(actionFor(press('.', { code: 'Period' }), false)).toBe('stop')
    expect(actionFor(press('>', { code: 'Period', shiftKey: true }), false)).toBe('panic')
    expect(actionFor(press('S', { shiftKey: true }), false)).toBe('saveAs')
    expect(actionFor(press('F1', { ctrlKey: false }), false)).toBe('keys')
  })

  it('leaves other keys to the editor', () => {
    expect(actionFor(press('s', { ctrlKey: false }), false)).toBeUndefined()
    expect(actionFor(press('s', { altKey: true }), false)).toBeUndefined()
    expect(actionFor(press('z'), false)).toBeUndefined()
    expect(actionFor(press('s', { metaKey: true }), false)).toBeUndefined()
  })

  it('has Cmd on a Mac', () => {
    expect(actionFor(press('s', { ctrlKey: false, metaKey: true }), true)).toBe('save')
    expect(actionFor(press('s'), true)).toBeUndefined()
    expect(keysOf('saveAs', true)).toEqual(['Cmd', 'Shift', 'S'])
    expect(keysOf('keys', true)).toEqual(['F1'])
    expect(keysOf('run', false)).toEqual(['Ctrl', 'Enter'])
  })

  it('has no key twice', () => {
    expect(new Set(SHORTCUTS.map(({ key, shift }) => `${key} ${String(shift)}`)).size).toBe(SHORTCUTS.length)
  })
})

describe('words', () => {
  it('says what still works and what to do', () => {
    const mistake = { from: 'edit', message: 'kik is not defined', line: 3 } as const
    expect(explain(mistake, true)).toMatchObject({ line: 3, next: expect.stringContaining('plays on') as string })
    expect(explain({ ...mistake, message: "Can't find variable: kik" }, true).message).toBe(explain(mistake, true).message)
    expect(explain(mistake, false).next).toContain('press Play')
    expect(spoken(explain(mistake, false))).toBe('This version does not play. Line 3: There is no kik. Check how it is spelled. Change the song and press Play.')
    expect(spoken(explain({ from: 'sound', message: 'the device is gone.' }, false))).toBe('The sound stopped. the device is gone. Press Play to start again.')
    expect(explain({ from: 'song', message: 'x' }, true).next).toContain('repeats')
  })
})

describe('what comes over a border', () => {
  it('is only believed when it has the right shape', () => {
    expect(readRoomMessage({ type: 'ready' })).toEqual({ type: 'ready' })
    expect(readRoomMessage({ type: 'ready', more: 1 })).toBeUndefined()
    expect(readRoomMessage('ready')).toBeUndefined()
    expect(readRoomMessage({ type: 'answer', request: 1, bars: [{ plan: 3 }], unheard: [] })).toBeUndefined()
    expect(readEngineEvent({ type: 'heard', bar: 1, line: 0, repeated: false })).toBeDefined()
    expect(readEngineEvent({ type: 'heard', bar: -1, line: 0, repeated: false })).toBeUndefined()
    expect(readLastSession({ song: { name: 'a', text: '' } })).toBeDefined()
    expect(readLastSession(null)).toBeUndefined()
    expect(readOpenedSong({ name: 'a.js', text: '' })).toBeDefined()
    expect(readOpenedSong(null)).toBeUndefined()
  })
})
