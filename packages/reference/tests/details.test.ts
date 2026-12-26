import { search } from '@score/reference'
import type { Completion } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { choose, completions, help, labels } from './helpers.js'

const MODULE = "import { Kick, Synth, Song } from '@score/dsl'\n"

const offered = (marked: string, wanted: string): Completion | undefined => completions(marked).find(({ label }) => label === wanted)

/** Which kind, entry and line of detail a completion has. */
const about = (marked: string, wanted: string): string => {
  const { kind, id, detail, fit } = offered(marked, wanted) ?? { kind: 'nothing', id: '', detail: '', fit: 'nothing' }
  return `${kind} ${id} ${fit}: ${detail}`
}

describe('a completion', () => {
  it.each([
    ['|', 'kick', 'instrument kick works: A short, round kick.'],
    ['|', 'hush', 'line hush works: Silence everything.'],
    ["kick('x').|", 'rev', 'command .rev works: Play the pattern backwards.'],
    ["bass('a2').|", 'filter', 'command bass.filter works: Set cutoff and resonance together.'],
    ["synth('a2').|", 'filter', 'command .filter works: Take away everything above a frequency.'],
    ["kick('x').every(4, |)", 'p => p', 'value .every works: A change of your own. Go on with a dot.'],
    ["lead = fm6('a4')\n|", 'lead', 'name fm6 works: A name this song made.'],
    ['size = 5\n|', 'size', 'name  works: A name this song made.'],
    ["kick('x').every(4, part => |)", 'part', 'name  works: What this function gets.'],
    ["fm6('a4', { | })", 'algorithm', "option fm6.algorithm works: How the si"],
    ["kick('x')\nbass('a2').duck('|')", 'kick', 'name kick works: A track of this song: A short, round kick.'],
    ["kick('x').name('boom')\nbass('a2').duck('|')", 'boom', 'name  works: A track of this song.'],
    ["bass('a2').send('|')", 'room', 'name .send works: A bus that is always there.'],
    ["import { | } from '@score/dsl'", 'Kick', 'name Kick works: A short, round kick.'],
    ["import { Kick } from '|'", '@score/dsl', 'text  works: A package of Score.'],
    ["kick('|')", 'x', 'text text x ~ x ~ works: A hit.'],
    ["kick('|')", 'x*4', 'text  works: As in the examples.'],
    ["kick('|')", '< >', 'text text <a2 c3> works: One in each bar, in turn.'],
    ["kick('x|')", '*4', 'text text x*4 works: Four in the time of one.'],
    ["kick('x*|')", '8', 'text text x*4 works: 8 times in the time of one.'],
    ["synth('a4 |')", 'a4', 'text text a2 c#3 eb3 works: A note this song has.'],
    ["synth('a4 |')", 'c3', 'text text a2 c#3 eb3 works: The note c3.'],
    ["synth('a4').vol('|')", '~', 'text  works: It stays as it was.'],
    ["synth('a4').vol('|')", '1', 'text  works: From 0 to 2.'],
    ["synth('a4').modulate('|')", 'pan', 'text  works: One of its choices.'],
    ["synth('a4', { wave: '|' })", 'sine', "text  works: 'sawtooth' without it."],
    ["key('a |')", 'dorian', 'text scale works: The dorian scale.'],
    ["synth('a4').echo('|')", '8.', 'text .echo works: Three 16ths.'],
    ['drop(|)', '16', 'value drop works: How long it is. In bars.'],
    [`${MODULE}const one = Synth({ effects: [|] })`, 'Synth', 'instrument Synth works: A plain synth: one wave, and a filter if you add one.'],
    [`${MODULE}const one = Synth({ effects: [|] })`, 'Delay', 'effect Delay works: Repeat the sound as an echo.'],
    [`${MODULE}const one = Kick({ pattern: [|] })`, '1', 'value Kick works: A hit, or the first of the numbers.'],
    [`${MODULE}const one = Kick({ pattern: [|] })`, '0', 'value Kick works: A rest, or the start.'],
    [`${MODULE}const song = Song({ | })`, 'theme', 'option Song silent: '],
  ])('at %s for %s says where to read on', (marked, wanted, expected) => { expect(about(marked, wanted)).toContain(expected) })

  it.each([
    ["kick('x').algorithm|", 'algorithm', 'Only on fm6. '],
    ["kick('x').envDepth|", 'envDepth', 'Only on bass and sub. '],
    ["kick('x').wave|", 'wave', ' and others. '],
  ])('at %s says which instruments have %s', (marked, wanted, expected) => { expect(offered(marked, wanted)).toMatchObject({ fit: 'missing', detail: expect.stringContaining(expected) as string }) })

  it('says that a command has no effect yet', () => {
    const silent = completions("kick('x').|").filter(({ fit, detail }) => fit === 'silent' && detail.startsWith('Does nothing yet. '))
    expect(silent.length).toBeGreaterThan(0)
  })

  it('has one line of detail', () => {
    ['|', "kick('x').|", "synth('a4', { | })", "synth('|')", "synth('a4').cut(|)"].forEach(marked => {
      expect(completions(marked).filter(({ detail }) => detail === '' || detail.includes('\n') || /undefined| {2}|^ | $/.test(detail))).toEqual([])
    })
  })
})

