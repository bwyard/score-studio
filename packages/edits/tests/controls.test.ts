import { ADDABLE, controlsOf, shareOf, stepFrom, valueAt, volumeOf, withValue, written } from '@score/edits'
import type { Control, Place, TextChange } from '@score/edits'
import { readLiveSong } from '@score/play'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'

const changed = (text: string, changes: ReadonlyArray<TextChange>): string =>
  changes.reduceRight((sofar, { from, to, insert }) => sofar.slice(0, from) + insert + sofar.slice(to), text)

const nameIn = (code: string, name: string): Place => {
  const from = code.indexOf(name)
  return { from, to: from + name.length }
}

const set = (code: string, name: string, command: string, value: number): string => changed(code, withValue(code, nameIn(code, name), { command, value }))

const control = (code: string, name: string, command: string): Control | undefined => controlsOf(code, nameIn(code, name))?.find(one => one.command === command)
const read = (code: string, name: string, command: string): Control['reading'] | undefined => control(code, name, command)?.reading
const volume = (code: string, name: string): Control['reading'] | undefined => volumeOf(code, nameIn(code, name))?.reading

describe('writing a number', () => {
  it.each([
    ['changes the one that is there', "kick('x*4').vol(.8)", 'kick', 'vol', 0.5, "kick('x*4').vol(.5)"],
    ['adds the command when it is not', "kick('x*4')", 'kick', 'vol', 0.5, "kick('x*4').vol(0.5)"],
    ['writes as the song does', "kick('x*4').room(.2)", 'kick', 'vol', 0.5, "kick('x*4').room(.2).vol(.5)"],
    ['fills empty brackets', "kick('x*4').room()", 'kick', 'room', 0.5, "kick('x*4').room(0.5)"],
    ['finds a track with a name', "lead = synth('a2').cut(800)", 'lead', 'cut', 1200, "lead = synth('a2').cut(1200)"],
    ['finds one that is declared', "const lead = Synth('saw').cut(800)", 'lead', 'cut', 1200, "const lead = Synth('saw').cut(1200)"],
    ['takes the last one, which counts', "kick(4).vol(.2).vol(.8)", 'kick', 'vol', 0.5, 'kick(4).vol(.2).vol(.5)'],
    ['knows the long name', 'kick(4).volume(.8)', 'kick', 'vol', 0.5, 'kick(4).volume(.5)'],
    ['knows the option', 'const kick = Kick({ volume: .8, decay: .3 })', 'kick', 'vol', 0.5, 'const kick = Kick({ volume: .5, decay: .3 })'],
    ['changes a negative number', "bass('a2').pan(-.5)", 'bass', 'pan', 0.25, "bass('a2').pan(.25)"],
    ['writes a negative number', "bass('a2').pan(.5)", 'bass', 'pan', -0.25, "bass('a2').pan(-.25)"],
    ['keeps comments', "kick('x*4') // four\n  .vol(.8) // loud", 'kick', 'vol', 0.5, "kick('x*4') // four\n  .vol(.5) // loud"],
    ['adds behind the last command, before a comment', "kick('x*4').room(.2) // four", 'kick', 'vol', 0.5, "kick('x*4').room(.2).vol(.5) // four"],
    ['leaves a command inside another alone', "kick('x*4').every(4, vol(.1))", 'kick', 'vol', 0.5, "kick('x*4').every(4, vol(.1)).vol(.5)"],
    ['works above a line with a mistake', "kick('x*4').vol(.8)\nsnare('~ x').vol(", 'kick', 'vol', 0.5, "kick('x*4').vol(.5)\nsnare('~ x').vol("],
  ])('%s', (_, code, name, command, value, wanted) => { expect(set(code, name, command, value)).toBe(wanted) })

  it.each([
    ['a movement', "kick('x*4').vol(lfo(1))"],
    ['text', "kick('x*4').vol('.8 .3')"],
    ['a variable', "kick('x*4').vol(loud)"],
    ['a sum', "kick('x*4').vol(.4 * 2)"],
    ['a sum with a minus in front', "kick('x*4').vol(-.4 + 2)"],
  ])('never writes over %s', (_, code) => {
    expect(set(code, 'kick', 'vol', 0.5)).toBe(code)
    expect(volume(code, 'kick')).toMatchObject({ is: 'code', at: { from: 16 } })
  })

  it.each([
    ['is not made by an instrument', "a = stack(kick(4), hat(8))", 'a'],
    ['goes on behind its brackets', 'a = kick(4) || hat(8)', 'a'],
    ['gets more commands on a later line', "a = kick(4)\na.vol(.2)", 'a'],
    ['gets another instrument on a later line', "a = kick(4)\na = hat(8)", 'a'],
    ['is not closed yet', "kick('x*4'", 'kick'],
    ['is not there any more', "hat('x*4')", 'kick'],
  ])('has no controls for a track that %s', (_, code, name) => {
    expect(volumeOf(code, nameIn(code, name))).toBeUndefined()
    expect(controlsOf(code, nameIn(code, name))).toBeUndefined()
  })

  it('writes nothing when the song says that already', () => {
    expect(withValue('kick(4).vol(.8)', { from: 0, to: 4 }, { command: 'vol', value: 0.8 })).toEqual([])
  })
})

