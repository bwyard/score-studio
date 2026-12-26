import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ScoreTrack } from '@score/studio'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-svelte'
import '../src/app.css'
import { aboutIn, EXAMPLES } from '../src/examples.js'
import { soonAfter } from '../src/keeper.js'
import Tracks from '../src/lib/sigils/Tracks.svelte'
import { tauriOutside } from '../src/outside.js'
import { randomUUID } from '../src/room/ids.js'
import { READY } from '../src/room/orders.js'
import { createRooms } from '../src/room/rooms.js'
import { openRooms } from './rooms-of-the-app.js'
import type { RoomEvent } from '../src/room/rooms.js'

describe('what an example says about itself', () => {
  it('is the first thing after its name', () => {
    expect(aboutIn('// a.js\n// A slow kick.\n')).toBe('A slow kick.')
    expect(aboutIn('// a-b.js — all of it\n//\n')).toBe('All of it')
    expect(aboutIn('// a.js: a start\n')).toBe('A start')
    expect(aboutIn("kick('x')")).toBe('')
  })

  it('is there for all ten', () => {
    expect(EXAMPLES).toHaveLength(10)
    expect(EXAMPLES.filter(({ about }) => about === '')).toEqual([])
  })
})

describe('keeping work', () => {
  afterEach(() => { vi.useRealTimers() })

  it('happens once for many letters, and also while somebody never pauses', () => {
    vi.useFakeTimers()
    const act = vi.fn()
    const { soon } = soonAfter(act)
    Array.from({ length: 10 }).forEach(() => { soon(); vi.advanceTimersByTime(100) })
    expect(act).toHaveBeenCalledTimes(3)
  })

  it('happens at once when the window goes, and only if it is needed', () => {
    const act = vi.fn()
    const { soon, now } = soonAfter(act)
    now()
    expect(act).not.toHaveBeenCalled()
    soon()
    now()
    now()
    expect(act).toHaveBeenCalledOnce()
  })
})

it('makes ids like those of a browser', () => {
  const ids = Array.from({ length: 100 }, randomUUID)
  expect(new Set(ids).size).toBe(100)
  expect(ids.every(id => /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(id))).toBe(true)
})

describe('the app around the window', () => {
  const calls: string[] = []
  const given: Record<string, unknown>[] = []
  const tauri = (answers: Readonly<Record<string, unknown>> = {}): void => {
    calls.length = 0
    given.length = 0
    Object.assign(window, { __TAURI_INTERNALS__: {
      transformCallback: () => 1,
      invoke: async (command: string, more: Record<string, unknown> = {}) => {
        // The first one is the slowest.
        await new Promise(done => { setTimeout(done, command === 'play' ? 60 : 5) })
        calls.push(command)
        given.push({ command, ...more })
        return answers[command]
      },
    } })
  }
  afterEach(() => { Reflect.deleteProperty(window, '__TAURI_INTERNALS__') })

  it('gets the bars in order, although a call can take longer than the next one', async () => {
    tauri()
    const outside = tauriOutside()
    outside.play(1, ['0'], () => undefined)
    outside.send(1, ['1'])
    outside.stop()
    await expect.poll(() => calls).toEqual(['play', 'send', 'stop'])
  })

  it('is told to be silent at once, and again after everything that was on its way', async () => {
    tauri()
    const outside = tauriOutside()
    outside.play(1, ['0'], () => undefined)
    outside.silence()
    await expect.poll(() => calls).toEqual(['silence', 'play', 'silence'])
  })

  it('can tell which song work is from, and which work is newer', async () => {
    tauri({ open_song: { name: 'a.js', folder: '/', text: '' } })
    const outside = tauriOutside()
    await outside.keepWork('a', 'one')
    await outside.keepWork('a', 'two')
    await outside.openSong()
    await outside.keepWork('a.js', 'three')
    const [one, two, opened, three] = given
    expect(two).toMatchObject({ song: one?.['song'], turn: Number(one?.['turn']) + 1 })
    expect(opened?.['song']).not.toBe(one?.['song'])
    expect(three).toMatchObject({ song: opened?.['song'], turn: Number(two?.['turn']) + 1 })
  })

  it('keeps the song when nobody chose a file', async () => {
    tauri({ open_song: null })
    const outside = tauriOutside()
    await outside.keepWork('a', 'one')
    await outside.openSong()
    await outside.keepWork('a', 'two')
    expect(given[2]?.['song']).toBe(given[0]?.['song'])
  })
})

