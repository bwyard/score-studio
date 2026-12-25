import type { TrackPlan } from '@score/bar-plan'
import { LIVE_INSTRUMENTS, OPTIONS } from '@score/dsl'
import { resolveBar } from '@score/resolver'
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
    ["kick('x', { deacy: 1 })", /kick has no option called deacy.*It has volume/],
    ["bass('a2', { wave: 'sine' })", /wave.*Use 'sawtooth', 'square'/],
    ["fm('a2').modIndex(100)", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('<2 100>')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('<2@99999999>')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('<2@0>')", /modIndex.*from 0 to 40/],
    ["fm('a2').modIndex('2 8')", /'<…>' with one for each bar/],
    ["fm('a2').modIndex(lfo(1))", /'<…>' with one for each bar/],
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