describe('what plays', () => {
  const has = (marked: string, wanted: string): boolean => offered(marked, wanted)?.fit === 'works'

  it.each([
    ['another name that comes later', 'b.|\nb = fm6()', 'algorithm'],
    ['the name as it was last given', 'b = kick()\nb = fm6()\nb.|\nb = kick()', 'algorithm'],
    ['a name from a longer line', "b = kick('x')\n  .vol(1)\nc = fm6('a4').vol(1)\nc.|", 'algorithm'],
    ['a command in brackets in brackets', "fm6('a4').every(4, p => p.every(2, q => q.|))", 'algorithm'],
    ['the outer function in the inner one', "fm6('a4').every(4, p => p.layer(kick('x').every(2, q => p.|)))", 'algorithm'],
    ['a function with brackets around its value', "fm6('a4').every(4, (p) => p.|)", 'algorithm'],
    ['a free command in a free command', "fm6('a4').every(4, fast(2).every(2, rev().|))", 'algorithm'],
    ['a free command in a list of values', "fm6('a4').layer(rev().|)", 'algorithm'],
    ['an instrument with imports', "import { FM6 } from '@score/dsl'\nconst b = FM6('a4')\nb.|", 'algorithm'],
    ['an instrument with imports in place', "import { FM6 } from '@score/dsl'\nconst b = FM6('a4').|", 'algorithm'],
    ['a function of the song', "import { Kick } from '@score/dsl'\nconst make = () => Kick('x')\nmake().|", 'rev'],
    ['an instrument of the song', "import { createPart } from '@score/dsl'\nconst mine = createPart({})\nmine.|", 'rev'],
    ['the lines mute and solo as commands', "kick('x').every(4, mute().|)", 'rev'],
    ['a parameter of a function of the song', 'const change = part => part.|', 'rev'],
  ])('is known for %s', (_name, marked, wanted) => { expect(has(marked, wanted)).toBe(true) })

  it('is not the instrument inside for a function around it', () => {
    expect(offered("kick('x').every(4, p => p.|)", 'algorithm')?.fit).toBe('missing')
    expect(offered("fm6('a4').layer(kick('x').|)", 'algorithm')?.fit).toBe('missing')
    expect(offered("fm6('a4').every(4, fast(2)).layer(kick('x').every(2, rev().|))", 'algorithm')?.fit).toBe('missing')
  })

  it.each([
    ['numbers', 'b = 4\nb.|'], ['text', "'kick'.|"], ['a movement', 'lfo(1).|'], ['a line', 'bpm(120).|'], ['a name of itself', 'b = b\nb.|'], ['names in a circle', 'a = b\nb = a\na.|'],
    ['a list', '[1, 2].|'], ['the value of a function that makes no part', "kick('x').apply(steps => steps.|)"], ['a function with imports', "import { fast } from '@score/pattern'\nfast(2).|"],
    ['a live instrument in a song with imports', "import { Kick } from '@score/dsl'\nkick('x').|"],
  ])('is nothing for %s', (_name, marked) => { expect(labels(marked)).toEqual([]) })

  it('is not read from names in comments, text or options', () => {
    expect(labels("one = { two: fm6() }\n// two = fm6()\nthree = 'two = fm6()'\ntwo.|")).toEqual([])
    expect(labels("one.two = fm6('a4')\ntwo.|")).toEqual([])
    expect(labels('one == fm6()\none.|')).toEqual([])
  })
})