describe('reading a control', () => {
  it('shows what the instrument does by itself', () => {
    expect(volume('hat(8)', 'hat')).toEqual({ is: 'usual', value: 0.25 })
    expect(read("synth('a2')", 'synth', 'cut')).toEqual({ is: 'usual', value: 2000 })
    expect(read("bass('a2')", 'bass', 'cut')).toEqual({ is: 'usual', value: 400 })
    expect(read('kick808(4)', 'kick808', 'decay')).toEqual({ is: 'usual', value: 1.4 })
    expect(read('kick(4)', 'kick', 'room')).toEqual({ is: 'usual', value: 0 })
    expect(read('kick808(4)', 'kick808', 'startFreq')).toEqual({ is: 'usual', value: 70 })
    expect(read('kick909(4)', 'kick909', 'startFreq')).toEqual({ is: 'usual', value: 290 })
  })

  it('shows no number when none says it', () => { expect(read('kick(4)', 'kick', 'cut')).toEqual({ is: 'usual' }) })

  it('shows no number that the command cannot write', () => { expect(read("hoover('a2')", 'hoover', 'res')).toEqual({ is: 'usual' }) })

  it('shows what empty brackets mean', () => { expect(read('kick(4).room()', 'kick', 'room')).toEqual({ is: 'written', value: 0.3 }) })

  it('leaves a filter that says more than one number to the code', () => {
    expect(read("synth('a2').filter('lowpass', 800)", 'synth', 'cut')).toMatchObject({ is: 'code' })
  })

  it('has the controls of the instrument behind the shared ones', () => {
    expect(controlsOf('kick808(4)', { from: 0, to: 7 })?.map(({ command }) => command))
      .toEqual(['pitch', 'decay', 'cut', 'pan', 'room', 'startFreq', 'endFreq', 'pitchFall', 'drive'])
  })

  it('leaves the pitch of an instrument to its notes', () => { expect(control("synth('a3')", 'synth', 'frequency')).toBeUndefined() })

  it('leaves out what changes nothing on the instrument', () => { expect(control("piano('a3')", 'piano', 'attack')).toBeUndefined() })

  it('knows an instrument by the name it is imported with', () => {
    expect(controlsOf('Kick808()', { from: 0, to: 7 })).toEqual(controlsOf('kick808()', { from: 0, to: 7 }))
  })
})

