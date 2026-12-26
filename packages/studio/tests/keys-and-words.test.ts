import { describe, expect, it } from 'vitest'
import { actionFor, explain, keysOf, readEngineEvent, readLastSession, readOpenedSong, readRoomMessage, readSaving, SHORTCUTS, spoken } from '../src/index.js'
import type { Pressed } from '../src/index.js'

const press = (key: string, more: Partial<Pressed> = {}): Pressed =>
  ({ key, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...more })

describe('keys', () => {
  it('finds what each key does', () => {
    expect(actionFor(press('Enter'), false)).toBe('run')
    expect(actionFor(press('.'), false)).toBe('stop')
    expect(actionFor(press('S', { shiftKey: true }), false)).toBe('saveAs')
    expect(actionFor(press('F1', { ctrlKey: false }), false)).toBe('keys')
  })

  it('goes by what is written on the key, on every keyboard', () => {
    // An American, a German and a French one with Shift.
    expect(['>', ':', '.'].map(key => actionFor(press(key, { shiftKey: true }), false))).toEqual(['panic', 'panic', 'panic'])
    // On a Dvorak keyboard, v is where the American one has its dot.
    const onDvorak = (key: string, shiftKey = false) => actionFor({ ...press(key, { shiftKey }), code: 'Period' } as Pressed, false)
    expect([onDvorak('v'), onDvorak('V', true), onDvorak('v', true)]).toEqual([undefined, undefined, undefined])
    expect(actionFor({ ...press('.'), code: 'KeyE' } as Pressed, false)).toBe('stop')
    expect(actionFor(press('>'), false)).toBeUndefined()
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

describe('what a song says of itself', () => {
  type Change = (score: Record<string, unknown>, bar: Record<string, unknown>) => void
  const track = { id: 'kick-1', name: 'kick', silent: false, notes: [{ beat: 0, places: [{ from: 1, to: 2 }] }] }
  const answer = (change: Change = () => undefined, more: Record<string, unknown> = {}) => {
    const score = { bar: 0, bpm: 120, beats: 4, tracks: [track, { ...track, id: 'hat-1' }] }
    const bar = { plan: '{}', score }
    change(score, bar)
    return readRoomMessage({ type: 'answer', request: 1, bars: [bar], unheard: [], ...more })
  }

  const tracksWith = (count: number, notes: number, places: number) => Array.from({ length: count }, (_, i) =>
    ({ ...track, id: `t-${String(i)}`, notes: Array.from({ length: notes }, () => ({ beat: 0, places: Array.from({ length: places }, () => ({ from: 1, to: 2 })) })) }))
  const nowWith = (more: Record<string, unknown> = {}): string =>
    JSON.stringify({ seed: 5, starts: {}, rises: [], bar: 0, nextUnsent: 3, usedChance: false, ...more })

  it('is read when it is as long as a song can make it', () => {
    expect(answer()).toBeDefined()
    expect(answer(score => { score['beats'] = 1024 })).toBeDefined()
    expect(answer(score => { score['tracks'] = tracksWith(2, 2048, 4) })).toBeDefined()
    expect(answer(undefined, { now: nowWith() })).toBeDefined()
    expect(answer(undefined, { now: nowWith({ writtenSeed: 0, starts: { 'kick-1/fadeIn': 7 }, rises: ['kick-1/fadeIn'], bar: 9, nextUnsent: 3 }) })).toBeDefined()
  })

  it.each<[string, Change]>([
    ['beats without an end', score => { score['beats'] = 1e9 }],
    ['a bar without an end', score => { score['bar'] = 1e300 }],
    ['a note far away', score => { score['tracks'] = [{ ...track, notes: [{ beat: 1e9 }] }] }],
    ['a place far away', score => { score['tracks'] = [{ ...track, nameAt: { from: 0, to: 1e12 } }] }],
    ['the same track twice', score => { score['tracks'] = [track, track] }],
    ['a name without an end', score => { score['tracks'] = [{ ...track, name: 'x'.repeat(1000) }] }],
    ['more notes than there can be', score => { score['tracks'] = tracksWith(3, 1366, 0) }],
    ['more places than there can be', score => { score['tracks'] = tracksWith(2, 1100, 16) }],
    ['a plan without an end', (_, bar) => { bar['plan'] = 'x'.repeat(5_000_000) }],
  ])('is not believed with %s', (_, change) => {
    expect(answer(change)).toBeUndefined()
  })

  it.each<[string, string]>([
    ['no JSON', 'x'],
    ['nothing', 'null'],
    ['a seed nobody can have', nowWith({ seed: 1e300 })],
    ['half a seed', nowWith({ seed: 1.5 })],
    ['another written seed', nowWith({ writtenSeed: -1 })],
    ['a text for its bar', nowWith({ bar: '1' })],
    ['bars it cannot have sent', nowWith({ nextUnsent: 1000 })],
    ['swells that are no names', nowWith({ rises: [{}] })],
    ['starts that are no bars', nowWith({ starts: { a: 'b' } })],
    ['something more', nowWith({ more: 1 })],
    ['less', JSON.stringify({ seed: 5 })],
  ])('is not believed when the place where it is has %s', (_, now) => {
    expect(answer(undefined, { now })).toBeUndefined()
  })

  it('is not believed with more than there can be, and that is seen at once', () => {
    expect(answer(undefined, { now: 'x'.repeat(2_000_000) })).toBeUndefined()
    expect(answer(undefined, { bars: Array.from({ length: 9 }, () => ({})) })).toBeUndefined()
    const start = performance.now()
    const round: unknown[] = []
    round.push(round, round)
    expect(readRoomMessage({ type: 'answer', request: 1, bars: round, unheard: [] })).toBeUndefined()
    expect(readRoomMessage({ type: 'answer', request: 1, bars: Array.from({ length: 1_500_000 }, () => 1), unheard: [] })).toBeUndefined()
    expect(readRoomMessage({ type: 'answer', request: 1, bars: new Uint8Array(100_000_000), unheard: [] })).toBeUndefined()
    expect(performance.now() - start).toBeLessThan(3_000)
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
    expect(readSaving({ type: 'saved', song: { name: 'a.js', text: '' } })).toBeDefined()
    expect(readSaving({ type: 'changed' })).toEqual({ type: 'changed' })
    expect(readSaving({ type: 'saved' })).toBeUndefined()
  })
})
