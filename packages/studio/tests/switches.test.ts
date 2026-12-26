import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { changeBetween, hasSwitches, switched, switchTrack, withChanges } from '../src/index.js'
import type { Switch } from '../src/index.js'
import { newRoom } from './rooms.js'

const flip = (code: string, action: Switch, name: string, isOn: boolean): string => withChanges(code, switchTrack(code, action, name, isOn))

describe('muting and soloing in the code', () => {
  it('adds a line, and takes it out again', () => {
    const song = "kick('x*4')\nhat('x*8')\n"
    const muted = flip(song, 'mute', 'kick', true)
    expect(muted).toBe(`${song}mute('kick')\n`)
    expect(flip(muted, 'mute', 'kick', false)).toBe(song)
  })

  it('gives a song without a last line break one', () => {
    expect(flip("kick('x')", 'solo', 'kick', true)).toBe("kick('x')\nsolo('kick')\n")
    expect(flip('', 'solo', 'kick', true)).toBe("solo('kick')\n")
  })

  it('understands lines that somebody wrote', () => {
    const song = "mute('kick hat')\n  solo(\"bass\") ;\nmute(lead)\nkick('x').mute()\n// mute('snare')\n"
    expect([...switched(song, 'mute')]).toEqual(['kick', 'hat'])
    expect([...switched(song, 'solo')]).toEqual(['bass'])
    expect(flip(song, 'mute', 'kick', false)).toContain("mute('hat')\n")
    expect(flip(song, 'solo', 'bass', false)).not.toContain('solo')
  })

  it('leaves the other names of a line apart', () => {
    expect(flip("mute('kick, hat  snare')\n", 'mute', 'kick', false)).toBe("mute('hat snare')\n")
    expect(switched("mute('kick').vol(1)\n", 'mute').size).toBe(0)
  })

  it('works in a song with a mistake', () => {
    expect(flip("kick('x\nhat(", 'mute', 'hat', true)).toBe("kick('x\nhat(\nmute('hat')\n")
  })

  it('takes out every line that says it, also the last', () => {
    expect(flip("mute('kick')\nkick('x')\nmute('kick')", 'mute', 'kick', false)).toBe("kick('x')\n")
    expect(flip("mute('kick')\nmute('kick')", 'mute', 'kick', false)).toBe('')
  })

  it('has no words for it in a song with imports', () => {
    expect(hasSwitches("import { Song } from '@score/dsl'")).toBe(false)
    expect(hasSwitches("// about import\nkick('import')")).toBe(true)
  })

  it('leaves a song as it was after it is turned on and off, and does nothing twice', async () => {
    const line = fc.constantFrom("kick('x')", "mute('hat')", "solo('bass kick2')", '// words', 'broken(', '')
    const songs = fc.array(line, { maxLength: 8 }).map(lines => `${lines.join('\n')}\n`)
    await fc.assert(fc.property(songs, fc.constantFrom<Switch>('mute', 'solo'), (song, action) => {
      const on = flip(song, action, 'kick', true)
      expect(switched(on, action).has('kick')).toBe(true)
      expect(flip(on, action, 'kick', true)).toBe(on)
      expect(flip(on, action, 'kick', false)).toBe(song)
    }))
  })

  it('is heard: the muted track is silent', async () => {
    const code = flip("kick('x*4')\nhat('x*8')\n", 'mute', 'hat', true)
    const { bars } = await newRoom().ask({ type: 'start', song: { code } })
    expect(bars[0]?.score.tracks.map(({ name, silent }) => [name, silent])).toEqual([['kick', false], ['hat', true]])
  })
})

describe('the change between two texts', () => {
  it('is only the piece that differs', () => {
    expect(changeBetween('vol(.8)', 'vol(.5)')).toEqual([{ from: 5, to: 6, insert: '5' }])
    expect(changeBetween('x x', 'x x x')).toEqual([{ from: 3, to: 3, insert: ' x' }])
    expect(changeBetween('same', 'same')).toEqual([])
  })

  it('makes the one out of the other, whatever is in them', async () => {
    const text = fc.string({ unit: fc.constantFrom('a', 'b', ' ', '\n', '🎹', 'é'), maxLength: 12 })
    await fc.assert(fc.property(text, text, text, text, (start, one, other, end) => {
      const [before, after] = [start + one + end, start + other + end]
      expect(withChanges(before, changeBetween(before, after))).toBe(after)
    }))
  })
})
