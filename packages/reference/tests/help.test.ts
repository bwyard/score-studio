import { entryOf } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { cut, help } from './helpers.js'

/** The code that the help is about. */
const partOf = (marked: string): string | undefined => {
  const found = help(marked)
  return found && cut(marked).code.slice(found.from, found.to)
}

describe('help', () => {
  it.each([
    ['an instrument', "ki|ck('x*4')", 'kick', 'kick'],
    ['the end of a word', "kick|('x*4')", 'kick', 'kick'],
    ['a command', "synth('a4').cu|t(800)", '.cut', 'cut'],
    ['a command on another line', "synth('a4')\n  .cu|t(800)", '.cut', 'cut'],
    ['a command that means something else on this instrument', "bass('a2').filt|er(800)", 'bass.filter', 'filter'],
    ['the same command on another', "synth('a4').filt|er(800)", '.filter', 'filter'],
    ['a value', "synth('a4').cut(80|0)", '.cut', '800'],
    ['text', "synth('a|4')", 'synth', "'a4'"],
    ['an empty place', "synth('a4').cut(|)", '.cut', ''],
    ['a change', "kick('x').every(4, re|v)", '.rev', 'rev'],
    ['a line', 'bp|m(120)', 'bpm', 'bpm'],
    ['a movement', "synth('a4').cut(lf|o(1))", 'lfo', 'lfo'],
    ['a name of the song', "lead = fm6('a4')\nle|ad.vol(1)", 'fm6', 'lead'],
    ['an instrument with imports', "import { Kick } from '@score/dsl'\nconst one = Ki|ck('x')", 'Kick', 'Kick'],
  ])('finds %s', (_name, marked, id, part) => {
    expect(help(marked)?.id).toBe(id)
    expect(partOf(marked)).toBe(part)
    expect(entryOf(id)).toBeDefined()
  })

  it.each([
    ['a comment', "kick('x') // ki|ck"], ['nothing', '|'], ['an unknown word', 'hel|lo'], ['a variable without a part', 'size = 5\nsi|ze'],
    ['a command of something else', 'hello.cu|t(4)'], ['brackets of its own', '(1 + |2)'], ['a live command in a song with imports', "import { Kick } from '@score/dsl'\ncru|sh"],
  ])('knows nothing about %s', (_name, marked) => { expect(help(marked)).toBeUndefined() })

  it('says which value and which option it is', () => {
    expect(help("synth('a4').echo('8', |)")).toMatchObject({ id: '.echo', index: 1, instrument: 'synth', fit: 'works' })
    expect(help("synth('a4', { wave: 's|ine' })")?.setting?.name).toBe('wave')
    expect(help("synth('a4', { wa|ve: 'sine' })")?.setting?.name).toBe('wave')
    expect(help("synth('a4', { filter: { ty|pe: 'lowpass' } })")?.setting?.name).toBe('type')
    expect(help("bass('a2').cut(|)")?.setting).toMatchObject({ range: [20, 20000], usual: 400, unit: 'Hz' })
  })

  it('says when a command does nothing on an instrument', () => {
    expect(help("bus('kick').pit|ch(2)")).toMatchObject({ id: '.pitch', instrument: 'bus', fit: 'silent' })
    expect(help("kick('x').algo|rithm(2)")).toMatchObject({ id: 'fm6.algorithm', fit: 'missing' })
  })
})
