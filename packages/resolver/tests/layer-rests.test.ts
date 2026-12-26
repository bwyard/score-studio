import { Arp, Clap909, Pluck, Sample, Snare, Song, SubSynth, SuperSaw, Theremin, Tom } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const notesOf = (part: ChainablePart, id: string, bar = 0) => {
  const { tracks } = resolveBar(Song({ bpm: 120, seed: 7, tracks: [part] as unknown as SongProps['tracks'] }), bar)
  const track = tracks.find(one => one.id === id)
  if (track === undefined) throw new Error(`no ${id} in ${tracks.map(one => one.id).join(', ')}`)
  return track.notes
}
/** When something hits. Notes that sound together are one hit. */
const hits = (part: ChainablePart, id: string, bar = 0) => [...new Set(notesOf(part, id, bar).map(({ beat }) => beat))]
const bars = [0, 1, 2, 3]

/** Layers without a rhythm of their own: a drum, one with its own notes, one with the notes of the part, and layers in those. */
const following = () => [Clap909(), SubSynth().note('a1'), Pluck().layer(Clap909(), SubSynth().notes(['a1', 'c2'])), Snare().layer(Clap909())]
const FOLLOWING = ['clap909-1', 'subsynth-1', 'pluck-1', 'pluck-1/clap909-1', 'pluck-1/subsynth-1', 'snare-1', 'snare-1/clap909-1']

const idOf = ({ instrumentType }: ChainablePart) => `${instrumentType}-1`
const expectTogether = (part: ChainablePart) => {
  const layered = part.layer(...following())
  bars.forEach(bar => {
    const own = hits(part, idOf(part), bar)
    expect(FOLLOWING.map(name => [name, hits(layered, `${idOf(part)}/${name}`, bar)])).toEqual(FOLLOWING.map(name => [name, own]))
  })
}

const none = (part: ChainablePart) => part.mapNotes(() => [])
const parts: ReadonlyArray<readonly [string, () => ChainablePart]> = [
  ['an arp',            () => Arp('a3 c4 e4').play('x*4')],
  ['text',              () => SuperSaw('a3 c4 [e4 am]')],
  ['a list of notes',   () => SuperSaw().notes(['a3', 'c4', 'e4'])],
  ['notes and hits',    () => SuperSaw().notes(['a3', 'c4']).play('x*4')],
  ['a drum with notes', () => Tom().notes(['a2', 'c3']).play('x*4')],
  ['a held note',       () => Theremin().note('a3')],
]

describe('.mapNotes() that leaves no notes', () => {
  it.each(parts)('silences what plays along, in the bars where it does: %s', (_name, make) => {
    expectTogether(none(make()))
    expectTogether(make().every(2, none))
    expect(hits(make().every(2, none).layer(Clap909()), `${idOf(make())}/clap909-1`, 0)).toEqual([])
    expect(hits(make().every(2, none).layer(Clap909()), `${idOf(make())}/clap909-1`, 1)).not.toEqual([])
  })

  it.each(parts.slice(0, 5))('silences it in a piece of a bar: %s', (_name, make) => { expectTogether(make().chunk(2, none)) })

  it('leaves a layer with a rhythm of its own', () => {
    expect(hits(none(Arp('a3 c4')).layer(Clap909(2)), 'arp-1/clap909-1')).toEqual([0, 2])
    expect(hits(none(SuperSaw('a3 c4')).layer(SubSynth('a1*2')), 'supersaw-1/subsynth-1')).toEqual([0, 2])
  })

  it('silences a held note as well, which goes through single rests', () => {
    const held = Theremin().note('a1')
    expect(hits(Arp(['-', 'a3']).layer(held), 'arp-1/theremin-1')).toEqual([0])
    expect(hits(none(Arp('a3 c4')).layer(held), 'arp-1/theremin-1')).toEqual([])
    expect(hits(none(SuperSaw('a3')).layer(held), 'supersaw-1/theremin-1')).toEqual([])
  })

  it('silences a layer that would put notes of its own there', () => {
    expect(hits(none(Arp('a3 c4')).layer(Pluck().mapNotes(() => ['c4'])), 'arp-1/pluck-1')).toEqual([])
    expect(hits(none(SuperSaw('a3 c4')).layer(Pluck().mapNotes(() => ['c4'])), 'supersaw-1/pluck-1')).toEqual([])
  })
})