describe('the names of a song', () => {
  it('are its variables and imports, in a song with imports', () => {
    const names = completions("import { Kick, Song as All } from '@score/dsl'\nconst one = Kick()\nlet two = 1\nfunction three() {}\nconst list = [|]").filter(({ kind }) => kind === 'name').map(({ label }) => label)
    expect(names).toEqual(expect.arrayContaining(['All', 'one', 'two', 'three']))
    expect(names.filter(name => ['as', 'from', 'const', 'function', 'import'].includes(name))).toEqual([])
  })

  it('do not have the word that is being typed', () => { expect(labels('one = 1\non|e = 2')).toEqual([]); expect(labels("const abc = [xy|]\nconst xyz = 'a'")).toEqual(['xyz']) })

  it.each([
    ['lines that make an instrument', "kick('x')\nlow = bass('a2')\nsize = 4\nbpm(120)\ndark = cut(400)\nsynth('a4').duck('|')", ['kick', 'low']],
    ['names that are given', "kick('x').name('one')\nhat('x').name('not one')\nbass('a2').name(4)\nsynth('a4').duck('|')", ['bass', 'hat', 'kick', 'one']],
    ['names that are given in a song with imports', "import { Kick } from '@score/dsl'\nconst drum = Kick('x').name('boom')\nconst low = Kick().duckWith('|')", ['boom']],
    ['each name once', "kick('x')\nkick('x')\nsynth('a4').duck('|')", ['kick']],
    ['no instrument inside a line', "synth('a4').layer(kick('x'))\nhat('x').duck('|')", ['synth']],
  ])('are tracks for %s', (_name, marked, tracks) => { expect([...labels(marked)].sort()).toEqual(tracks) })

  it('are buses when they are one', () => {
    expect(labels("kick('x')\nwet = bus('kick')\nsynth('a4').send('|')")).toEqual(['wet', 'echo', 'hall', 'room'])
    expect(labels("kick('x')\nhat('x')\nsnare('x')\nmute('kick, |')")).toEqual(['hat', 'snare'])
    expect(labels("kick('x')\nhat('x')\nsnare('x')\nmute('|, kick')")).toEqual(['hat', 'snare'])
    expect(labels("kick('x')\nhat('x')\nmute('ki|ck')")).toEqual(['kick'])
  })
})

