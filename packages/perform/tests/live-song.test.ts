import { describe, expect, it } from 'vitest'
import { liveScript } from '../src/live-song.js'

describe('a live song', () => {
  it('runs in whatever makes a function of it, and every line keeps its number', () => {
    const { js, names, play } = liveScript("bpm(90)\n\nkick('x')\n")
    expect(js.split('\n')[2]).toContain("kick('x')")
    // The tests may run code from text. The window may not, and loads it as a module.
    expect(play(new Function(...names, js) as () => void)).toMatchObject({ bpm: 90, tracks: [{ instrumentType: 'kick' }] })
  })

  it('says on which line it failed', () => {
    const { js, names, play } = liveScript('bpm(90)\nbpm(0)')
    expect(() => play(new Function(...names, js) as () => void)).toThrow(/^line 2: bpm needs a tempo/)
  })

  it('is refused before it runs when something is missing', () => {
    expect(() => liveScript("kick('x')\nhat('x'")).toThrow(/^line 2: /)
  })
})