it('says so when the tracks cannot be shown, and shows them again', async () => {
  const track = { id: 'kick-1', name: 'kick', family: 'kick' as const, silent: false, notes: [] }
  const bar = (...tracks: ReadonlyArray<typeof track>) => ({ score: { bar: 0, bpm: 120, beats: 4, tracks }, version: 1, since: 0 })
  const props = { lit: new Map<string, ReadonlyArray<number>>(), onflip: () => undefined }
  const screen = await render(Tracks, { ...props, bar: bar(track, track) })
  await expect.element(page.getByText('The tracks cannot be shown.')).toBeVisible()
  await screen.rerender({ bar: bar(track) })
  await page.getByRole('button', { name: 'Show them again' }).click()
  await expect.element(page.getByRole('listitem')).toHaveTextContent('kick 0 notes')
})

describe('the tracks', () => {
  const track = (id: string, more: Partial<ScoreTrack> = {}): ScoreTrack => ({ id, name: id, family: 'other', silent: false, notes: [{ beat: 0 }, { beat: 2 }], ...more })
  const bar = { score: { bar: 0, bpm: 120, beats: 4, tracks: [track('kick'), track('hat', { silent: true })] }, version: 1, since: 0 }
  const looksOf = (name: string) => {
    const row = page.getByRole('listitem').filter({ hasText: name }).element()
    const steps = row.querySelector('[data-steps]')!
    return { name: getComputedStyle(row.querySelector('span[title]')!).color, steps: getComputedStyle(steps).stroke, lit: row.querySelector('[data-lit]')?.getAttribute('d') ?? '' }
  }

  it('stay as they are between their notes, and only the step that is hit lights up', async () => {
    const props = { bar, onflip: () => undefined }
    const screen = await render(Tracks, { ...props, lit: new Map([['kick', [0]]]) })
    const hit = looksOf('kick')
    await screen.rerender({ lit: new Map() })
    const between = looksOf('kick')
    expect(hit.lit).toBe('M0.0000 0V1')
    expect(between).toEqual({ ...hit, lit: '' })
  })

  it('are grey only when nobody hears them', async () => {
    await render(Tracks, { bar, onflip: () => undefined, lit: new Map() })
    const [kick, hat] = [looksOf('kick'), looksOf('hat')]
    expect(kick.name).not.toBe(hat.name)
    expect(kick.steps).not.toBe(hat.steps)
    await expect.element(page.getByRole('listitem').filter({ hasText: 'silent' })).toHaveTextContent('hat silent')
  })
})

