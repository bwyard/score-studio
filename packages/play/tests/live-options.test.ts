import type { TrackPlan } from '@score/bar-plan'
import { LIVE_INSTRUMENTS, OPTIONS, Song, Synth } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/song-file.js'

const track = (code: string, bar = 0): TrackPlan | undefined => resolveBar(readLiveSong(code), bar).tracks[0]
const settings = (code: string, bar = 0): unknown => track(code, bar)?.params
const inBars = (code: string, name: string, bars = 4): ReadonlyArray<unknown> =>
  Array.from({ length: bars }, (_, bar) => track(code, bar)?.params[name])

describe('options in a live song', () => {
  it('come after the notes', () => {
    expect(settings("bass('a2*8', { wave: 'square', envDepth: 5000 })")).toMatchObject({ wave: 'square', envDepth: 5000 })
    expect(track("bass('a2*8', { wave: 'square' })")?.notes).toEqual(track("bass('a2*8')")?.notes)
  })

  it('can be all there is', () => {
    expect(settings('kick909({ clickLevel: 1 })')).toMatchObject({ clickLevel: 1 })
    expect(track('kick909({ clickLevel: 1 })')?.notes).toEqual(track('kick909()')?.notes)
  })

  it.each(["sample('a.wav', { rate: 0.5 })", "sample('a.wav', 'x*4', { rate: 0.5 })"])('work on a sound file: %s', code => {
    expect(settings(code)).toMatchObject({ path: 'a.wav', rate: 0.5 })
  })

  it.each([
    ["sub('a2').envDepth(3000)", { filter: { envDepth: 3000 } }],
    ["sub('a2').filterType('highpass')", { filter: { type: 'highpass' } }],
    ["sub('a2').filterDecay(.1).filterSustain(0)", { filter: { adsr: { decay: 0.1, sustain: 0 } } }],
    ["fm('a2').modDecay(.1)", { modAdsr: { decay: 0.1 } }],
    ["synth('a2').wave('tri')", { wave: 'triangle' }],
    ["kick('x').frequency(40)", { synth: { frequency: 40 } }],
    ["hat('x').open()", { open: true }],
  ])('are commands too: %s', (code, expected) => { expect(settings(code)).toMatchObject(expected) })

  it('keep each other when they are in one group', () => {
    expect(settings("sub('a2').filterType('highpass').envDepth(500).cut(300).filterDecay(.2)"))
      .toEqual({ filter: { type: 'highpass', envDepth: 500, frequency: 300, adsr: { decay: 0.2 } } })
    expect(settings("sub('a2', { filter: { type: 'highpass', envDepth: 500, frequency: 300, adsr: { decay: .2 } } })"))
      .toEqual(settings("sub('a2').filterType('highpass').envDepth(500).cut(300).filterDecay(.2)"))
  })

  it('mean the same as the command when there is one', () => {
    expect(track("synth('a2', { volume: .5, envelope: { attack: .2 }, filter: { frequency: 500 } })")).toEqual(track("synth('a2').vol(.5).attack(.2).cut(500)"))
    expect(track("synth('a2', { volume: .5, gain: .5 })")?.gain).toBe(0.25)
    expect(track("synth('a2', { gain: .5 })")?.gain).toBe(0.5)
    expect(track("bass('a2', { cutoff: 900, resonance: 20 })")).toEqual(track("bass('a2').cut(900).res(20)"))
  })

  it('include effects in a song with imports', () => {
    const effectsOf = (part: ReturnType<typeof Synth>): unknown => resolveBar(Song(120, [part]), 0).tracks[0]?.effects
    const wet = Synth('saw').reverb(0.2)
    expect(effectsOf(wet)).toHaveLength(1)
    expect(effectsOf(Synth('saw').set({ effects: wet._effects }))).toEqual(effectsOf(wet))
  })

  it('leave the last word to what is written last', () => {
    expect(settings("bass('a2').cut(300).set({ cutoff: 900 })")).toMatchObject({ cutoff: 900 })
    expect(settings("bass('a2', { cutoff: 900 }).cut(300)")).toMatchObject({ cutoff: 300 })
    expect(settings("fm('a2').modIndex(2).modIndex(9)")).toMatchObject({ modIndex: 9 })
  })

  it('make a sound with a name', () => {
    expect(settings("acid = wave('square').envDepth(6000).res(20)\nbass('a2*8').use(acid)")).toMatchObject({ wave: 'square', envDepth: 6000, resonance: 20 })
    expect(settings("click = clickLevel(3)\nkick909('x').use(click)")).toMatchObject({ clickLevel: 3 })
    expect(settings("mine = set({ wave: 'square' })\nbass('a2*8').use(mine)")).toMatchObject({ wave: 'square' })
  })

  it('can be everything an arp or a sound file needs', () => {
    expect(track("arp({ notes: ['c4', 'e4'], mode: 'down' })")).toEqual(track("arp('c4 e4', { mode: 'down' })"))
    expect(track("arp({ notes: ['c4', 'e4'], mode: 'down' }, 'x*4')")).toEqual(track("arp('c4 e4', 'x*4', { mode: 'down' })"))
    expect(track("sample({ path: 'a.wav', rate: .5 })")).toEqual(track("sample('a.wav', { rate: .5 })"))
  })

  it('may come before the notes, and in several lists', () => {
    expect(track("bass({ wave: 'square' }, 'a2*4')")).toEqual(track("bass('a2*4', { wave: 'square' })"))
    expect(settings("bass('a2').set({ wave: 'square' }, { cutoff: 900 })")).toMatchObject({ wave: 'square', cutoff: 900 })
  })

  it.each([
    ["kick('x', { frequency: 40 })", "kick('x').frequency(40)"],
    ["synth('a2', { vol: .5, cut: 500, res: 5, pan: .5, dur: .2 })", "synth('a2').vol(.5).cut(500).res(5).pan(.5).dur(.2)"],
    ["sub('a2', { filterDecay: .2 })", "sub('a2').filterDecay(.2)"],
    ["synth('a2', { velocity: '1 .5' })", "synth('a2').vel('1 .5')"],
    ["synth('a2', { pitch: 3 })", "synth('a2').pitch(3)"],
    ["synth('a2', { oct: 1 })", "synth('a2').oct(1)"],
    ["synth('a2', { octave: -1 })", "synth('a2').octave(-1)"],
    ["seed(1)\nsynth('a2*8', { swing: .3 })", "seed(1)\nsynth('a2*8').swing(.3)"],
    ["seed(1)\nsynth('a2*8', { humanize: .02 })", "seed(1)\nsynth('a2*8').humanize(.02)"],
    ["seed(1)\nsynth('a2*8', { degrade: .5 })", "seed(1)\nsynth('a2*8').degrade(.5)"],
    ["theremin('a4 c5', { glide: 60 })", "theremin('a4 c5').glide(60)"],
    ["synth('a2', { ampAdsr: { decay: .2 } })", "synth('a2').decay(.2)"],
    ["synth('a2', { gain: .5, vol: .5 })", "synth('a2').vol(.25)"],
    ["bass('a2 c3', { slideTime: .4 }).slide([4])", "bass('a2 c3').glide(.4).slide([4])"],
  ])('take the names of commands: %s', (options, commands) => { expect(track(options)).toEqual(track(commands)) })

  it('let a command after the options have the last word about slides', () => {
    expect(settings("bass('a2 c3', { slideTime: .1 }).glide(.4)")).toMatchObject({ glide: 0.4 })
    expect(settings("bass('a2 c3', { slideTime: .1 }).glide(.4)")).not.toHaveProperty('slideTime')
  })

  it.each([
    ["hat('x').open(false)", 'hihat', false],
    ["hat('x', { open: true }).open(false)", 'hihat', false],
    ["hat808('x').open(false)", 'hihat808', false],
    ["hat808('x').open().open(false)", 'hihat808', false],
    ["hat808('x').open()", 'hihatopen808', undefined],
    ["ohat('x', { open: false })", 'hihat808', false],
    ["ohat909('x', { open: false })", 'hihat909', false],
    ["hat909('x').open()", 'hihatopen909', undefined],
    ["hat909('x').open().open(false)", 'hihat909', false],
  ])('close a hi-hat again: %s', (code, instrument, open) => {
    expect(track(code)?.instrument).toBe(instrument)
    expect(track(code)?.params['open']).toBe(open)
  })

  it('play low, middle and high drums', () => {
    const pitches = (code: string) => track(code)?.notes.map(({ frequency }) => Math.round(frequency ?? 0))
    expect(pitches("tom('c3 a2 f2')")).toEqual([131, 110, 87])
    expect(pitches("conga('c4 g3')")).toEqual([262, 196])
    expect(pitches("tom('x x')")).toEqual([0, 0])
  })

  it('open a hi-hat in some bars', () => {
    expect(inBars("hat('x*8').open().every(2, open(false))", 'open')).toEqual([false, true, false, true])
    expect(inBars("hat808('x').open('<false true>')", 'open')).toEqual([false, true, false, true])
    expect(inBars("hat('x').use(open('<false true>'))", 'open')).toEqual([false, true, false, true])
    expect(inBars("hat('x*8').every(2, open)", 'open')).toEqual([true, undefined, true, undefined])
  })

  it('change only some bars', () => {
    expect(inBars("fm('a2').modIndex(2).every(4, modIndex(8))", 'modIndex', 5)).toEqual([8, 2, 2, 2, 8])
  })
})