describe('on every instrument', () => {
  const all = ADDABLE.flatMap(({ word }) => {
    const code = `${word}('${/^(kick|hard|snare|clap|o?hat|crash|ride|rim|shaker|tamb|cowbell)/.test(word) ? 'x*4' : 'a3*4'}')`
    return [volumeOf(code, { from: 0, to: 1 }), ...controlsOf(code, { from: 0, to: 1 }) ?? []].flatMap(one => one === undefined ? [] : [{ word, code, one }])
  })

  it('has a volume and other controls', () => {
    ADDABLE.forEach(({ word }) => { expect(all.filter(one => one.word === word).length, word).toBeGreaterThan(3) })
  })

  it.each([0, 0.37, 1])('writes a number that the song plays, turned to %s', share => {
    all.forEach(({ word, code, one }) => {
      const value = valueAt(one, share)
      const next = changed(code, withValue(code, { from: 0, to: 1 }, { command: one.command, value }))
      expect(() => readLiveSong(next), next).not.toThrow()
      expect([volumeOf(next, { from: 0, to: 1 }), ...controlsOf(next, { from: 0, to: 1 }) ?? []].find(now => now?.command === one.command)?.reading, `${word} ${one.command}`)
        .toEqual({ is: 'written', value })
    })
  })

  it('has a usual value inside its range', () => {
    all.forEach(({ word, one: { command, reading, least, most } }) => {
      if (reading.is !== 'usual' || reading.value === undefined) return
      expect(reading.value, `${word} ${command}`).toBeGreaterThanOrEqual(least)
      expect(reading.value, `${word} ${command}`).toBeLessThanOrEqual(most)
    })
  })
})

describe('turning', () => {
  const HZ = { least: 20, most: 20_000, unit: 'Hz' }
  const TIME = { least: 0, most: 60, unit: 's' }
  const LEVEL = { least: 0, most: 2 }
  const WHOLE = { least: -48, most: 48, isWhole: true }
  const spans = fc.constantFrom(HZ, TIME, LEVEL, WHOLE, { least: 0, most: 40 }, { least: -20_000, most: 20_000, unit: 'Hz' })

  it('gives low notes and short times as much room as high and long ones', () => {
    expect(valueAt(HZ, 0.5)).toBe(630)
    expect(valueAt(TIME, 0.25)).toBe(0.23)
    expect(valueAt(LEVEL, 0.5)).toBe(1)
    expect(valueAt(WHOLE, 0.51)).toBe(1)
  })

  it('reaches both ends, and stays there', async () => {
    await fc.assert(fc.property(spans, fc.double({ min: 0, max: 5, noNaN: true }), (span, over) => {
      expect(valueAt(span, -over)).toBe(span.least)
      expect(valueAt(span, 1 + over)).toBe(span.most)
    }))
  })

  it('never goes down when it is turned up', async () => {
    await fc.assert(fc.property(spans, fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (span, a, b) => {
      expect(valueAt(span, Math.min(a, b))).toBeLessThanOrEqual(valueAt(span, Math.max(a, b)))
    }))
  })

  it('finds its place again', async () => {
    await fc.assert(fc.property(spans, fc.double({ min: 0, max: 1, noNaN: true }), (span, share) => {
      const value = valueAt(span, share)
      expect(valueAt(span, shareOf(span, value))).toBe(value)
    }))
  })

  it('moves with every press of an arrow key until the end', async () => {
    await fc.assert(fc.property(spans, fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom(-10, -1, 1, 10), (span, share, by) => {
      const value = valueAt(span, share)
      const next = stepFrom(span, value, by)
      if (value === (by > 0 ? span.most : span.least)) expect(next).toBe(value)
      else expect(Math.sign(next - value)).toBe(Math.sign(by))
    }))
  })

  it('writes a number as another text does, when that is asked for', () => {
    const code = "kick('x*4').vol(1)"
    expect(withValue(code, { from: 0, to: 4 }, { command: 'vol', value: 0.5, like: "kick('x*4').vol(.8)" })).toEqual([{ from: 16, to: 17, insert: '.5' }])
    expect(withValue(code, { from: 0, to: 4 }, { command: 'vol', value: 0.5 })).toEqual([{ from: 16, to: 17, insert: '0.5' }])
  })

  it('writes a number as the song around it does', () => {
    expect([written(0.5, 'vol(.8)'), written(-0.5, 'vol(.8)'), written(0.5, 'vol(0.8)'), written(10.5, 'vol(.8)')]).toEqual(['.5', '-.5', '0.5', '10.5'])
  })
})
