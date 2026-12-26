import { afterEach, describe, expect, it, vi } from 'vitest'
import { aboutIn, EXAMPLES } from '../src/examples.js'
import { soonAfter } from '../src/keeper.js'
import { randomUUID } from '../src/room/ids.js'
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
    await expect.poll(() => heard, { timeout: 5_000 }).toEqual([{ type: 'lost', room: 1, request: 7 }])
    close()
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