describe('a setting with another value for each bar', () => {
  it.each([
    ['an option', "fm('a2').modIndex('<2 8>')", 'modIndex', [2, 8, 2, 8]],
    ['an option after the notes', "fm('a2', { modIndex: '<2 8>' })", 'modIndex', [2, 8, 2, 8]],
    ['words', "bass('a2').wave('<saw square>')", 'wave', ['sawtooth', 'square', 'sawtooth', 'square']],
    ['three bars', "fm('a2').modIndex('<1 2 3>')", 'modIndex', [1, 2, 3, 1]],
    ['a value that stays', "fm('a2').modIndex('<1@3 .5>')", 'modIndex', [1, 1, 1, 0.5]],
    ['a value that is repeated', "fm('a2').modIndex('<1!2 5!2>')", 'modIndex', [1, 1, 5, 5]],
    ['the resonance', "bass('a2').res('<5 20>')", 'resonance', [5, 20, 5, 20]],
    ['the tone', "snare('x').tone('<2000 8000>')", 'tone', [2000, 8000, 2000, 8000]],
    ['the decay of a drum', "kick808('x').decay('<.3 1>')", 'decay', [0.3, 1, 0.3, 1]],
    ['on and off', "sample('a.wav').loop('<true false>')", 'loop', [true, false, true, false]],
    ['an open hi-hat', "hat('x').open('<false true>')", 'open', [false, true, false, true]],
    ['many bars of the same', "fm('a2').modIndex('<1@12 2>').modIndex('<1@2 2@10>')", 'modIndex', [1, 1, 2, 2]],
    ['the glide', "theremin('a4 c5').glide('<.1 .4>')", 'glide', [0.1, 0.4, 0.1, 0.4]],
    ['a single value', "fm('a2').modIndex('<7>')", 'modIndex', [7, 7, 7, 7]],
  ])('works for %s', (_name, code, name, expected) => { expect(inBars(code, name)).toEqual(expected) })

  it('works for the length of notes', () => {
    const lengths = [0, 1].map(bar => track("synth('a2*2').dur('<.1 .5>')", bar)?.notes[0]?.seconds)
    expect(lengths).toEqual([0.1, 0.5])
  })

  it('is replaced by a newer value, and keeps the others', () => {
    expect(inBars("fm('a2').modIndex('<2 8>').modIndex(5)", 'modIndex')).toEqual([5, 5, 5, 5])
    expect(inBars("fm('a2').modIndex('<2 8>').modIndex('<1 2 3>')", 'modIndex')).toEqual([1, 2, 3, 1])
    expect(inBars("fm('a2').modIndex('<2 8>').feedback('<.1 .2>').feedback(.5)", 'modIndex')).toEqual([2, 8, 2, 8])
  })

  it('is kept apart from other settings', () => {
    const all = "synth('a2').attack('<0 .5>').decay('<.1 .2>').sustain('<.3 .4>').release('<.5 .6>').res('<5 6>').dur('<.1 .7>')"
    const snare = "snare('x').tone('<2000 8000>').res('<5 6>')"
    expect(settings(all)).toMatchObject({ envelope: { attack: 0, decay: 0.1, sustain: 0.3, release: 0.5 }, filter: { Q: 5 } })
    expect(settings(all, 1)).toMatchObject({ envelope: { attack: 0.5, decay: 0.2, sustain: 0.4, release: 0.6 }, filter: { Q: 6 } })
    expect([0, 1].map(bar => track(all, bar)?.notes[0]?.seconds)).toEqual([0.1, 0.7])
    expect(settings(snare, 1)).toMatchObject({ tone: 8000 })
    const glide = "theremin('a4 c5').dur('<.1 .2>').glide('<.3 .4>')"
    expect([0, 1].map(bar => [track(glide, bar)?.params['glide'], track(glide, bar)?.notes[0]?.seconds])).toEqual([[0.3, 0.1], [0.4, 0.2]])
  })

  it('is replaced by the resonance of .filter(), but not by a cutoff alone', () => {
    expect(inBars("bass('a2').res('<5 20>').filter(800, 15)", 'resonance')).toEqual([15, 15, 15, 15])
    expect(inBars("bass('a2').res('<5 20>').filter(800)", 'resonance')).toEqual([5, 20, 5, 20])
  })

  it('can be inside a change, also when the part has one', () => {
    expect(inBars("bass('a2*8').res('<8 12>').every(1, res('<5 20>'))", 'resonance')).toEqual([5, 20, 5, 20])
    expect(inBars("fm('a2').modIndex('<2 8>').every(1, modIndex('<1 5>'))", 'modIndex')).toEqual([1, 5, 1, 5])
    const fast = "bass('a2*4').res('<5 20>').every(1, it => it.res(3).every(2, fast(2)))"
    expect([0, 1].map(bar => track(fast, bar)?.notes.length)).toEqual([8, 4])
  })

  it.each(['2', "'<2>'", "'<2 2>'"])('leaves earlier changes alone, as any value does: %s', value => {
    expect(inBars(`fm('a2').every(4, modIndex(1)).modIndex(${value})`, 'modIndex')).toEqual([1, 2, 2, 2])
  })

  it('does not change what chance decides', () => {
    const lengths = (values: string): ReadonlyArray<unknown> =>
      Array.from({ length: 16 }, (_, bar) => track(`seed(3)\nbass('a2*4')${values}.sometimes(fast(2))`, bar)?.notes.length)
    expect(new Set(lengths('')).size).toBe(2)
    expect(lengths(".res('<5 20>')")).toEqual(lengths(''))
    expect(lengths(".res('<5 20 9>')")).toEqual(lengths(''))
  })

  it('works in a piece of a bar', () => {
    const lengths = [0, 1].map(bar => track("synth('a2*4').chunk(2, dur('<.05 .1>'))", bar)?.notes.map(({ seconds }) => seconds))
    expect(lengths[0]?.slice(0, 2)).toEqual([0.05, 0.05])
    expect(lengths[1]?.slice(2)).toEqual([0.1, 0.1])
  })

  it.each([
    ["dur('<.05 .1>')", []],
    ["wave('<saw square>')", []],
    ["room()", [expect.stringContaining('an effect in .chunk() does nothing')]],
  ])('says when a piece of a bar cannot have it: %s', (change, expected) => {
    expect(unheard(readLiveSong(`bass('a2*4').wave('saw').chunk(4, ${change})`))).toEqual(expected)
  })

  it('stays quick in layers of layers', () => {
    const song = readLiveSong("a = fm('a2').modIndex('<1@32 5@32>')\nb = synth('a2').res('<1@32 5@32>').layer(a)\nc = sub('a2').res('<1@32 5@32>').layer(b)")
    const start = performance.now()
    const resonances = [0, 32].map(bar => JSON.stringify(resolveBar(song, bar).tracks.map(({ params }) => params)))
    // It took 11 seconds for one bar when each value was a change of its own.
    expect(performance.now() - start).toBeLessThan(1000)
    expect(resonances[0]).not.toBe(resonances[1])
  })

  it('works together with .every() and .layer()', () => {
    expect(inBars("fm('a2').modIndex('<2 8>').every(4, modIndex(1))", 'modIndex', 5)).toEqual([1, 8, 2, 8, 1])
    const layer = (bar: number): unknown => resolveBar(readLiveSong("synth('a2').layer(fm().modIndex('<2 8>'))"), bar).tracks.find(({ instrument }) => instrument === 'fmsynth')?.params['modIndex']
    expect([0, 1, 2].map(layer)).toEqual([2, 8, 2])
  })

  it('keeps the same track in every bar', () => {
    const song = readLiveSong("bass('a2*8').envDepth('<1000 5000>')")
    expect(new Set([0, 1, 2, 3].flatMap(bar => resolveBar(song, bar).tracks.map(({ id }) => id))).size).toBe(1)
  })
})

