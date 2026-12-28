import { search } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { choose, completions, help, labels } from './helpers.js'

const MODULE = "import { Kick, Synth, Song } from '@score/dsl'\n"

/** Labels of one sort. */
const ofKind = (marked: string, wanted: string): ReadonlyArray<string> => completions(marked).filter(({ kind }) => kind === wanted).map(({ label }) => label)

describe('values', () => {
  it.each([
    ['a track', "kick('x')\nsynth('a4').duck(|)", 'kick'],
    ['tracks', "kick('x')\nbus(|)", 'kick'],
    ['a bus', "synth('a4').send(|)", 'room'],
  ])('put a name in quotes for %s', (_name, marked, wanted) => { expect(choose(marked, `'${wanted}'`)).toBe(marked.replace('|', `'${wanted}'|`)) })

  it.each([
    ['text of your own', "kick('x').mask(|)", "''", "kick('x').mask('|')"],
    ['a list', `${MODULE}const one = Kick({ pattern: |})`, '[ ]', `${MODULE}const one = Kick({ pattern: [|]})`],
    ['options', "fm6('a4', { op1: |})", '{ }', "fm6('a4', { op1: {|}})"],
    ['a constant with its brackets there', "kick('x').every(4, re|(2))", 'rev', "kick('x').every(4, rev|(2))"],
    ['a function with its brackets there', "synth('a4').cut(lf|o(2))", 'lfo', "synth('a4').cut(lfo|(2))"],
    ['a function that has none', "synth('a4').cut(lf|)", 'lfo', "synth('a4').cut(lfo(|))"],
    ['open without brackets', "hat('x').every(4, |)", 'open', "hat('x').every(4, open|)"],
    ['a constant', "import { just } from '@score/math'\nconst one = |", 'just', "import { just } from '@score/math'\nconst one = just()|"],
  ])('put in %s', (_name, marked, wanted, expected) => { expect(choose(marked, wanted)).toBe(expected) })

  it('are not mixed: numbers stay out of quotes, and text without a use stays out', () => {
    expect(ofKind("synth('a4').cut(|)", 'value').filter(label => label.startsWith("'") && label !== "''")).toEqual(["'<400 900> 1500'"])
    const waves = ofKind("synth('a4', { wave: |})", 'value')
    expect(waves[0]).toBe("'sawtooth'")
    expect([...waves].sort()).toEqual(["''", "'sawtooth'", "'sine'", "'square'", "'triangle'"])
  })

  it('have the other state of a switch first', () => {
    expect(ofKind("sample('a.wav').keyLock(|)", 'value').slice(0, 2)).toEqual(['true', 'false'])
    expect(completions("sample('a.wav').keyLock(|)").filter(({ kind }) => kind === 'value').every(({ id }) => id === '.keyLock')).toBe(true)
  })

  it('for a change are commands that need no instrument', () => {
    const changes = ofKind("kick('x').every(4, |)", 'command')
    expect(changes).toEqual(expect.arrayContaining(['fast', 'rev', 'cut']))
    expect(changes).not.toContain('algorithm')
    expect(ofKind(`${MODULE}const one = Kick('x').every(4, |)`, 'command')).toEqual([])
    expect(labels(`${MODULE}const one = Kick('x').every(4, |)`)).toContain('p => p')
  })

  it('for a layer are parts, names and changes', () => {
    expect(ofKind("low = bass('a2')\nkick('x').layer(|)", 'instrument')).toContain('snare')
    expect(ofKind("low = bass('a2')\nkick('x').layer(|)", 'name')).toContain('low')
    expect(ofKind("kick('x')\nsynth('a4').duck(|)", 'instrument')).toEqual([])
  })

  it('that nothing is known about can be anything', () => {
    expect(labels('x = |')).toEqual(expect.arrayContaining(['kick', 'cut', 'lfo', 'chord']))
    expect(ofKind('x = |', 'line')).toEqual([])
    expect(labels(`${MODULE}const x = |`)).toEqual(expect.arrayContaining(['Kick', 'lfo', 'Delay', 'range']))
    expect(ofKind(`${MODULE}const x = |`, 'command')).toEqual([])
    expect(labels('x = |').indexOf('kick')).toBeLessThan(labels('x = |').indexOf('chord'))
    expect(labels('x = |').indexOf('kick')).toBeLessThan(labels('x = |').indexOf('lfo'))
    expect(labels('x = |').indexOf('kick')).toBeLessThan(labels('x = |').indexOf('fast'))
  })

  it('in a song with imports can come from functions', () => {
    expect(ofKind(`${MODULE}const one = Kick({ volume: |})`, 'function')).toContain('range')
    expect(ofKind("kick('x', { volume: |})", 'function')).toEqual([])
    expect(ofKind(`${MODULE}const one = Kick({ volume: |})`, 'instrument')).toEqual([])
  })

  it('in a list of effects are effects first', () => {
    const effects = labels(`${MODULE}const one = Synth({ effects: [|] })`)
    expect(effects.indexOf('Delay')).toBeLessThan(effects.indexOf('Synth'))
    expect(effects).not.toContain('1')
    expect(labels(`${MODULE}const one = Synth({ pattern: [|] })`).slice(0, 2).every(label => /^['01]/.test(label))).toBe(true)
  })

  it('of a line that is there once are behind the others only then', () => {
    const place = (song: string, name: string): number => labels(`${song}\n|`).indexOf(name)
    expect([place("key('a minor')", 'key') > place("key('a minor')", 'bpm'), place('seed(1)', 'seed') > place('seed(1)', 'bpm')]).toEqual([true, true])
    expect(place('', 'key')).toBeLessThan(place("key('a minor')", 'key'))
    expect(place('', 'seed')).toBeLessThan(place('seed(1)', 'seed'))
    expect(completions('hush()\nhush()\nh|')[0]?.label).toBe('hat')
  })

  it('at the start of a line in a song with imports have no live words', () => { expect(ofKind(`${MODULE}|`, 'line')).toEqual([]); expect(labels(`${MODULE}|`)).toContain('Song') })
})

describe('brackets', () => {
  it('belong to the command before them, also without an instrument', () => {
    expect(help('dark = cut(|)')).toMatchObject({ id: '.cut', index: 0 })
    expect(help("synth('a4').every(4, cut(|))")).toMatchObject({ id: '.cut', index: 0 })
    expect(help(`${MODULE}cut(|)`)).toBeUndefined()
    expect(help('cut = 1\ncut(|)')).toBeUndefined()
    expect(help('hello(|)')).toBeUndefined()
    expect(help('hello.cut(|)')).toBeUndefined()
    expect(help('(|)')).toBeUndefined()
    expect(help("synth('a4').cut((|))")?.id).toBe('.cut')
    expect(help("synth('a4').cut(|")?.id).toBe('.cut')
  })

  it('keep what is around them', () => {
    expect(help("kick('x').every(4, p => p.cut(|))")).toMatchObject({ id: '.cut', instrument: 'kick' })
    expect(help("fm6('a4').every(4, p => p.modIndex(|))")).toMatchObject({ id: 'fm6.modIndex', instrument: 'fm6' })
    expect(help("kick('x').hits(0, { of: |})")).toMatchObject({ id: '.hits', instrument: 'kick', setting: { name: 'of' } })
    expect(help("kick('x').hits(0, { | })")).toMatchObject({ id: '.hits', instrument: 'kick' })
    expect(help("kick('x').hits(0, { | })")?.setting).toBeUndefined()
    expect(labels('hello.world(rev().ec|)')[0]).toBe('echo')
  })

  it('that were not closed end with the ones around them', () => {
    expect(help("synth('a4').every(4, (p.vol(1), |)")?.id).toBe('.every')
    expect(help("synth('a4').cut([1, 2|")?.id).toBe('.cut')
    expect(labels("synth('a4', { wave: 'sine' }).ec|")[0]).toBe('echo')
    expect(labels("synth('a4'}).ec|")[0]).toBe('echo')
  })

  it('that were forgotten end with the first bracket that fits', () => {
    expect(help("synth('a4').every(4, p => p.set({ wave: [1, 2 }), |)")?.id).toBe('.every')
    expect(help("synth('a4').echo([1, (2, 3), |)")?.id).toBe('.echo')
    expect(help("synth('a4').echo({ a: [(1 }, |)")).toMatchObject({ id: '.echo', index: 1 })
    expect(labels("fm6('a4').set({ a: [1, (2 }).algo|")).toEqual(['algorithm'])
  })

  it('count only their own commas', () => {
    expect(help("synth('a4').echo(p(1, 2, 3), |)")?.index).toBe(1)
    expect(help("synth('a4').echo([1, 2, 3], |)")?.index).toBe(1)
    expect(help("synth('a4').echo(|, 1)")?.index).toBe(0)
  })

  it('take the range that the command has on the instrument', () => {
    expect(help("lead('a4').feedback(|)")?.setting?.range).toEqual([0, 1])
    expect(help("sub('a4').envDepth(|)")?.setting?.range).toEqual([0, 20000])
    expect(help("clap('x').tone(|)")?.setting?.range).toEqual([20, 20000])
    expect(help("arp('a4').rate(|)")?.setting?.range).toEqual([1, 10000])
    expect(help("sample('a.wav').rate(|)")?.setting?.range).toEqual([0.01, 100])
    expect(help("synth('a4').res(|)")?.setting?.range).toEqual([0.1, 30])
    expect(help("synth('a4', { filter: { Q: | } })")?.setting?.range).toEqual([-30, 100])
    expect(help("bass('a4').filter(|)")?.setting?.range).toEqual([20, 20000])
    expect(help("synth('a4').echo('8', |)")?.setting?.range).toBeDefined()
  })

  it('take options by the name of their command', () => {
    expect(help("sub('a2', { envDepth: |})")?.setting?.name).toBe('filter.envDepth')
    expect(help("synth('a4', { hello: |})")?.setting).toBeUndefined()
  })

  it('stop at the next line that begins at the start', () => {
    expect(labels("synth('a4', { |\nkick('x', { volume: 1 })")).toContain('volume')
    expect(labels("synth('a4', { |,\n  volume: 1 })")).not.toContain('volume')
    expect(labels("synth('a4', { | }, volume)\nx = { attack: 1 }")).toContain('attack')
    expect(labels("synth('a4', { filter: { type: 'x' }, | })")).toContain('volume')
    expect(labels("synth('a4', { decay: attack ? release : 1, | })")).toContain('attack')
  })
})

describe('songs', () => {
  it('stand after a line that is not finished', () => {
    expect(labels("kick('x').\nsn|")).toEqual(['snare', 'snare808', 'snare909'])
    expect(labels('x = (\n|\nkick()')).toContain('kick')
    expect(labels("kick('x', {\n|")).toContain('bpm')
    expect(labels("a = 1;\nkick('x').ec|; b = 2")[0]).toBe('echo')
  })

  it('import from more packages', () => {
    const song = "import { Kick, Snare } from '@score/dsl'\nimport { range, | } from '@score/math'\nconst kick = Kick()"
    expect(labels(song)).toContain('fibonacci')
    expect(labels(song)).not.toContain('range')
    expect(labels(song)).not.toContain('Synth')
    expect(labels("import { | }")).toEqual(expect.arrayContaining(['Kick', 'range', 'Delay']))
    expect(labels("import { ran|ge } from '@score/math'")).toContain('range')
    expect(labels('import { |\nconst Kick = 1')).not.toContain('kick')
  })

  it('make their names by hand', () => {
    expect(ofKind('import x\n{ hello }\nconst a = 1\nconst b = [|]', 'name')).toEqual(['a'])
    expect(labels("const a = kick => {\n  kick.ec|\n}")[0]).toBe('echo')
    expect(labels("kick('x').every(4, (one, two) => tw|)")).toEqual(['two'])
    expect(labels("kick('x').every(4, one => one).every(2, two => on|)")).not.toContain('one')
  })
})

describe('search', () => {
  const ids = (text: string): ReadonlyArray<string> => search(text).map(({ id }) => id)

  it('forgives as many mistakes as the word is long', () => {
    expect(ids('kik')[0]).toBe('kick')
    expect(ids('snrea')).not.toContain('kick')
    expect(ids('tremmollo')[0]).toBe('.tremolo')
    expect(ids('saerr')).not.toContain('snare')
  })

  it('swaps only letters that stand next to each other', () => { expect(ids('kcik')[0]).toBe('kick'); expect(ids('kcki')).not.toContain('kick') })

  it('knows a word that goes on, but not another word with the same start', () => {
    expect(ids('echoing')).toContain('.echo')
    expect(ids('kicks')).toContain('kick')
    expect(ids('panorama')).not.toContain('.pan')
  })

  it('has words of musicians between others in any place', () => {
    expect(ids('some filter sweep please')).toContain('.wobble')
    expect(ids('laid back')[0]).toBe('.lay')
  })

  it('has the most used first when nothing else decides', () => {
    const closed = search('closed').filter(({ id }) => ['hat', 'hat808', 'hat909'].includes(id)).map(({ uses }) => uses)
    expect(closed).toHaveLength(3)
    expect([...closed].sort((a, b) => b - a)).toEqual(closed)
    expect(ids('trumpet').slice(0, 2)).toEqual(['trumpet', 'Trumpet'])
  })
})