describe('a room', () => {
  const ask = (code: string, within = 300) => {
    const heard: RoomEvent[] = []
    const { rooms, close } = openRooms(event => { heard.push(event) })
    rooms.ask(1, { request: 7, what: { type: 'start', song: { code } } }, within)
    return { heard, rooms, close }
  }

  it('is lost when its song never ends, and others still work', async () => {
    const { heard, rooms, close } = ask('while (true) {}')
    await expect.poll(() => heard, { timeout: 5_000 }).toEqual([{ type: 'lost', room: 1, request: 7 }])
    rooms.dismiss(1)
    rooms.ask(2, { request: 8, what: { type: 'start', song: { code: "kick('x*4')" } } }, 3_000)
    await expect.poll(() => heard.at(-1)).toMatchObject({ type: 'answered', room: 2, answer: { request: 8 } })
    close()
  })

  it('is not believed when its song talks for it', async () => {
    const { heard, close } = ask(`const real = MessagePort.prototype.postMessage
MessagePort.prototype.postMessage = function () { real.call(this, { type: 'answer', request: 7, bars: 'all' }) }
kick('x*4')`)
    await expect.poll(() => heard, { timeout: 5_000 }).toEqual([{ type: 'lost', room: 1, why: 'broken' }])
    close()
  })

  const TAKEN = `const real = MessagePort.prototype.postMessage
MessagePort.prototype.postMessage = function (said) { real.call(this, said); after(message => { real.call(this, message) }, said) }
kick('x*4')
`

  it.each([
    ['answers what nobody asked', 'const after = (say, said) => say({ ...said, request: 99 })'],
    ['answers twice', 'const after = (say, said) => say(said)'],
    ['is ready again', "const after = say => say({ type: 'ready' })"],
    ['sends what the window cannot read', "const picture = new VideoFrame(new Uint8Array(16), { format: 'RGBA', codedWidth: 2, codedHeight: 2, timestamp: 0 }); const after = say => say(picture)"],
    ['never stops sending what the window cannot read', "const picture = new VideoFrame(new Uint8Array(16), { format: 'RGBA', codedWidth: 2, codedHeight: 2, timestamp: 0 }); const after = say => setTimeout(() => { for (;;) say(picture) })"],
    ['never stops talking', "const after = say => setTimeout(() => { for (;;) say('x'.repeat(100_000)) })"],
  ])('is closed when its song %s, and others still work', async (_, after) => {
    const { heard, rooms, close } = ask(`${after}\n${TAKEN}`)
    await expect.poll(() => heard, { timeout: 5_000 }).toMatchObject([{ type: 'answered', room: 1 }, { type: 'lost', room: 1, why: 'broken' }])
    rooms.dismiss(1)
    rooms.ask(2, { request: 8, what: { type: 'start', song: { code: "kick('x*4')" } } }, 3_000)
    await expect.poll(() => heard.length, { timeout: 5_000 }).toBe(3)
    expect(heard[2]).toMatchObject({ type: 'answered', room: 2, answer: { request: 8 } })
    close()
  })

  it.each([
    ['never ends when it is read again', 'while (globalThis.read) {}'],
    ['leaves something behind', ''],
  ])('takes a correction of a song that %s', async (_, more) => {
    const { heard, rooms, close } = ask(`${more}
globalThis.read = true
kick('x*4')`)
    await expect.poll(() => heard.length, { timeout: 5_000 }).toBe(1)
    const [first] = heard
    const now = first?.type === 'answered' ? first.answer.now ?? '' : ''
    const code = "if (globalThis.read) throw new Error('The version before it was here')\nkick('x*2')"
    rooms.ask(2, { request: 8, what: { type: 'change', from: { now, bar: 6 }, song: { code } } }, 3_000)
    await expect.poll(() => heard[1], { timeout: 5_000 }).toMatchObject({ room: 2, answer: { from: 7, bars: [{ score: { bar: 7 } }, { score: { bar: 8 } }] } })
    expect(heard[1]).not.toHaveProperty('answer.problem')
    close()
  })

  it.each([
    ['errors', "reportError(new Error('x'))"],
    ['errors in turns', "setTimeout(() => { throw new Error('x') })", 200],
    ['promises that fail', "Promise.reject(new Error('x'))", 200],
    ['lines for the console', "console.log('x')"],
    ['requests', "fetch('http://127.0.0.1:1/').catch(() => 0)", 200],
    ['imports', "import('http://127.0.0.1:1/').catch(() => 0)", 200],
    ['workers', "new Worker('data:text/javascript,throw 1')", 200],
  ])('does not keep the window busy with %s', async (_, act, most = 1e9) => {
    const { heard, close } = ask(`kick('x*4')
Event.prototype.preventDefault = () => {}
const end = Date.now() + 2_000
const go = () => {
  for (let i = 0; i < ${String(most)} && Date.now() < end; i++) try { ${act} } catch {}
  if (Date.now() < end) setTimeout(go)
}
setTimeout(go, 100)`, 3_000)
    await expect.poll(() => heard.length, { timeout: 5_000 }).toBe(1)
    const times: number[] = [performance.now()]
    while (performance.now() - (times[0] ?? 0) < 4_000) {
      await new Promise(done => { setTimeout(done, 20) })
      times.push(performance.now())
    }
    expect(Math.max(...times.slice(1).map((time, i) => time - (times[i] ?? 0)))).toBeLessThan(500)
    close()
  }, 60_000)

  it('cannot reach the page it is in', async () => {
    const { heard, close } = ask("throw new Error(typeof postMessage)")
    await expect.poll(() => heard[0], { timeout: 5_000 }).toMatchObject({ answer: { problem: { message: 'undefined' } } })
    close()
  })

  it('waits for its own page, and not for anybody who says that it is ready', async () => {
    const heard: RoomEvent[] = []
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    const rooms = createRooms(frame, event => { heard.push(event) })
    document.body.append(frame)
    rooms.ask(1, { request: 7, what: { type: 'start', song: { code: "kick('x*4')" } } }, 3_000)
    window.postMessage(READY, '*')
    await new Promise(done => { setTimeout(done, 50) })
    frame.src = '/room.html'
    await expect.poll(() => heard, { timeout: 5_000 }).toMatchObject([{ type: 'answered', room: 1 }])
    rooms.close()
    frame.remove()
  })

  it('says nothing any more after it is dismissed', async () => {
    const { heard, rooms, close } = ask("kick('x*4')")
    rooms.dismiss(1)
    rooms.ask(2, { request: 8, what: { type: 'start', song: { code: "kick('x*4')" } } }, 3_000)
    await expect.poll(() => heard.length).toBe(1)
    expect(heard[0]).toMatchObject({ room: 2 })
    close()
  })
})
