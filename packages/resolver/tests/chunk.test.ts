import { Arp, Bass303, HiHat, Kick909, lfo, noteHz, Song, SuperSaw, Synth, Theremin } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { rev } from '@score/pattern'
import { describe, expect, it } from 'vitest'
import { resolveBar, unheard } from '../src/index.js'

const songOf = (part: ChainablePart) => Song({ bpm: 120, seed: 7, tracks: [part] as unknown as SongProps['tracks'] })
const trackIn = (part: ChainablePart, bar = 0) => {
  const [track] = resolveBar(songOf(part), bar).tracks
  if (track === undefined) throw new Error('no track')
  return track
}
const round = (beat: number): number => Math.round(beat * 1000) / 1000
const beats = (part: ChainablePart, bar = 0) => trackIn(part, bar).notes.map(({ beat }) => round(beat))
const hz = (name: string): number => Number(noteHz(name).toPrecision(14))
const hats = HiHat().pattern('x*4')

describe('chunk', () => {
  it('changes the next piece in every bar, round and round', () => {
    const part = hats.chunk(4, piece => piece.fast(2))
    expect([0, 1, 2, 3, 4].map(bar => beats(part, bar))).toEqual([
      [0, 0.5, 1, 2, 3], [0, 1, 1.5, 2, 3], [0, 1, 2, 2.5, 3], [0, 1, 2, 3, 3.5], [0, 0.5, 1, 2, 3],
    ])
  })

  it('takes changes of steps', () => {
    const part = Synth().pattern('a3 c4 e4 g4').chunk(2, rev)
    expect(trackIn(part).notes.map(({ frequency }) => frequency)).toEqual(['G4', 'E4', 'E4', 'G4'].map(hz))
  })

  it.each([1, 2, 3, 5, 7, 12, 16])('loses and doubles no note between %i pieces', pieces => {
    const part = HiHat().pattern('[x x x]*4').chunk(pieces, piece => piece)
    Array.from({ length: 2 * pieces }, (_, bar) => bar + 1000).forEach(bar => { expect(beats(part, bar)).toEqual(beats(HiHat().pattern('[x x x]*4'), bar)) })
  })

  it('adds up, also with other changes', () => {
    const part = hats.chunk(4, piece => piece.fast(2)).chunk(2, piece => piece.vel(0.5)).every(2, whole => whole.fast(2))
    expect(trackIn(part, 0).notes.map(({ beat, level = 1 }) => [beat, level])).toEqual([
      [0, 0.5], [0.25, 0.5], [0.5, 0.5], [0.75, 0.5], [1, 0.5], [1.5, 0.5], [2, 1], [2.5, 1], [3, 1], [3.5, 1],
    ])
    expect(beats(part, 1)).toEqual([0, 1, 1.5, 2, 3])
  })

  it('works inside .every()', () => {
    const part = hats.every(2, whole => whole.chunk(4, piece => piece.fast(2)))
    expect([0, 1, 2].map(bar => beats(part, bar))).toEqual([[0, 0.5, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 2.5, 3]])
  })

  it('changes level, place and filter of the notes, not of the track', () => {
    const part = SuperSaw('A3').pattern('x*4').volume(0.8).pan(0.5).cut(1000)
    const track = trackIn(part.chunk(4, piece => piece.volume(0.4).pan(-0.5).cut(500)))
    expect(track).toMatchObject({ gain: 0.8, pan: 0, params: { filter: { frequency: 1000 } } })
    expect(track.notes.map(({ level, pan, filter }) => [level, pan, filter])).toEqual([[0.5, -0.5, -1], ...Array.from({ length: 3 }, () => [undefined, 0.5, undefined])])
  })

  it('takes text for them', () => {
    const track = trackIn(Bass303('a2').pattern('x*4').volume(0.5).cut(1000).chunk(2, piece => piece.volume('.5 .25').cut('500 1000')))
    expect(track.notes.map(({ level = 1, filter = 0 }) => [level, filter])).toEqual([[1, -1], [1, -1], [1, 0], [1, 0]])
  })

  it('can be silent', () => {
    expect(beats(hats.chunk(4, piece => piece.mute()))).toEqual([1, 2, 3])
    expect(trackIn(hats.mute().chunk(4, piece => piece.fast(2)))).toMatchObject({ muted: true })
  })

  it('keeps an arpeggio in its order', () => {
    const arp = Arp(['A3', 'C4', 'E4']).pattern('x*4')
    const order = (part: ChainablePart, bar: number) => trackIn(part, bar).notes.map(({ frequency }) => frequency)
    expect([0, 1, 2].map(bar => order(arp.chunk(4, piece => piece.vel(0.5)), bar))).toEqual([0, 1, 2].map(bar => order(arp, bar)))
  })

  it('leaves one note of a held instrument', () => {
    expect([0, 1, 2].map(bar => trackIn(Theremin().note('a3').chunk(2, piece => piece.octave(1)), bar).notes.map(({ frequency }) => frequency)))
      .toEqual([[hz('A4')], [hz('A3')], [hz('A4')]])
  })

  it('makes room for a piece that is early', () => {
    expect(trackIn(hats.chunk(4, piece => piece.push(50))).notes.map(({ beat }) => round(beat))).toEqual([0, 1.1, 2.1, 3.1])
  })

  it('checks its pieces and its change', () => {
    expect(() => hats.chunk(0, piece => piece)).toThrow(/chunk/)
    expect(() => hats.chunk(4, 4 as never)).toThrow(/chunk/)
  })
})

describe('what a piece cannot have', () => {
  const problems = (part: ChainablePart) => unheard(songOf(part)).map(line => line.replace(/^[^:]+: /, ''))
  const whole = 'in .chunk() does nothing, as it belongs to the whole bar'
  it.each<[string, ChainablePart, ReadonlyArray<string>]>([
    ['effects',            hats.chunk(4, piece => piece.room()),                    [`an effect ${whole}`]],
    ['sends',              hats.chunk(4, piece => piece.send('room')),              [`.send() ${whole}`]],
    ['movement',           hats.chunk(4, piece => piece.pan(lfo(1))),               [`a movement ${whole}`]],
    ['layers',             hats.chunk(4, piece => piece.layer(Kick909(4))),         [`.layer() ${whole}`]],
    ['resonance of a drum', hats.cut(900).chunk(4, piece => piece.res(9)),           ['.res() in .chunk() does nothing on hihat, where it belongs to the whole bar']],
    ['settings',           Synth('a3').chunk(4, piece => piece.glide(0.1).res(9).attack(0.2)), []],
    ['a level of its own', hats.chunk(4, piece => piece.volume(0.3)),               []],
    ['a cut from nowhere', hats.chunk(4, piece => piece.cut(900)),                  ['.cut() in .chunk() needs a .cut() on the part as well on hihat']],
    ['a cut in a note',    Synth('a3').chunk(4, piece => piece.cut(900)),           []],
    ['with layers too',    hats.layer(Kick909(4)).chunk(4, piece => piece.room()),  [`an effect ${whole}`]],
    ['nothing',            hats.volume(0.5).cut(4000).chunk(4, piece => piece.volume(0.3).cut(900).rev().pan(1).pitch(2)), []],
    ['accents',            Bass303('a2').chunk(4, piece => (piece as ReturnType<typeof Bass303>).accent([0])), []],
  ])('is named: %s', (_name, part, expected) => { expect(problems(part)).toEqual(expected) })
})
