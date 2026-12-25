import type { NotePlan } from '@score/bar-plan'
import { resolveBar, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/song-file.js'

const trackOf = (code: string, bar = 0, name?: string) =>
  resolveBar(readLiveSong(code), bar).tracks.find(({ instrument }) => name === undefined || instrument === name)
const notes = (code: string, bar = 0, name?: string): ReadonlyArray<NotePlan> => trackOf(code, bar, name)?.notes ?? []

/** The value that each note plays with, its own or that of the track. */
const heard = (code: string, setting: string, bar = 0, name?: string): ReadonlyArray<unknown> => {
  const usual = trackOf(code, bar, name)?.params
  return notes(code, bar, name).map(({ params }) => ({ ...usual, ...params })[setting])
}

describe('a setting with a value for each note', () => {
  it.each([
    ['an option', "fm('a2*4').modIndex('1 4 8 2')", 'modIndex', [1, 4, 8, 2]],
    ['an option after the notes', "fm('a2*4', { modIndex: '1 4 8 2' })", 'modIndex', [1, 4, 8, 2]],
    ['words', "bass('a2*4').wave('saw square')", 'wave', ['sawtooth', 'sawtooth', 'square', 'square']],
    ['on and off', "hat('x*4').open('false true')", 'open', [false, false, true, true]],
    ['steps inside steps', "fm('a2*4').modIndex('1 [2 3]')", 'modIndex', [1, 1, 2, 3]],
    ['repeats', "fm('a2*4').modIndex('[1 2]*2')", 'modIndex', [1, 2, 1, 2]],
    ['a rest, which leaves it as it is', "fm('a2*4').modIndex(5).modIndex('~ 2')", 'modIndex', [5, 5, 2, 2]],
    ['the resonance of a bass', "bass('a2*2').res('5 20')", 'resonance', [5, 20]],
    ['the resonance of a synth', "synth('a2*2').cut(900).res('5 20')", 'filter', [{ frequency: 900, Q: 5 }, { frequency: 900, Q: 20 }]],
    ['an envelope', "synth('a2*2').attack('0 .2').release(.3)", 'envelope', [{ attack: 0, release: 0.3 }, { attack: 0.2, release: 0.3 }]],
    ['the envelope of a drum', "kick808('x*2').decay('.3 1')", 'decay', [0.3, 1]],
    ['the tone of a drum', "snare('x*2').tone('2000 8000')", 'tone', [2000, 8000]],
    ['the glide', "synth('a2*2').glide('0 .2')", 'glide', [0, 0.2]],
    ['the speed of a file', "sample('a.wav', 'x*2').rate('1 .5')", 'rate', [1, 0.5]],
    ['a drone', "theremin('a4 c5').vibratoDepth('0 20')", 'vibratoDepth', [0, 20]],
    ['an arpeggio', "arp('am').wave('saw square')", 'wave', [...Array<string>(8).fill('sawtooth'), ...Array<string>(8).fill('square')]],
    ['a chord', "fm('[a2,c3] e3').modIndex('1 4')", 'modIndex', [1, 1, 4]],
  ])('works for %s', (_name, code, setting, expected) => { expect(heard(code, setting)).toEqual(expected) })

  it('goes on in the next bar', () => {
    expect([0, 1, 2].map(bar => heard("fm('a2*2').modIndex('<1 2> 8')", 'modIndex', bar))).toEqual([[1, 8], [2, 8], [1, 8]])
  })

  it('works for the length of notes, and what decides it', () => {
    const seconds = (code: string): ReadonlyArray<number | undefined> => notes(code).map(note => note.seconds)
    expect(seconds("synth('a2*4').dur('.1 .5')")).toEqual([0.1, 0.1, 0.5, 0.5])
    expect(seconds("synth('a2*4').dur('~ .5')")).toEqual([0.5, 0.5, 0.5, 0.5])
    expect(seconds("sample('a.wav', 'x*2').dur('.1 ~')")).toEqual([0.1, undefined])
    expect(seconds("arp('am').dur('.1 .2')").slice(6, 10)).toEqual([0.1, 0.1, 0.2, 0.2])
    expect(seconds("theremin('a4 c5').dur('.1 .2')")).toEqual([0.1, 0.2])
    const release = notes("synth().notes(['a2', 'c3']).release('.1 1')").map(note => note.seconds ?? 0)
    expect((release.at(-1) ?? 0) - (release[0] ?? 0)).toBeCloseTo(0.9)
  })

  it('is only in the notes that differ from the track', () => {
    expect(notes("fm('a2*2').modIndex('1 4')").map(({ params }) => params)).toEqual([undefined, { modIndex: 4 }])
    expect(notes("fm('a2*2').modIndex(4)").every(note => !('params' in note))).toBe(true)
  })

  it('takes a setting away again', () => {
    expect(notes("fm('a2*2').modIndex('4 ~')").map(({ params }) => params)).toEqual([undefined, { modIndex: null }])
  })

  it('is replaced by a newer value, and keeps the others', () => {
    expect(heard("fm('a2*2').modIndex('1 4').modIndex(5)", 'modIndex')).toEqual([5, 5])
    expect(heard("fm('a2*2').modIndex('1 4').modIndex('<2 3>')", 'modIndex', 1)).toEqual([3, 3])
    expect(heard("fm('a2*2').modIndex('<2 3>').modIndex('1 4')", 'modIndex', 1)).toEqual([1, 4])
    expect(heard("fm('a2*2').modIndex('<2 3>').modIndex('~ 4')", 'modIndex', 1)).toEqual([3, 4])
    expect(heard("fm('a2*2').modIndex('1 4').feedback('.1 .2').feedback(.5)", 'modIndex')).toEqual([1, 4])
    expect(heard("bass('a2*2').res('5 20').filter(800, 15)", 'resonance')).toEqual([15, 15])
    expect(heard("fm('a2*2').modIndex('1 4').every(2, modIndex(7))", 'modIndex')).toEqual([7, 7])
    expect(heard("fm('a2*2').modIndex(7).every(2, modIndex('1 4'))", 'modIndex')).toEqual([1, 4])
  })

  it('leaves the cutoff to the touch of the note', () => {
    const played = notes("synth('a2*2').cut('400 800').res('5 20')")
    expect(played.map(({ filter }) => filter)).toEqual([undefined, 1])
    expect(played[1]?.params).toEqual({ filter: { frequency: 400, Q: 20 } })
    const piece = notes("synth('a2*2').cut(400).chunk(2, cut(800))")
    expect(piece.map(({ filter, params }) => [filter, params])).toEqual([[1, undefined], [undefined, undefined]])
  })

  it('leaves it as it is in some bars', () => {
    const song = "fm('a2*2').modIndex(3).modIndex('<~ 5>')"
    expect([0, 1, 2].map(bar => heard(song, 'modIndex', bar))).toEqual([[3, 3], [5, 5], [3, 3]])
  })

  it('counts the bars that a file fits with its first speed', () => {
    const starts = (rate: string) => [0, 1, 2, 3, 4].map(bar => notes(`sample('a.wav').fit(2).rate(${rate})`, bar).length)
    expect(starts("'.5 .5'")).toEqual(starts('.5'))
    expect(starts('.5')).toEqual([1, 0, 0, 0, 1])
  })

  it('works for the one long note of a drone', () => {
    expect([0, 1].map(bar => heard("theremin().vibratoDepth('<0 20> 5')", 'vibratoDepth', bar))).toEqual([[0], [20]])
  })

  it('works in a piece of a bar', () => {
    expect(heard("fm('a2*4').modIndex(2).chunk(2, modIndex(8))", 'modIndex')).toEqual([8, 8, 2, 2])
    expect(heard("fm('a2*4').chunk(2, modIndex('1 [3 4]'))", 'modIndex', 1)).toEqual([undefined, undefined, 3, 4])
    expect(heard("bass('a2*4').wave('saw').chunk(4, wave('square'))", 'wave', 1)).toEqual(['sawtooth', 'square', 'sawtooth', 'sawtooth'])
  })

  it('works in one piece that is the whole bar', () => {
    expect(heard("fm('a2*2').chunk(1, modIndex(8))", 'modIndex')).toEqual([8, 8])
  })

  it('brings a filter to a piece of a bar', () => {
    const played = notes("synth('a2*4').chunk(2, cut('400 800').res(5))", 1)
    expect(played.map(({ params }) => params)).toEqual([undefined, undefined, ...Array<unknown>(2).fill({ filter: { frequency: 400, Q: 5 } })])
    expect(notes("synth('a2*2').chunk(1, cut('400 800'))").map(({ filter }) => filter)).toEqual([undefined, 1])
    expect(notes("kick('x*2').chunk(1, cut('400 800'))").map(({ filter }) => filter)).toEqual([undefined, undefined])
    expect(notes("synth('a2*2').res(4).chunk(2, cut(800))").map(({ filter, params }) => [filter, params])).toEqual([[undefined, { filter: { frequency: 800, Q: 4 } }], [undefined, undefined]])
  })

  it('keeps the instrument of the track', () => {
    expect(notes("synth('a2*2').chunk(1, () => fm('a2*2').modIndex(5))").map(({ params }) => params)).toEqual([undefined, undefined])
  })

  it('gives a layer with one filter for all notes the first resonance', () => {
    const filterOf = (layer: string) => trackOf(`synth('a2*2').cut(900).res('5 20').layer(${layer})`, 0, layer === 'fm()' ? 'fmsynth' : 'kick')?.effects[0]?.params
    expect(filterOf('fm()')).toMatchObject({ frequency: 900, Q: 5 })
    expect(filterOf('kick()')).toMatchObject({ frequency: 900, Q: 5 })
  })

  it('reaches the layers that play along, unless they say otherwise', () => {
    const lengths = (layer: string) => notes(`synth('a2 a2').dur('.1 .5').layer(${layer})`, 0, 'fmsynth').map(({ seconds }) => seconds)
    expect(lengths('fm()')).toEqual([0.1, 0.5])
    expect(lengths('fm().dur(.3)')).toEqual([0.3, 0.3])
    expect(lengths("fm().dur('.2 .4')")).toEqual([0.2, 0.4])
    expect(heard("sub('a2 a2').res(9).res('~ 20').layer(synth().cut(900))", 'filter', 0, 'synth')).toEqual([{ frequency: 900, Q: 9 }, { frequency: 900, Q: 20 }])
    const slides = (layer: string) => heard(`synth('a2 a2').glide('.1 .5').layer(${layer})`, 'glide', 0, 'fmsynth')
    expect(slides('fm()')).toEqual([0.1, 0.5])
    expect(slides('fm().glide(.3)')).toEqual([0.3, 0.3])
    expect(heard("synth('a2 a2').layer(fm().modIndex('1 4'))", 'modIndex', 0, 'fmsynth')).toEqual([1, 4])
    expect(heard("sub('a2 a2').res('5 20').layer(synth().cut(900))", 'filter', 0, 'synth')).toEqual([{ frequency: 900, Q: 5 }, { frequency: 900, Q: 20 }])
    expect(heard("sub('a2 a2').res('5 20').layer(synth().cut(900).res(3))", 'filter', 0, 'synth')).toEqual([{ frequency: 900, Q: 3 }, { frequency: 900, Q: 3 }])
  })

  it('stays with the notes: not in a layer with sounds of its own, and not in the bus of the layers', () => {
    const file = "synth('a2 a2').dur('.1 .5').glide('.1 .5').layer(sample('a.wav'))"
    expect(notes(file, 0, 'sample').map(({ seconds, params }) => [seconds, params])).toEqual([[undefined, undefined], [undefined, undefined]])
    expect(trackOf(file, 0, 'sample')?.params).not.toHaveProperty('glide')
    expect(trackOf(file, 0, 'bus')?.params).toEqual({})
  })

  it('says that a bus has no notes to hear it', () => {
    const song = ["kick('x*4')", "bus('kick').release('.1 .5')"].join(String.fromCharCode(10))
    expect(unheard(readLiveSong(song))).toEqual([expect.stringContaining('text for a setting of a bus')])
  })
})
