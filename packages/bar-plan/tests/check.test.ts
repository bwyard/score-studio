import { describe, expect, it } from 'vitest'
import { checkPlan, MOST_TRACKS } from '../src/index.js'
import type { BarPlan } from '../src/index.js'

const track = { id: 'kick909-1', instrument: 'kick909', muted: false, params: {}, effects: [], notes: [{ beat: 0 }] }
const plan: BarPlan = { version: 1, bar: 0, bpm: 120, beatsPerBar: 4, seed: 1, tracks: [track] }
const wrong = (change: object): BarPlan => ({ ...plan, ...change })

describe('checkPlan', () => {
  it('returns a good plan unchanged', () => {
    expect(checkPlan(plan)).toBe(plan)
  })

  it.each([
    ['text for a tempo', { bpm: '120' }, 'bpm'],
    ['a tempo that is not a number', { bpm: NaN }, 'bpm'],
    ['a tempo too fast to play', { bpm: 5000 }, 'bpm'],
    ['a seed with decimals', { seed: 1.5 }, 'seed'],
    ['more tracks than fit', { tracks: Array.from({ length: MOST_TRACKS + 1 }, () => track) }, 'tracks'],
    ['a wrong level', { tracks: [{ ...track, gain: 'loud' }] }, 'gain of kick909-1'],
    ['a wrong note', { tracks: [{ ...track, notes: [{ beat: NaN }] }] }, 'notes 0 beat of kick909-1'],
  ])('names %s', (_name, change, place) => {
    expect(() => checkPlan(wrong(change))).toThrow(`The engine cannot play this ${place}`)
  })
})
