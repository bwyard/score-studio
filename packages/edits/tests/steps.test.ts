import { addTrack, ADDABLE, STEPS, switchStep } from '@score/edits'
import type { TextChange } from '@score/edits'
import { readPhrase } from '@score/dsl'
import { readLiveSong } from '@score/play'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'

const changed = (text: string, changes: ReadonlyArray<TextChange>): string =>
  changes.reduceRight((sofar, { from, to, insert }) => sofar.slice(0, from) + insert + sofar.slice(to), text)

/** Switch a step of the first track, which shows these hits. */
const click = (code: string, step: number, shown: ReadonlyArray<number>): string => changed(code, switchStep(code, { from: 0, to: 1 }, step, shown))

const FOUR = [0, 4, 8, 12]
const list = (...hits: ReadonlyArray<number>): string => Array.from({ length: STEPS }, (_, i) => hits.includes(i) ? 'x' : '~').join(' ')

describe('switching a step', () => {
  it.each([
    ['turns a rest into a hit', "snare('~ x ~ x')", 0, [4, 12], "snare('x x ~ x')"],
    ['turns a hit into a rest', "snare('~ x ~ x')", 4, [4, 12], "snare('~ ~ ~ x')"],
    ['keeps the marks that the song uses', "snare('- 1 - 1')", 0, [4, 12], "snare('1 1 - 1')"],
    ['writes all steps for one in between', "snare('~ x ~ x')", 2, [4, 12], `snare('${list(2, 4, 12)}')`],
    ['writes out what is short', "kick('x*4')", 4, FOUR, `kick('${list(0, 8, 12)}')`],
    ['writes out a spread rhythm', "kick('x(3,8)')", 2, [0, 6, 12], `kick('${list(0, 2, 6, 12)}')`],
    ['writes out a number', 'kick(4)', 2, FOUR, `kick('${list(0, 2, 4, 8, 12)}')`],
    ['keeps the quotes', 'kick("x*4")', 4, FOUR, `kick("${list(0, 8, 12)}")`],
    ['changes one number of a list', 'Kick().play([1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0])', 2, FOUR, 'Kick().play([1,0,1,0, 1,0,0,0, 1,0,0,0, 1,0,0,0])'],
    ['keeps the file of a sample', "sample('a.wav', 'x*4')", 4, FOUR, `sample('a.wav', '${list(0, 8, 12)}')`],
    ['keeps the commands behind it', "kick('x x x x').vol(.8)", 4, FOUR, "kick('x ~ x x').vol(.8)"],
  ])('%s', (_, code, step, shown, wanted) => { expect(click(code, step, shown)).toBe(wanted) })

  it.each([
    ['changes from bar to bar', "kick('<x*4 x*3>')", FOUR],
    ['plays by chance', "kick('x x? x x')", FOUR],
    ['has steps between the sixteenths', "kick('x*3')", [0, 5, 11]],
    ['is played in another way than it is written', "kick('x x').fast(2)", FOUR],
    ['is no rhythm of a drum', "synth('a2*4')", FOUR],
    ['is made by the code', 'kick(rhythm)', FOUR],
    ['is not written', 'kick()', FOUR],
    ['has a mistake', "kick('x*4')".replace('*4', '*'), FOUR],
  ])('leaves a rhythm alone that %s', (_, code, shown) => { expect(click(code, 0, shown)).toBe(code) })

  it.each([-1, STEPS])('has no step %i', step => { expect(switchStep("kick('x*4')", { from: 0, to: 1 }, step, FOUR)).toEqual([]) })

  it('hits what was hit before, and the one step', async () => {
    const rhythm = fc.constantFrom(1, 2, 4, 8, 16).chain(length => fc.array(fc.constantFrom('x', '~'), { minLength: length, maxLength: length }))
    await fc.assert(fc.property(rhythm, fc.nat(STEPS - 1), (marks, step) => {
      const hitsOf = (code: string): ReadonlyArray<number> => readPhrase(code.slice(6, -2)).events.map(({ at }) => at)
      const code = `kick('${marks.join(' ')}')`
      const [before, after] = [hitsOf(code), hitsOf(click(code, step, hitsOf(code)))]
      expect(after).toEqual(Array.from({ length: STEPS }, (_, i) => i).filter(i => before.includes(i) !== (i === step)))
    }))
  })
})

describe('adding a track', () => {
  it.each([
    ['an empty song', '', "hat('~ ~ ~ ~')\n"],
    ['a song of only comments', '// mine', "// mine\nhat('~ ~ ~ ~')\n"],
    ['a song', "kick('x*4')\n", "kick('x*4')\nhat('~ ~ ~ ~')\n"],
    ['a song without a line break at its end', "kick('x*4')", "kick('x*4')\nhat('~ ~ ~ ~')"],
    ['a song with notes below it', "kick('x*4') // four\n\n// Try this\n", "kick('x*4') // four\nhat('~ ~ ~ ~')\n\n// Try this\n"],
  ])('puts it below what plays in %s', (_, code, wanted) => { expect(changed(code, addTrack(code, 'hat'))).toBe(wanted) })

  it('gives every instrument a line that plays', () => {
    expect(ADDABLE.length).toBeGreaterThan(50)
    ADDABLE.forEach(({ word }) => {
      const code = changed('', addTrack('', word))
      expect(() => readLiveSong(code), code).not.toThrow()
    })
  })

  it('starts a drum empty, and lets the first click fill it', () => {
    expect(click(changed('', addTrack('', 'hat')), 4, [])).toBe("hat('~ x ~ ~')\n")
  })

  it('leaves out what needs something from the person', () => { expect(addTrack('', 'sample')).toEqual([]) })
})
