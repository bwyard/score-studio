import { describe, expect, it } from 'vitest'
import { readTempo, tempoIn, withChanges, withTempo } from '../src/index.js'

const after = (code: string, bpm: number): string => withChanges(code, withTempo(code, bpm))

describe('the tempo of a song', () => {
  it('is read from a live song, the last one first, and not from comments or texts', () => {
    expect(tempoIn("bpm(128)\nkick('x*4')\n")).toBe(128)
    expect(tempoIn('bpm(90)\n  bpm( 174.5 );\n// bpm(60)\n/* bpm(61)\n*/')).toBe(174.5)
    expect(tempoIn("kick('x*4')")).toBe(120)
    expect(tempoIn('bpm(100 + 20)')).toBeUndefined()
    expect(tempoIn('const x = "bpm(3)"')).toBe(120)
  })

  it('is read from a song with imports', () => {
    expect(tempoIn("import { Song } from '@score/dsl'\nexport default Song({ bpm: 140, tracks: [] })")).toBe(140)
    expect(tempoIn("import { Song } from '@score/dsl'\nexport default Song({ seed: 3, bpm: 140 })")).toBe(140)
    expect(tempoIn("import { Song } from '@score/dsl'\nexport default Song({ bpm: fast, tracks: [] })")).toBeUndefined()
  })

  it('is written where it was', () => {
    expect(after('bpm(90)\nbpm(100) // fast', 128)).toBe('bpm(90)\nbpm(128) // fast')
    expect(after('export default Song({ bpm: 140, tracks: [] })', 92.5)).toBe('export default Song({ bpm: 92.5, tracks: [] })')
    expect(withTempo('bpm(100)', 100)).toEqual([])
  })

  it('is added above the first line that does something', () => {
    expect(after("// My song\n\nkick('x*4')\n", 100)).toBe("// My song\n\nbpm(100)\nkick('x*4')\n")
    expect(after('// My song', 100)).toBe('// My song\nbpm(100)\n')
    expect(after('', 100)).toBe('bpm(100)\n')
  })

  it('is left alone when the song works it out', () => {
    expect(withTempo('bpm(60 * 2)', 100)).toEqual([])
    expect(withTempo('export default song', 100)).toEqual([])
  })

  it('takes a number that somebody typed', () => {
    expect(readTempo(' 128 ')).toBe(128)
    expect(readTempo('92,5')).toBe(92.5)
    expect(['', '19', '401', 'fast', '-120', '1e2'].map(readTempo)).toEqual(Array.from({ length: 6 }, () => undefined))
  })
})