describe('a mistake in an option', () => {
  it.each([
    ["kick('x', { deacy: 1 })", /kick has no option called deacy.*It has volume, synth, and takes attack, decay, .*The rest are commands/],
    ["bass('a2', { wave: 'sine' })", /wave.*Use 'sawtooth', 'square'/],
    ["fm('a2').modIndex(100)", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('<2 100>')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('<2@99999999>')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('<2@0>')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('2 100')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('2 lots')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('2 [8')", /needs "\]"/],
    ["bass('a2').wave('saw sine')", /wave.*Use 'sawtooth', 'square'/],
    ["kick('x').res('5 20')", /Write '<5 20>' with one for each bar/],
    ["arp('am').mode('up down')", /Write '<up down>' with one for each bar/],
    ["arp('am').rate('4 8')", /Write '<4 8>' with one for each bar/],
    ["arp('am').rate('4 [8 2]')", /one for each bar and nothing else, such as '<1 2>'/],
    ["arp('am').mode('sideways')", /'random', or '<…>' with one for each bar/],
    ["sample('a.wav').fit('1 2')", /Write '<1 2>' with one for each bar/],
    ["fm('a2').modIndex('< >')", /modIndex.*from 0 to 40/],
    ["synth('a2').dur('<>')", /dur/],
    ["fm('a2').modIndex(undefined)", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex({})", /modIndex.*from 0 to 40/],
    ["fm('a2', { modIndex: {} })", /modIndex.*from 0 to 40/],
    ["fm('a2').ratio('<1 200>')", /^line 1: ratio/],
    ["synth('a2').sustain(5)", /sustain.*0–1/],
    ["synth('a2').sustain('<.5 5>')", /sustain.*0–1/],
    ["synth('a2').decay(Infinity)", /decay.*from 0 to 60/],
    ["synth('a2').decay('<0 61>')", /decay.*from 0 to 60/],
    ["synth('a2', { filter: { Q: 101 } })", /res.*from -30 to 100/],
    ["synth('a2', { filter: 500 })", /filter.*It is a group with type, Q, e.g. .filterType\(\)/],
    ["synth('a2', { effects: 5 })", /effects.*Use commands/],
    ["synth('a2', { effects: [room()] })", /effects.*Use commands/],
    ["synth('a2').every(8, set({ effects: 'reverb' }))", /effects.*Use commands/],
    ["synth('a2', { gain: .5, volume: '1 0' })", /gain and volume/],
    ["synth('a2', { gain: '1 .1', vol: .5 })", /gain and volume/],
    ["kick('x', { constructor: 1 })", /no option called constructor/],
    ["kick('x', { ['__proto__']: 5 })", /no option called __proto__/],
    ["synth('a2', { wave: 'toString' })", /Use 'sine'/],
    ["sample({ rate: .5 })", /sample needs its path/],
    ["arp({ mode: 'down' })", /arp needs its notes/],
    ["bass('a2').set()", /no list of options/],
    ["hat('x').open(5)", /open.*Use true, false/],
    ["hat('x').every(2, open(5))", /open.*Use true, false/],
    ["kick('x').open('foo')", /open.*Use true or false/],
    ["kick('x', { open: true })", /no option called open/],
    ["arp()", /arp needs its notes/],
    ["sample()", /sample needs its path/],
    ["synth('a2').note('zz')", /'zz' is not a note/],
    ["synth('a2').fill(8, set({ note: '<c4 e4>' }))", /is not a note.*play\('<c4 e4>'\)/],
    ["theremin('a4', { glide: 61 })", /glide.*0–60/],
    ["fm('a2').ratio(lfo(1))", /ratio.*cannot move by itself/],
    ["fm('a2').ratio(33)", /from 0 to 32, or text with several/],
    ["fm('a2').modIndex(lfo(1, 2))", /depth of 2 is too much/],
    ["bass('a2').envDepth('lots')", /envDepth.*from -20000 to 20000/],
    ["kick('x').wave('square')", /wave/],
    ["kick('x', 'x', { volume: 1 })", /kick takes 1 thing/],
    ["bass('a2').set('square')", /no list of options/],
  ])('is explained with its line: %s', (code, message) => {
    expect(() => readLiveSong(code)).toThrow(message)
    expect(() => readLiveSong(code)).toThrow(/^line 1/)
  })
})

/** The lowest value, the highest, and each word. */
const valuesOf = (option: (typeof OPTIONS)[string][string]): ReadonlyArray<unknown> => 'choices' in option ? option.choices : [option.least, option.most]

describe('every option of every instrument', () => {
  const instruments = Object.entries(LIVE_INSTRUMENTS).map(([name, { make }]) => [name, (make as unknown as (what: string) => { readonly instrumentType: string })('a4').instrumentType] as const)
  const all = instruments.flatMap(([name, type]) => Object.entries(OPTIONS[type] ?? {}).map(([path, option]) => [`${name} ${path}`, name, path, option] as const))

  it('covers instruments that exist', () => {
    expect(Object.keys(OPTIONS).filter(type => !instruments.some(([, known]) => known === type))).toEqual([])
    expect(all.length).toBeGreaterThan(80)
  })

  it.each(all)('%s can be set after the notes, to both ends', (_name, name, path, option) => {
    const nested = (value: unknown): unknown => path.split('.').reduceRight<unknown>((inside, key) => ({ [key]: inside }), value)
    const before = { sample: "'a.wav', 'x*4'", arp: "'c4 e4 g4', 'x*8'" }[name] ?? "'x*4'"
    // Only the notes of an arp depend on chance.
    const plans = valuesOf(option).map(value => JSON.stringify(track(`seed(1)
${name}(${before}, ${JSON.stringify(nested(value))})`)))
    expect(new Set(plans).size).toBe(valuesOf(option).length)
  })
})
