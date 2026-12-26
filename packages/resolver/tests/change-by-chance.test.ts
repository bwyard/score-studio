import { Bass303, HiHat, Song } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveBar } from '../src/index.js'

type Change = Parameters<ChainablePart['every']>[1]

/** How many notes each bar has when the song is read while `Math.random()` gives this number. */
const countsWhenReadAt = (chance: number, part: () => ChainablePart) => {
  vi.spyOn(Math, 'random').mockReturnValue(chance)
  const song = Song({ bpm: 120, seed: 7, tracks: [part()] as unknown as SongProps['tracks'] })
  vi.restoreAllMocks()
  return Array.from({ length: 12 }, (_, bar) => resolveBar(song, bar).tracks[0]?.notes.length)
}
afterEach(() => { vi.restoreAllMocks() })

describe('a change that Math.random() leaves out in some bars', () => {
  it.each<readonly [string, Change]>([
    ['half the time', part => Math.random() < 0.5 ? part.fast(2) : part],
    ['rarely', part => Math.random() < 0.05 ? part.fast(2) : part],
    ['nearly always', part => Math.random() > 0.05 ? part.fast(2) : part],
    ['in the middle', part => Math.abs(Math.random() - 0.5) < 0.1 ? part.fast(2) : part],
    ['by its second number', part => Math.random() >= 0 && Math.random() < 0.3 ? part.fast(2) : part],
  ])('plays the same, whatever the chance was when the song was read: %s', (_, change) => {
    const [first, ...others] = [0, 0.3, 0.5, 0.7, 0.999].map(chance => countsWhenReadAt(chance, () => HiHat('x*4').every(1, change)))
    others.forEach(counts => { expect(counts).toEqual(first) })
  })

  it('is there in some bars and not in others', () => {
    const counts = countsWhenReadAt(0.9, () => HiHat('x*4').every(1, part => Math.random() < 0.5 ? part.fast(2) : part))
    expect(new Set(counts)).toEqual(new Set([4, 8]))
  })

  it.each(['often', 'sometimes', 'rarely'] as const)('works in .%s() too', name => {
    expect(() => countsWhenReadAt(0.9, () => HiHat('x*4')[name](part => Math.random() < 0.5 ? part.fast(2) : part))).not.toThrow()
  })

  it('works in .chunk() too', () => {
    const counts = countsWhenReadAt(0.9, () => HiHat('x*4').chunk(1, piece => Math.random() < 0.5 ? piece.fast(2) : piece))
    expect(new Set(counts)).toEqual(new Set([4, 8]))
  })

  it('can be a change of the steps', () => {
    const counts = countsWhenReadAt(0.9, () => HiHat('x*4').every(1, ((steps: ReadonlyArray<number>) => Math.random() < 0.5 ? steps.map(() => 0) : steps) as unknown as Change))
    expect(new Set(counts)).toEqual(new Set([0, 4]))
  })

  it('can change the steps in place', () => {
    const silent = ((steps: number[]) => { if (Math.random() < 0.5) steps.fill(0); return steps }) as unknown as Change
    expect(new Set(countsWhenReadAt(0.9, () => HiHat('x*4').every(1, silent)))).toEqual(new Set([0, 4]))
  })

  it('takes no more numbers from Math.random() while the song is read', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.9)
    HiHat('x*4').every(1, part => Math.random() < 0.5 ? part.fast(2) : part)
    expect(random).toHaveBeenCalledTimes(1)
  })
})

describe('a change that leaves everything as it is', () => {
  it('is no change, for steps and for a part', () => {
    const plain = resolveBar(Song({ bpm: 120, seed: 7, tracks: [Bass303('a2*4')] as unknown as SongProps['tracks'] }), 0).tracks[0]?.notes
    const same = resolveBar(Song({ bpm: 120, seed: 7, tracks: [Bass303('a2*4').every(1, part => part)] as unknown as SongProps['tracks'] }), 0).tracks[0]?.notes
    expect(same).toEqual(plain)
  })
})