describe('a rest in the text of an arp', () => {
  const plays = (part: ChainablePart) => bars.map(bar => notesOf(part, 'arp-1', bar).map(({ beat, frequency }) => [beat, frequency]))

  it.each<[string, (part: ChainablePart) => ChainablePart]>([
    ['as it is',       part => part],
    ['with a rhythm',  part => part.play('x*4')],
    ['with 5 hits',    part => part.play(5)],
    ['pingpong',       part => part.set({ mode: 'pingpong' })],
    ['random',         part => part.set({ mode: 'random' })],
    ['two hits each',  part => part.set({ rate: 2 })],
    ['other bars',     part => part.play('x*4').every(2, one => one.fast(2))],
  ])('plays the same as one in a list, layers included: %s', (_name, change) => {
    const [text, list] = [change(Arp('a3 ~ e4')), change(Arp(['a3', '-', 'e4']))]
    expect(plays(text)).toEqual(plays(list))
    expect(plays(text).flat().length).toBeGreaterThan(0)
    expectTogether(text)
  })

  it('takes one hit', () => { expect(hits(Arp('a3 ~ e4').play('x*4').layer(Clap909()), 'arp-1/clap909-1')).toEqual([0, 2, 3]) })
  it('takes one hit between chords, which take one for each of their notes', () => { expect(hits(Arp('am ~ f').play('x*8'), 'arp-1')).toEqual([0, 0.5, 1, 2, 2.5, 3, 3.5]) })
})

describe('a layer without a rhythm of its own', () => {
  it.each<[string, ChainablePart]>([
    ['rests in the notes for hits',     SuperSaw().play('x*4').notes(['a3', '-', 'c4'])],
    ['rests from .mapNotes()',          SuperSaw('a3*4').mapNotes(() => ['a3', '-'])],
    ['rests for whole chords',          SuperSaw('am [f c] g').mapNotes(names => names.map(name => name === 'F' ? '-' : name))],
    ['rests for some notes at once',    SuperSaw('[a3,c4] e4 [g3,b3]').mapNotes(names => names.map(name => name === 'C4' || name === 'E4' ? '-' : name))],
    ['a longer list from .mapNotes()',  SuperSaw().notes(['a3', '-', '-']).mapNotes(names => [...names, '-'])],
    ['another list in every bar',       SuperSaw().notes(['a3', 'c4']).mapNotes((names, { bar }) => [...names, ...Array<string>(bar).fill('-')])],
    ['.apply() that picks notes',       SuperSaw('a3 c4').apply(steps => steps.map(step => String(step) === 'C4' ? 0 : step))],
    ['chance for one note of a chord',  SuperSaw('[a3?0.8,c4] [e4?,g4?0.2] [a3?,c4?] c4')],
    ['chance and rests',                SuperSaw('a3*16').mapNotes(() => ['a3', '-', 'c4']).degrade(0.4)],
    ['an arp with rests in text',       Arp(['a3', '-', 'e4']).play('x*8').every(2, part => part.fast(2))],
    ['a drum with notes and no hits',   Tom().notes(['a2', 'c3', 'e3'])],
    ['a drum with a rest in its notes', Tom().play('x*4').notes(['a2', '-'])],
    ['a held note that rests in a bar',  Theremin().note('a3').mapNotes((names, { bar }) => bar % 2 === 0 ? names : ['-'])],
    ['a held note with a list of hits', Theremin().note('a3').play([1, 0, 1, 0])],
    ['a sample that fits two bars',     Sample({ path: 'a.wav', fit: 2 })],
  ])('hits exactly when the part sounds: %s', (_name, part) => {
    expectTogether(part)
    expect(bars.some(bar => hits(part, idOf(part), bar).length > 0)).toBe(true)
  })

  it('rests as much faster as it plays', () => {
    const part = SuperSaw().play('x*4').notes(['a3', '-']).layer(Clap909().fast(2))
    expect(hits(part, 'supersaw-1/clap909-1')).toEqual([0, 1, 2, 3])
  })

  it('rests with the part when it is an arp itself', () => {
    const part = Arp(['a3', '-', 'e4']).play('x*4').layer(Arp('c5 d5'))
    bars.forEach(bar => { expect(hits(part, 'arp-1/arp-2', bar)).toEqual(hits(part, 'arp-1', bar)) })
  })
})