describe('text', () => {
  it.each([
    ['hits', "hat('|')", ['x', 'x*8'], ['a2', 'c3', 'am', '0']],
    ['notes for a drum with notes', "tom('|')", ['x', 'a2', '0', '--x-'], ['am']],
    ['hits for a mask', "synth('a4').mask('|')", ['x', '--x-', '~'], ['a2', 'am']],
    ['the rhythm of an arp', "arp('a3 c4', '|')", ['x', '--x-'], ['a2', 'am']],
    ['the notes of an arp', "arp('|')", ['a2', 'am', '0'], ['--x-']],
    ['notes', "synth('|')", ['a2', 'eb4', 'f#7', 'am', 'c#m7', '0', '7', '~', '-', '_', '[ ]', '< >', 'x'], ['--x-', '*2']],
    ['values', "synth('a4').vol('|')", ['0', '2', '0.4', '~', '[ ]'], ['x', 'a2', '_']],
    ['values with a default', "synth('a4', { wave: '|' })", ['sine', 'square'], ['x', '1']],
    ['roots and keys', "key('|')", ['c', 'f#', 'am', 'bbm'], ['minor']],
    ['chords', "import { chord } from '@score/dsl'\nchord('c4', '|')", ['major', 'minor7'], ['c4', 'x']],
    ['one note', "synth('a4').note('|')", ['c3', 'a4'], ['am', 'x', '~']],
    ['steps of a key', "import { progression } from '@score/dsl'\nprogression(['|'])", ['I', 'V', 'vi', 'ii°'], ['c3', 'x']],
  ])('offers %s', (_name, marked, fitting, others) => {
    const all = labels(marked)
    expect(all).toEqual(expect.arrayContaining(fitting))
    expect(all.filter(label => others.includes(label))).toEqual([])
  })

  it.each([
    ['behind a hit', "kick('x|')", true], ['behind a note', "synth('a4|')", true], ['behind a chord', "synth('am7|')", true], ['behind a number', "synth('0 4|')", true], ['behind a bracket', "synth('[a4 c4]|')", true], ['before another step', "synth('a4| c4')", true],
    ['before a closing bracket', "synth('[a4|]')", true], ['behind a rest', "synth('~|')", false], ['behind a space', "synth('a4 |')", false], ['in a step', "synth('a|4')", false], ['before a mark', "synth('a4|*2')", false], ['in an empty text', "synth('|')", false], ['behind another mark', "synth('a4*2|')", false],
  ])('offers what changes a step %s', (_name, marked, isOffered) => { expect(labels(marked).includes('*2')).toBe(isOffered) })

  it('makes steps longer, but not in turns, and leaves them out by chance, but not for a setting', () => {
    expect(labels("synth('a4|')")).toEqual(expect.arrayContaining(['@2', '?', '!2', '(3,8)']))
    expect(labels("synth('<a4|>')")).not.toContain('@2')
    expect(labels("synth('[<a4> c4|]')")).toContain('@2')
    expect(labels("synth('<[a4 c4|]>')")).toContain('@2')
    expect(labels("synth('a4').vol('1|')")).toContain('@2')
  })

  it('puts the number of a note before what changes it', () => {
    expect(labels("synth('c|')").indexOf('c3')).toBeLessThan(labels("synth('c|')").indexOf('*2'))
    expect(labels("synth('a4|')").indexOf('*2')).toBeGreaterThan(-1)
    expect(labels("kick('x|')").slice(0, 2)).toEqual(['*2', '*4'])
  })

  it.each([
    ["kick('x*|4')", '8', "kick('x*8|')"], ["kick('x*1|6 x')", '16', "kick('x*16| x')"], ["kick('x(|3,8)')", '5,8', "kick('x(5,8|)')"], ["kick('x?|')", '0.3', "kick('x?0.3|')"], ["bass('a2@|')", '3', "bass('a2@3|')"], ["bass('a2!|')", '3', "bass('a2!3|')"],
    ["key('a mi|nor')", 'minor pentatonic', "key('a minor pentatonic|')"], ["key('  a |')", 'major', "key('  a major|')"], ["key('c# |')", 'blues', "key('c# blues|')"], ["key('c| minor')", 'c#', "key('c#| minor')"],
    ["synth('a4').vol('.5 |1')", '2', "synth('a4').vol('.5 2|')"], ["synth('a4').vol('1*|')", '4', "synth('a4').vol('1*4|')"], ["synth('a4').scale('mi|nor', 'a')", 'minor pentatonic', "synth('a4').scale('minor pentatonic|', 'a')"],
    ["synth(\"|\")", 'a4', 'synth("a4|")'], ['synth(`|`)', 'a4', 'synth(`a4|`)'], ["synth('a4 [c4 |e4]')", 'g4', "synth('a4 [c4 g4|]')"], ["bus('ki|')\nkick('x')", 'kick', "bus('kick|')\nkick('x')"],
  ])('takes the right piece away at %s', (marked, wanted, expected) => {
    expect(choose(marked, wanted)).toBe(expected)
  })

  it('reads text that is still open up to the end of its line', () => {
    expect(labels("synth('a4 |\nkick('x')")).toContain('c3')
    expect(labels("kick('x').label('it\\'s |')")).toEqual([])
    expect(labels("kick(`x ${'a'} |`)")).toEqual([])
  })
})

describe('options', () => {
  it.each([
    ['a switch that is on without it', "sample('a.wav', { keyLock: |})"], ['a number', "synth('a4', { decay: |})"], ['a value of `.set()`', "synth('a4').set({ vol: |})"], ['an option by the name of its command', "synth('a4', { cut: |})"],
  ])('offer values for %s', (_name, marked) => { expect(completions(marked)[0]?.kind).toBe('value') })

  it('go on with what an object in the object has', () => {
    expect(labels("kick('x').hits(0, { | })")).toEqual(['of'])
    expect(labels("synth('a4', { filter: { type: 'lowpass', | } })")).not.toContain('type')
    expect(labels("synth('a4', { filter: { type: 'lowpass' }, | })")).toEqual(expect.arrayContaining(['wave', 'attack']))
    expect(labels("synth('a4', { filter: { type: 'lowpass' }, | })")).not.toContain('filter')
    expect(labels("synth('a4', { type: 1, | })").filter(label => label.includes('.'))).toEqual([])
    expect(labels("synth('a4', { 'wave': 'sine', | })")).not.toContain('wave')
    expect(labels("synth('a4', { | }, { wave: 1 })")).toContain('wave')
    expect(labels("synth('a4', { |\nsynth('a4', { wave: 1 })")).toContain('wave')
    expect(labels("nothing({ | })")).toEqual([])
    expect(labels('synth({ | })')).toContain('wave')
  })

  it('are not lines', () => { expect(labels("const one = () => {\n  |\n}")).toContain('kick'); expect(labels("return { | }")).toEqual([]) })

  it('are offered after a minus only as positive numbers', () => {
    expect(labels("kick('x').pan(-|)")).toEqual(['0.5', '1'])
    expect(labels("shift = 2\nkick('x').pan(-|)")).toEqual(['0.5', '1', 'shift'])
    expect(labels("kick('x').pan(-|)").filter(label => label.startsWith('-') || label.startsWith("'"))).toEqual([])
  })
})

