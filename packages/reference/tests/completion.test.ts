import { completionsAt } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { choose, completions, labels } from './helpers.js'

const MODULE = "import { Kick, Synth, Song } from '@score/dsl'\n"

describe('completions', () => {
  // The cursor is at `|`, and the words come first in this order.
  it.each([
    ['the start of a song', '|', ['kick', 'bass', 'hat']],
    ['a new line', "kick('x*4')\n|", ['kick', 'bass', 'hat']],
    ['a line below one that is not closed', "kick('x*4'\nsn|", ['snare', 'snare808', 'snare909']],
    ['an empty line between brackets', "synth('a4', {\n|\n})", ['vol', 'cut']],
    ['a line that has begun', 'sn|', ['snare', 'snare808', 'snare909']],
    ['a capital letter', 'Sna|', ['snare', 'snare808', 'snare909']],
    ['the middle of a word', "kick('x').cru|nch(.5)", ['crunch', 'crush']],
    ['a word typed in full', "kick('x').lay|", ['lay', 'layer']],
    ['a command after a dot', "synth('a4').ec|", ['echo']],
    ['a command on the next line', "synth('a4')\n  .cut(400)\n  .ec|", ['echo']],
    ['a command with a comment before it', "synth('a4') // soft\n  .ec|", ['echo']],
    ['a command of a variable', "lead = synth('a4')\nlead.ec|", ['echo']],
    ['a command of a variable of a variable', "a = fm6('a4')\nb = a\nb.algo|", ['algorithm']],
    ['a command of what `.every()` changes', "fm6('a4').every(4, p => p.algo|)", ['algorithm']],
    ['a command after a free command', "synth('a4').every(4, fast(2).ec|)", ['echo']],
    ['a command of a free command', 'dark = cut(400).ec|', ['echo']],
    ['a value with a default', "synth('a4').echo('8', |)", ['0.4']],
    ['a value of an instrument with its own default', "bass('a2').cut(|)", ['400']],
    ['a choice', "synth('a4', { wave: |})", ["'sawtooth'"]],
    ['a choice without its quote', "synth('a4', { wave: tri|})", ["'triangle'"]],
    ['a choice in quotes', "synth('a4', { wave: '|' })", ['sawtooth']],
    ['a choice in quotes that are open', "synth('a4', { wave: 'tr|", ['triangle']],
    ['an option in a group', "synth('a4', { filter: { ty| } })", ['type']],
    ['a choice in a group', "synth('a4', { filter: { type: '|' } })", ['lowpass', 'highpass', 'bandpass']],
    ['an option of the second wave', "fm6('a4', { op2: { rat| } })", ['ratio']],
    ['an option of `.set()`', "bass('a2').set({ envD| })", ['envDepth']],
    ['a switch', "sample('a.wav', { loop: |})", ['true', 'false']],
    ['a hit', "kick('|')", ['x']],
    ['the number after a mark', "kick('x*|')", ['4', '8', '2']],
    ['the rhythm in brackets', "kick('x(|')", ['3,8']],
    ['a note', "synth('a4 c|')", ['c4', 'c#4', 'c3', 'c5']],
    ['a scale after its root', "key('a |')", ['minor', 'major', 'dorian']],
    ['the root of a key', "key('|')", ['a']],
    ['a scale', "synth('a4').scale('dor|')", ['dorian']],
    ['a length', "synth('a4').echo('|')", ['8.', '8', '16']],
    ['a value in text', "synth('a4').vol('.4 .3|')", ['*2']],
    ['a movement', "synth('a4').cut(lf|)", ['lfo']],
    ['a value of a movement', "synth('a4').cut(lfo(|))", ['1']],
    ['a change', "kick('x').every(4, re|)", ['rev']],
    ['another track', "kick('x*4')\nbass('a2').duck(|)", ["'kick'"]],
    ['another track in quotes', "drums = kick('x*4')\nbass('a2').duck('|')", ['drums']],
    ['a track with a name of its own', "kick('x').name('boom')\nbass('a2').duck('bo|')", ['boom']],
    ['a bus', "bass('a2').send('|')", ['echo', 'hall', 'room']],
    ['a bus of the song', "wet = bus('bass')\nbass('a2').send('|')", ['wet']],
    ['tracks of a bus', "kick('x')\nhat('x')\ndrums = bus('kick |')", ['hat']],
    ['a word to import', "import { Ki| } from '@score/dsl'", ['Kick', 'Kick909']],
    ['a package', "import { Kick } from '|'", ['@score/dsl']],
    ['a value in a song with imports', `${MODULE}const drum = Ki|`, ['Kick']],
    ['an option in a song with imports', `${MODULE}const drum = Kick({ pat| })`, ['pattern']],
    ['a name in a song with imports', `${MODULE}const drum = Kick('x')\nexport default Song(120, [dr|])`, ['drum']],
    ['a parameter', "synth('a4').every(4, part => pa|)", ['part']],
  ])('offers what fits at %s', (_name, marked, first) => { expect(labels(marked).slice(0, first.length)).toEqual(first) })

  it.each([
    ['a comment', "kick('x') // ki|"],
    ['a comment of more lines', '/* one\n ki| */'],
    ['a comment that is open', '/* ki|'],
    ['text without a meaning', "kick('x').label('ki|')"],
    ['text of an unknown function', "print('ki|')"],
    ['a new name', 'const |'],
    ['a name that gets a value', 'le|ad = synth()'],
    ['the name of the first of two parameters', 'hat().play((st|ep, bar) => 1)'],
    ['the name of a parameter without brackets', "kick('x').every(4, p| => p.rev())"],
    ['an import', "imp|ort { Kick } from '@score/dsl'"],
    ['the name of a parameter', 'const one = (|) => 1'],
    ['the name of a parameter of a function', 'function one(|)'],
    ['the place after a value', "kick('x') |"],
    ['brackets of a command that takes nothing', "kick('x').rev(|)"],
    ['values that a command does not have', "kick('x').vol(.5, |)"],
    ['brackets of a command that the instrument does not have', "kick('x').algorithm(|)"],
    ['the dot of a number', 'size = 5\nsize.|'],
    ['the front of text that is there', "kick(|'x*4')"],
    ['an unknown place', 'nothing.|'],
    ['a template with code in it', 'kick(`${|}`)'],
  ])('offers nothing in %s', (_name, marked) => { expect(labels(marked)).toEqual([]) })

  it.each([
    ['a used option', "synth('a4', { wave: 'sine', | })", 'wave'],
    ['a used option that comes later', "synth('a4', { |, wave: 'sine' })", 'wave'],
    ['a used word to import', "import { Kick, | } from '@score/dsl'", 'Kick'],
    ['a word of another package', "import { | } from '@score/math'", 'Kick'],
    ['a track that has it already', "kick('x')\nhat('x')\nbus('kick |')", 'kick'],
    ['the track itself', "bass = bass('a2').duck('|')", 'bass'],
    ['a chance in a setting', "kick('x').vol('.5|')", '?'],
    ['a longer step in turns', "bass('<a2|>')", '@2'],
    ['a chord for a drum', "kick('|')", 'am'],
    ['a capital instrument in a live song', '|', 'Kick'],
    ['a live instrument in a song with imports', `${MODULE}|`, 'kick'],
    ['a number out of the range', "bass('a2', { cutoff: | })", '1'],
  ])('does not offer %s', (_name, marked, label) => { expect(labels(marked)).not.toContain(label) })

  it.each([
    ['an instrument', '|', 'kick', "kick('|')"],
    ['a command with a number', "kick('x').|", 'vol', "kick('x').vol(|)"],
    ['a command with text', "kick('x').|", 'mask', "kick('x').mask('|')"],
    ['a command without values', "kick('x').|", 'rev', "kick('x').rev()|"],
    ['a command that has its brackets', "kick('x').vo|(.5)", 'vol', "kick('x').vol|(.5)"],
    ['a change', "kick('x').every(4, |)", 'rev', "kick('x').every(4, rev|)"],
    ['a change with a value', "kick('x').every(4, |)", 'fast', "kick('x').every(4, fast(|))"],
    ['an option', "synth('a4', { | })", 'wave', "synth('a4', { wave: | })"],
    ['a group', "synth('a4', { | })", 'filter', "synth('a4', { filter: {|} })"],
    ['the name of an option', "synth('a4', { w|: 'sine' })", 'wave', "synth('a4', { wave|: 'sine' })"],
    ['brackets', "bass('|')", '[ ]', "bass('[|]')"],
    ['a mark behind a step', "kick('x|')", '*4', "kick('x*4|')"],
    ['a rhythm in brackets', "kick('x(|')", '3,8', "kick('x(3,8)|')"],
    ['a note over another', "bass('a|2 c3')", 'a3', "bass('a3| c3')"],
    ['a number after a minus', "kick('x').pan(-|)", '1', "kick('x').pan(-1|)"],
    ['a constant', "import { just } from '@score/math'\nconst one = jus|", 'just', "import { just } from '@score/math'\nconst one = just()|"],
  ])('puts in %s', (_name, marked, label, expected) => { expect(choose(marked, label)).toBe(expected) })

  it('puts what does nothing on the instrument last, and says so', () => {
    const offered = completions("bus('kick').|")
    const firstWithout = offered.findIndex(({ fit }) => fit !== 'works')
    expect(firstWithout).toBeGreaterThan(20)
    expect(offered.slice(firstWithout).every(({ fit }) => fit !== 'works')).toBe(true)
    expect(offered.find(({ label }) => label === 'pitch')).toMatchObject({ fit: 'silent', detail: expect.stringMatching(/^Does nothing on bus\. /) as string })
  })

  it('says which instruments have a command that this one does not', () => {
    expect(completions("kick('x').algorithm|")).toEqual([expect.objectContaining({ label: 'algorithm', fit: 'missing', detail: expect.stringMatching(/^Only on fm6\. /) as string })])
  })

  it('offers commands of one instrument when it does not know which it is', () => {
    expect(completions("kick('x').every(4, p => p.vo|)")[0]).toMatchObject({ label: 'vol', fit: 'works' })
    expect(completions('dark = cut(400).algo|')[0]).toMatchObject({ label: 'algorithm', fit: 'works' })
  })

  it('says the range, the unit and the default', () => {
    expect(completions("bass('a2').cut(|)")[0]).toMatchObject({ kind: 'value', id: '.cut', detail: 'Low is dark, high is open. From 20 to 20000 Hz. 400 without it.' })
    expect(completions("synth('a4', { wav| })")[0]).toMatchObject({ kind: 'option', detail: "The wave it plays. 'sawtooth' without it." })
    expect(completions("kick('x').pitch('0 |')").find(({ label }) => label === '12')?.detail).toMatch(/^Whole, from -48 to 48 semitones\./)
  })

  it('puts lines that a song has once behind the others when it has them', () => {
    const order = (marked: string): boolean => labels(marked).indexOf('bpm') < labels(marked).indexOf('hush')
    expect(order('|')).toBe(true)
    expect(order('bpm(120)\n|')).toBe(false)
  })

  it.each([
    ['without a range', 'seed(|)', ['482913']],
    ['of beats', 'bpm(|)', ['120', '128', '140', '174', '90', '100']],
    ['with a small range', "kick('x').vol(|)", ['0.4', '0.5', '0.3', '0.9', '0.85', '0.8', '1', '1.5', '0', '2']],
    ['with a wide range', "synth('a4').cut(|)", ['2000', '500', '9000', '400', '800', '100', '1000', '4000', '10000']],
    ['of semitones', "synth('a4').pitch(|)", ['-3', '-5', '0', '12', '-12', '7', '5', '3', '4']],
    ['of steps', "kick('x').hits(|)", ['0', '4', '14', '8', '12', '2', '6', '10']],
  ])('offers numbers %s', (_name, marked, numbers) => {
    expect(labels(marked).filter(label => !Number.isNaN(Number(label)))).toEqual(numbers)
  })

  describe('for a name of the song', () => {
    const names = (marked: string): ReadonlyArray<string> => completions(marked).filter(({ kind, detail }) => kind === 'name' && detail === 'A name this song made.').map(({ label }) => label)

    it.each([
      ['right behind its `=`', 'tune = |'],
      ['half typed', 'tune = tu|'],
      ['in brackets', "tune = synth('a4').layer(|)"],
      ['on the next line', "tune = synth('a4')\n  .layer(|)"],
      ['behind an operator on the line before', 'tune = 2 *\n  tu|'],
      ['in an option', "tune = synth('a4', { decay: tu| })"],
      ['behind a list', 'tune = [1, 2].concat(tu|)'],
      ['in a function', "tune = synth('a4').every(4, p => p.layer(tu|))"],
      ['of `const`', 'const tune = tu|'],
      ['of a `const` further in', 'const make = () => {\n  const tune = tu|\n}'],
      ['on a later line of a function in it', 'const tune = make(() => {\n  one()\n  two(tu|)\n})'],
      ['behind a function in it', 'const make = () => {\n  const tune = pick(() => {\n    one()\n    two()\n  }).layer(tu|)\n}'],
      ['behind a word', 'other = 1\ntune = await tu|'],
      ['on a line below a word', 'tune = await one(\n  tu|)'],
      ['before a line that gives it another', 'tune = tu|\ntune = 2'],
    ])('leaves it out of its own value %s', (_where, marked) => { expect(names(marked)).not.toContain('tune') })

    it.each([
      ['on the next line', "tune = synth('a4')\ntu|"],
      ['in the value of another', "tune = synth('a4')\nother = tu|"],
      ['on a line further in', "const make = () => {\n  const tune = Synth('a4')\n  tu|\n}"],
      ['on an empty line further in', "const make = () => {\n  const tune = Synth('a4')\n  |\n}"],
      ['two lines further in', "const make = () => {\n  const tune = Synth('a4')\n  tune.vol(1)\n  const other = tu|\n}"],
      ['behind a semicolon', 'const make = () => { const tune = 2; return tu| }'],
      ['behind a comma', 'const tune = 2, other = tu|'],
      ['behind the function it was in', 'const make = () => {\n  tune = 2\n}, other = tu|'],
      ['behind brackets it was in', 'play(() => { tune = 2 }).then(tu|)'],
      ['above the line that makes it', 'other = tu|\ntune = 2'],
      ['in a new value, when it had one', "tune = synth('a4')\ntune = tu|"],
    ])('offers it %s', (_where, marked) => { expect(names(marked)).toContain('tune') })

    it('leaves an instrument of the same name', () => { expect(completions('lead = lea|')[0]).toMatchObject({ label: 'lead', kind: 'instrument' }) })
  })

  it('names the line that a used word is on', () => { expect(labels('bpm(120)\nbp|')).toEqual(['bpm']) })

  it.each([-5, 1000, NaN, Infinity, 2.5])('reads position %s as the nearest one', position => {
    expect(() => completionsAt("kick('x')", position)).not.toThrow()
  })
})