describe('places in JavaScript', () => {
  it.each([
    ['return', `${MODULE}const make = () => { return |}`, 'Kick'], ['export default', `${MODULE}export default |`, 'Song'], ['another statement', 'bpm(120); |', 'kick'], ['an operator', 'x = 1 + |', 'kick'], ['the first of two values', "arp(|, 'x')", "''"],
    ['a line after a line without a comma', "x = 1\n  |", 'kick'],
  ])('offer something after %s', (_name, marked, wanted) => { expect(labels(marked)).toContain(wanted) })

  it.each([
    ['another word', 'kick |'], ['a word before', "one |kick('x')"], ['a closing bracket', '(1) |'], ['a function', "if (|) => 1"], ['if', "i|f (1) kick('x')"], ['the names of an object', 'const { | } = one'], ['a failed try', 'catch (|)'],
  ])('offer nothing after %s', (_name, marked) => { expect(labels(marked)).toEqual([]) })

  it('offer letters in the middle of a word only when there are two', () => {
    expect(labels("kick('x').ow|")).toEqual(expect.arrayContaining(['slow', 'lowcut']))
    expect(labels("kick('x').w|").every(label => label.startsWith('w'))).toBe(true)
    expect(labels("synth('a4').cut(00|)")).toEqual([])
    expect(labels("synth('a4').scale('in|')").every(label => label.startsWith('in'))).toBe(true)
  })
})

describe('comments', () => {
  it.each([
    ['behind a closed one', '/* a */|', true], ['in a closed one', '/* a *|/', false], ['at the end of an open one', '/* a|', false], ['at the end of a short one', '/*/|', false], ['at the end of a line', '// a|', false], ['on the line below', '// a\n|', true], ['before one', '|// a', true],
  ])('end at the right place: %s', (_name, marked, isOffered) => { expect(labels(marked).length > 0).toBe(isOffered) })
})

describe('help', () => {
  it.each([
    ["kick('x').vol(|)", 0], ["synth('a4').echo('8', .5|)", 1], ["synth('a4').echo('8', |)", 1], ["kick('x').hits(0, 4, 8|)", 2],
  ])('counts the values at %s', (marked, index) => { expect(help(marked)?.index).toBe(index) })

  it('keeps the value that repeats for all that follow', () => {
    expect(help("kick('x').hits(0, 4, 8|)")?.setting?.name).toBe('steps')
    expect(help("kick('x').vol(1, 2|)")?.setting).toBeUndefined()
  })

  it('knows the instrument of a line and of a name', () => {
    expect(help("ki|ck('x')")?.instrument).toBe('kick')
    expect(help("lead = fm6('a4')\nlea|d.vol(1)")?.instrument).toBe('fm6')
    expect(help("lead = fm6('a4')\nle|ad('a4')")?.id).toBe('lead')
    expect(help("bpm|(120)")?.instrument).toBeUndefined()
  })
})

describe('search', () => {
  const ids = (text: string): ReadonlyArray<string> => search(text).map(({ id }) => id)

  it.each([
    ['two letters wrong in four', 'kjjk'], ['one letter wrong in two', 'zq'], ['three letters wrong in a long word', 'cxmxrxssor'],
  ])('does not guess with %s', (_name, text) => { expect(ids(text)).toEqual([]) })

  it('takes the nearest word', () => { expect(ids('klick')[0]).toBe('kick'); expect(ids('claap')[0]).toBe('clap'); expect(ids('tremelo')[0]).toBe('.tremolo') })

  it('puts live words before those to import, and the exact name before longer ones', () => {
    expect(ids('kick').slice(0, 2)).toEqual(['kick', 'Kick'])
    expect(ids('echo').slice(0, 2)).toEqual(['.echo', '.delay'])
    expect(ids('hat')[0]).toBe('hat')
    expect(ids('rev')[0]).toBe('.rev')
  })

  it('reads a long question', () => { expect(ids(`${'please '.repeat(20)}`)).toEqual(ids('please')) })
})
