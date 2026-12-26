import { Arp, Bass303, Bus, Guitar, HiHat, Kick, Kick909, lfo, noteHz, Pluck, Snare, Song, SubSynth, SuperSaw, Synth, Theremin } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { Delay } from '@score/effects'
import { fast, rev, slow } from '@score/pattern'
import { describe, expect, it } from 'vitest'
import { resolveBar, unheard } from '../src/index.js'

type Built = Pick<ChainablePart, '_type' | 'instrumentType'>

const songOf = (part: Built, bpm = 120) => Song({ bpm, seed: 7, tracks: [part] as unknown as SongProps['tracks'] })
const trackIn = (part: Built, bar: number, bpm = 120) => {
  const track = resolveBar(songOf(part, bpm), bar).tracks[0]
  if (track === undefined) throw new Error('no track')
  return track
}

/** Beats in each of the first bars, rounded so thirds can be written down. */
const beats = (part: Built, bars = 1): ReadonlyArray<ReadonlyArray<number>> =>
  Array.from({ length: bars }, (_, bar) => trackIn(part, bar).notes.map(({ beat }) => Math.round(beat * 1000) / 1000))

const hz = (name: string): number => Number(noteHz(name).toPrecision(14))
const pitches = (part: Built, bar = 0): ReadonlyArray<number | undefined> => trackIn(part, bar).notes.map(note => note.frequency)
const melody = (part: Built, count: number): ReadonlyArray<number | undefined> => pitches(part).slice(0, count)

const FOUR = [0, 1, 2, 3]
const EIGHT = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]

describe('speed', () => {
  it.each<[string, Built, ReadonlyArray<ReadonlyArray<number>>]>([
    ['slow(2) takes two bars',         Kick(4).slow(2),                 [[0, 2], [0, 2], [0, 2]]],
    ['slow(2) crosses the bar line',   Kick().hits(0, 1, 2).slow(2),    [[0, 0.5, 1], [], [0, 0.5, 1]]],
    ['slow(3) takes three bars',       Kick().hits(0, 8).slow(3),       [[0], [2], [], [0], [2], []]],
    ['halfTime()',                     Kick(4).halfTime(),              [[0, 2], [0, 2]]],
    ['augment()',                      Kick(4).augment(),               [[0, 2], [0, 2]]],
    ['fast(2)',                        Kick(4).fast(2),                 [EIGHT, EIGHT]],
    ['fast(2) keeps every hit',        Kick().hits(0, 1).fast(2),       [[0, 0.125, 2, 2.125]]],
    ['doubleTime()',                   Kick(4).doubleTime(),            [EIGHT]],
    ['diminish()',                     Kick(4).diminish(),              [EIGHT]],
    ['tripletTime() is 3 in 2',        Kick(4).tripletTime(),           [[0, 0.667, 1.333, 2, 2.667, 3.333], [0, 0.667, 1.333, 2, 2.667, 3.333]]],
    ['fast(1.5) is the same',          Kick(4).fast(1.5),               [[0, 0.667, 1.333, 2, 2.667, 3.333]]],
    ['repeat(2) plays it twice a bar', Kick().hits(0, 4).repeat(2),     [[0, 0.5, 2, 2.5]]],
    ['speed(0.5)',                     Kick(4).speed(0.5),              [[0, 2]]],
    ['speed(-1) goes backwards',       Kick().hits(0, 1).speed(-1),     [[3.5, 3.75]]],
    ['speed(1) changes nothing',       Kick(4).speed(1),                [FOUR]],
  ])('%s', (_name, part, expected) => { expect(beats(part, expected.length)).toEqual(expected) })

  it('multiplies, in any order', () => {
    expect(beats(Kick(4).fast(2).fast(2))[0]).toHaveLength(16)
    expect(beats(Kick(4).slow(3).fast(3), 6)).toEqual(beats(Kick(4), 6))
    expect(beats(Kick().fast(2).euclidean(2))).toEqual(beats(Kick().euclidean(2).fast(2)))
  })

  it('works on the pattern an instrument has by itself', () => {
    expect(beats(Snare().fast(2))).toEqual([[0.5, 1.5, 2.5, 3.5]])
  })

  it('speeds a melody up without losing its rhythm or notes', () => {
    const part = SubSynth().notes(['C3', 'E3', 'G3', 'B3'])
    expect(melody(part.fast(2), 5)).toEqual(['C3', 'E3', 'G3', 'B3', 'C3'].map(hz))
    expect(beats(part.slow(2))).toEqual([EIGHT])
  })

  it('neither drops nor doubles a hit over 300 bars', () => {
    const total = (speed: number) => beats(Kick().hits(0).fast(speed), 300).flat().length
    expect([1 / 3, 0.7, 1.5, 7].map(total)).toEqual([100, 210, 450, 2100])
  })

  it('gives a function the bar of the pattern it is in', () => {
    const part = Kick().pattern((step, bar) => step === 0 && bar % 2 === 1 ? 1 : 0)
    expect(beats(part.fast(2), 2)).toEqual([[2], [2]])
    expect(beats(part.slow(2), 4)).toEqual([[], [], [0], []])
  })
})

describe('limits', () => {
  it.each<[string, () => unknown]>([
    ['fast', () => Kick().fast(100_000)], ['fast', () => Kick().fast(0)], ['slow', () => Kick().slow(Infinity)],
    ['speed', () => Kick().speed(0)], ['repeat', () => Kick().repeat(1.5)], ['stretch', () => Kick().stretch(0)],
  ])('%s refuses a speed nobody can play', (name, build) => { expect(build).toThrow(new RegExp(`^${name}`)) })
})

describe('stretch', () => {
  it('fits a pattern of any length into a number of bars', () => {
    expect(beats(Kick('x-x').stretch(1))).toEqual([[0, 2.667]])
    expect(beats(Kick(4).stretch(2), 2)).toEqual([[0, 2], [0, 2]])
    expect(beats(Kick('x---').stretch(0.5))).toEqual([[0, 2]])
  })
})

describe('direction', () => {
  it('reverses the pattern the instrument really has', () => {
    expect(beats(Snare().rev())).toEqual([[0.75, 2.75]])
  })

  it('reverses and shifts a melody', () => {
    const part = SubSynth().notes(['C3', 'E3', 'G3', 'B3'])
    expect(melody(part.rev(), 4)).toEqual(['B3', 'G3', 'E3', 'C3'].map(hz))
    expect(melody(part.shift(1), 4)).toEqual(['B3', 'C3', 'E3', 'G3'].map(hz))
    expect(melody(part.palindrome(), 8)).toEqual(['C3', 'E3', 'G3', 'B3', 'B3', 'G3', 'E3', 'C3'].map(hz))
  })

  it('reverses the notes together with their rhythm', () => {
    const part = Bass303('a2 - d3 e3').rev()
    expect(melody(part, 3)).toEqual(['E3', 'D3', 'A2'].map(hz))
    expect(beats(part)).toEqual([[0, 1, 3]])
  })

  it('plays forwards, then backwards, and stays on the bar', () => {
    expect(beats(Kick().hits(0, 4).palindrome(), 4)).toEqual([[0, 1], [2.75, 3.75], [0, 1], [2.75, 3.75]])
  })
})

describe('every', () => {
  const plain = [0, 1]
  const turned = [2.75, 3.75]
  const part = Kick().hits(0, 4)

  it.each<[string, Built]>([
    ['a pattern function', part.every(4, rev)],
    ['an array function',  part.every(4, steps => [...steps].reverse())],
    ['a chain command',    part.every(4, p => p.rev())],
  ])('changes one bar in four with %s', (_name, built) => {
    expect(beats(built, 9)).toEqual([turned, plain, plain, plain, turned, plain, plain, plain, turned])
  })

  it('takes commands that change speed', () => {
    expect(beats(Kick(4).every(2, p => p.fast(2)), 4)).toEqual([EIGHT, FOUR, EIGHT, FOUR])
    expect(beats(Kick(4).every(2, p => fast(2, p)), 4)).toEqual([EIGHT, FOUR, EIGHT, FOUR])
  })

  it('takes any other command, and those of the instrument', () => {
    const levels = [0, 1, 2].map(bar => trackIn(Kick(4).volume(1).every(2, p => p.volume(0.5)), bar).gain)
    expect(levels).toEqual([0.5, 1, 0.5])
    const cutoffs = [0, 1].map(bar => trackIn(Bass303('a2').cutoff(400).every(2, p => p.cutoff(900)), bar).params['cutoff'])
    expect(cutoffs).toEqual([900, 400])
    const filters = [0, 1].map(bar => trackIn(Synth('sine', 'a2').every(2, p => p.filter(900)), bar).params['filter'])
    expect(filters).toEqual([{ frequency: 900 }, undefined])
  })

  it('stacks, and does not mind what comes after it', () => {
    const both = part.every(2, p => p.rev()).every(3, p => p.fast(2)).volume(0.5)
    expect(beats(both, 4)).toEqual([[1.375, 1.875, 3.375, 3.875], plain, turned, [0, 0.5, 2, 2.5]])
    expect(trackIn(both, 0).gain).toBe(0.5)
  })

  it('changes melodies', () => {
    const line = SubSynth().notes(['C3', 'E3']).every(2, rev)
    expect([0, 1].map(bar => pitches(line, bar).slice(0, 2))).toEqual([['E3', 'C3'].map(hz), ['C3', 'E3'].map(hz)])
  })

  it('works on patterns that are functions', () => {
    const written = Kick().pattern((step, bar) => step === bar ? 1 : 0)
    expect(beats(written.every(2, rev), 3)).toEqual([[3.75], [0.25], [3.25]])
  })

  it('explains a mistake while the song is read, not bars later', () => {
    expect(() => Kick(4).every(4, p => (p as unknown as { fsat: (n: number) => typeof p }).fsat(2))).toThrow(/every\(\).*fsat/s)
    expect(() => Kick(4).every(4, (() => 3) as never)).toThrow(/every\(\)/)
    expect(() => Kick(4).every(4, 'rev' as never)).toThrow(/every\(\)/)
  })

  it('names what does nothing when only some bars use it', () => {
    expect(unheard(songOf(Kick909(4).every(4, p => p.send('verb'))))).toEqual(["kick909-1: there is no bus called 'verb'"])
  })

  it('keeps an arpeggio counting', () => {
    const arp = Arp(['C4', 'E4', 'G4']).hits(0, 8).every(2, p => p.hits(0))
    expect([0, 1, 2].map(bar => pitches(arp, bar))).toEqual([['C4'], ['E4', 'G4'], ['C4']].map(bar => bar.map(hz)))
  })
})

describe('patterns written as text', () => {
  it.each<[string, Built, ReadonlyArray<number>]>([
    ['x and -',          Kick().pattern('x--- x--- x--- x-x-'), [0, 1, 2, 3, 3.5]],
    ['as an argument',   Kick909('x--- --x-'),                  [0, 3]],
    ['dots and tildes',  HiHat('..x. | ~~x~'),                  [1, 3]],
    ['a mask',           Kick(16).mask('x---'),                 [0, 0.25, 0.5, 0.75]],
  ])('%s', (_name, part, expected) => { expect(beats(part)).toEqual([expected]) })

  it('holds notes and rests', () => {
    const part = Bass303('a2 - - d3 | f#2 --- ---')
    expect(melody(part, 3)).toEqual(['A2', 'D3', 'F#2'].map(hz))
    expect(melody(Bass303().pattern('a2 - bb2 -'), 2)).toEqual(['A2', 'Bb2'].map(hz))
  })

  it('takes r for a rest, in text and in lists', () => {
    expect(beats(Bass303('a2 r r c3'))).toEqual([[0, 3]])
    expect(beats(Synth().notes(['a2', 'r', '-', 'c3']))[0]?.slice(0, 2)).toEqual([0, 0.75])
  })

  it('gives an arpeggio its chord', () => { expect(melody(Arp('c4 e4 g4'), 4)).toEqual(['C4', 'E4', 'G4', 'C4'].map(hz)) })

  it('leaves the pitch alone when it only has hits', () => {
    expect(melody(SubSynth('c3').pattern('x-x-'), 2)).toEqual(['C3', 'C3'].map(hz))
  })

  it.each(['', '   ', 'x--q', 'a2 h3'])('refuses %j and says how to write it', text => {
    expect(() => Kick().pattern(text)).toThrow(/pattern/)
  })
})

describe('chance and masks', () => {
  it('count along the bar, however short or fast the pattern', () => {
    const kept = beats(Kick().pattern([1, 0, 0, 0]).degrade(0.5), 40).map(bar => bar.length)
    expect(new Set(kept).size).toBeGreaterThan(2)
    expect(beats(Kick('x---').mask('x--- ---- ---- ----'))).toEqual([[0]])
    expect(beats(HiHat(16).fast(2).mask('[x-]*8'))[0]).toHaveLength(16)
  })

  it('swings the off-beat sixteenths, whatever the length of the pattern', () => {
    expect(beats(Kick().pattern([1, 0, 1]).swing(0.5))).toEqual([[0, 0.5, 0.813, 1.313, 1.5, 2, 2.313, 2.813, 3, 3.5, 3.813]])
  })
})

describe('text that fills the bar', () => {
  it('keeps its timing whatever is done to it', () => {
    expect(beats(Kick('x*3'))).toEqual([[0, 1.333, 2.667]])
    expect(beats(Kick('<x x*2>'), 3)).toEqual([[0], [0, 2], [0]])
    expect(beats(Kick('x*2').fast(2))).toEqual([FOUR])
    expect(beats(Kick('x*2').slow(2), 4)).toEqual([[0], [0], [0], [0]])
    expect(beats(Kick('x*4').rev())).toEqual([FOUR])
    expect(beats(Kick('x ~').shift(4))).toEqual([[1]])
    expect(beats(Kick('x ~').phase(0.25))).toEqual([[3]])
    expect(beats(Kick('x ~').palindrome(), 3)).toEqual([[0], [2], [0]])
    expect(beats(Kick('x*4').invert())[0]).toHaveLength(12)
    expect(beats(Kick('x ~').stretch(2), 3)).toEqual([[0], [], [0]])
    expect(beats(Kick('x ~').stutter(2))).toEqual([[0, 1]])
    expect(beats(Kick('x x').stepProb([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toEqual([[0]])
  })

  it('neither drops nor doubles a hit over 300 bars', () => {
    const total = (speed: number) => beats(Kick('x*3').fast(speed), 300).flat().length
    expect([1 / 3, 0.7, 1.5, 7].map(total)).toEqual([300, 630, 1350, 6300])
  })

  it('gives functions its steps, and fills the bar with what they return', () => {
    expect(beats(Kick('x ~ ~ ~').apply(steps => [...steps].reverse()))).toEqual([[3]])
    expect(beats(Kick('x ~ ~ ~').every(2, rev), 2)).toEqual([[3], [0]])
    expect(melody(Bass303('a2 c3').mapNotes(notes => [...notes].reverse()), 2)).toEqual(['C3', 'A2'].map(hz))
  })

  it('drops a step with ? about as often as it says, the same way every time', () => {
    const count = (text: string) => beats(HiHat(text), 200).flat().length / 3200
    expect(count('x?*16')).toBeCloseTo(0.5, 1)
    expect(count('x?0.2*16')).toBeCloseTo(0.8, 1)
    expect(beats(HiHat('x?*16'), 4)).toEqual(beats(HiHat('x?*16'), 4))
  })

  it('holds notes as long as they are written', () => {
    const seconds = (part: Built) => trackIn(part, 0).notes.map(note => note.seconds)
    expect(seconds(Synth('a2 ~ c3 [a2 e3]'))).toEqual([0.5, 0.5, 0.25, 0.25])
    expect(seconds(Synth('a2 _ _ c3'))).toEqual([1.5, 0.5])
    expect(seconds(Synth('a2 c3').fast(2))).toEqual([0.5, 0.5, 0.5, 0.5])
    expect(seconds(Synth('a2 c3').dur(0.1))).toEqual([0.1, 0.1])
    expect(seconds(Synth('a2 ~').stutter(2))).toEqual([0.5, 0.5])
  })

  it('plays the notes of a chord together', () => {
    expect(beats(Synth('[a2,c3,e3] ~'))).toEqual([[0, 0, 0]])
    expect(pitches(Synth('[a2,c3,e3] ~'))).toEqual(['A2', 'C3', 'E3'].map(hz))
  })

  it('keeps its rhythm when it gets other notes', () => {
    const part = Synth('a2 ~ c3 ~').notes(['e3', 'g3'])
    expect(beats(part)).toEqual([[0, 2]])
    expect(pitches(part)).toEqual(['E3', 'G3'].map(hz))
  })

  it('glides a theremin from note to note', () => {
    const { notes } = trackIn(Theremin('a4 _ c5 e5'), 0)
    expect(notes.map(({ beat, slide }) => [beat, slide])).toEqual([[0, true], [2, true], [3, true]])
  })

  it('lets a theremin be short, and late', () => {
    const seconds = (part: Built) => trackIn(part, 0).notes.map(note => note.seconds)
    expect(seconds(Theremin('a4 c5').dur(0.25))).toEqual([0.25, 0.25])
    expect(beats(Theremin().push(50))).toEqual([[0]])
    expect(beats(Theremin().lay(50))).toEqual([[0.1]])
  })
})

describe('feel', () => {
  it('swings 8ths when nothing is faster, and 16ths otherwise', () => {
    expect(beats(HiHat('x*8').swing(0.5))).toEqual([[0, 0.625, 1, 1.625, 2, 2.625, 3, 3.625]])
    expect(beats(HiHat('x*16').swing(0.5))[0]?.slice(0, 4)).toEqual([0, 0.313, 0.5, 0.813])
  })

  it('plays late, or lets everyone else wait for what is early', () => {
    const song = Song({ bpm: 120, seed: 1, tracks: [Kick('x'), HiHat('x').push(50), Snare('x').lay(25)] as unknown as SongProps['tracks'] })
    expect(resolveBar(song, 3).tracks.map(({ notes }) => notes[0]?.beat)).toEqual([0.1, 0, 0.15])
  })

  it('sets cutoff and resonance apart from each other', () => {
    const filter = (part: Built) => trackIn(part, 0).params['filter']
    expect(filter(Synth('a2').res(5).cut(500))).toEqual({ frequency: 500, Q: 5 })
    expect(filter(Synth('a2').cut(500).res(5))).toEqual({ frequency: 500, Q: 5 })
    expect(trackIn(Bass303('a2').cut(500).res(5), 0).params).toMatchObject({ cutoff: 500, resonance: 5 })
  })

  it('takes text for a setting, with a value for every note', () => {
    const notes = (part: Built, bar = 0) => trackIn(part, bar).notes
    expect(notes(HiHat('x*4').vol('1 .5')).map(({ level = 1 }) => level)).toEqual([1, 1, 0.5, 0.5])
    // The track has the loudest value, and the notes count from there.
    const turns = [0, 1].map(bar => trackIn(HiHat('x*2').vol('<.2 .4>'), bar))
    expect(turns.map(({ gain, notes }) => [gain, ...notes.map(({ level = 1 }) => level)])).toEqual([[0.4, 0.5, 0.5], [0.4, 1, 1]])
    expect(notes(HiHat('x*4').vol('1 .5').vel('[1 .5]*2')).map(({ level = 1 }) => level)).toEqual([1, 0.5, 0.5, 0.25])
    expect(notes(HiHat('x*2').pan('-1 1')).map(({ pan }) => pan)).toEqual([-1, 1])
    expect(notes(Synth('a4*2').pitch('0 12')).map(({ frequency }) => frequency)).toEqual([440, 880])
    expect(notes(Synth('a4*2').vol(0.3).vol('~ 1')).map(({ level = 1 }) => level)).toEqual([0.3, 1])
    expect(trackIn(Synth('a4*2').vol(0.3).vol('~ 1'), 0).gain).toBe(1)
  })

  it('plays the same whether one value is a number or text', () => {
    const plan = (part: Built) => trackIn(part, 0)
    expect(plan(Guitar('~ e3').vol('.1 .1'))).toEqual(plan(Guitar('~ e3').vol(0.1)))
    expect(plan(Guitar('~ e3').vol('.1'))).toEqual(plan(Guitar('~ e3').vol(0.1)))
    expect(plan(Guitar('~ e3').pan('-1 -1'))).toEqual(plan(Guitar('~ e3').pan(-1)))
    expect(plan(Guitar('~ e3').vol('0 0'))).toEqual(plan(Guitar('~ e3').vol(0)))
  })

  it('leaves what still rings alone when text takes the place of a number', () => {
    const bars = (part: Built) => [0, 1, 2].map(bar => trackIn(part, bar)).map(({ gain, pan }) => [gain, pan])
    expect(bars(Guitar('~ ~ ~ e3').vol(0.1).pan(-1).every(2, part => part.vol('.1 .1').pan('-1 -1')))).toEqual([[0.1, -1], [0.1, -1], [0.1, -1]])
  })

  it('has the filter at the first value, and moves it from there in octaves', () => {
    const bass = trackIn(Bass303('a2*4').cut('400 800 200 ~').res(8), 0)
    expect(bass.params).toMatchObject({ cutoff: 400, resonance: 8 })
    expect(bass.notes.map(({ filter = 0 }) => filter)).toEqual([0, 1, -1, 0])
    const guitar = trackIn(Guitar('a3*2').cut('500 1000'), 0)
    expect(guitar.effects).toEqual([{ effect: 'filter', params: { frequency: 500, moves: true } }])
    expect(guitar.notes.map(({ filter = 0 }) => filter)).toEqual([0, 1])
  })

  it('goes back to one value, or adds a movement', () => {
    const plain = trackIn(Bass303('a2*4').cut('400 800').cut(500).vol('1 .5').vol(0.7), 0)
    expect(plain.params).toMatchObject({ cutoff: 500 })
    expect(plain.gain).toBe(0.7)
    expect(plain.notes.every(({ level, filter }) => level === undefined && filter === undefined)).toBe(true)
    const moving = trackIn(Bass303('a2*4').cut(500).cut(lfo(1)).pan(lfo(2)), 0)
    expect(moving.movement?.map(({ setting }) => setting)).toEqual(['filter', 'pan'])
  })

  it('explains values that cannot be', () => {
    expect(() => HiHat('x').vol('loud')).toThrow(/"loud" is not a number/)
    expect(() => HiHat('x').vol('1 7')).toThrow(/0–2/)
    expect(() => HiHat('x*4').vol('[.5,.8]')).toThrow(/one value at a time/)
    expect(() => HiHat('x*4').vol('.5 , .2')).toThrow(/one value at a time/)
    expect(() => HiHat('x').vel(lfo(1) as unknown as number)).toThrow(/vel.*0–2/s)
    expect(() => HiHat('x').vel(undefined as unknown as number)).toThrow(/vel.*0–2/s)
    expect(() => Bass303('a2').cut('5')).toThrow(/20 to 20000/)
    expect(unheard(Song(120, [Bus('kick').vol('1 .5'), Kick('x')])).join()).toContain('text for a setting of a bus')
  })

  it('leaves a filter where the instrument has it when only the resonance is set', () => {
    const filter = (part: Built) => trackIn(part, 0).params['filter']
    expect(filter(SuperSaw('a2').res(5))).toEqual({ Q: 5 })
    expect(trackIn(Bass303('a2').res(5), 0).params).toMatchObject({ resonance: 5 })
    expect(trackIn(Bass303('a2').res(5), 0).params).not.toHaveProperty('cutoff')
    // These have none of their own, so it needs a place.
    expect(filter(Synth('a2').res(5))).toEqual({ frequency: 1000, Q: 5 })
    expect(trackIn(Pluck('a2').res(5), 0).effects).toEqual([{ effect: 'filter', params: { frequency: 1000, Q: 5, moves: true } }])
  })

  it('lets a plucked string ring, unless the song says when or how it stops', () => {
    const seconds = (part: Built) => trackIn(part, 0).notes[0]?.seconds
    expect(seconds(Guitar('a3 c4'))).toBeUndefined()
    expect(seconds(Guitar('a3 c4').dur(0.1))).toBe(0.1)
    expect(seconds(Guitar('a3 c4').release(0.05))).toBe(1)
    expect(seconds(Guitar().notes(['a3']).release(0.02))).toBeCloseTo(0.44)
  })
})

describe('scale', () => {
  const snapped = (name: string, root: string, note: string) => pitches(Synth('sine', note).hits(0).scale(name, root))

  it('knows the scale it is given', () => {
    expect(snapped('dorian', 'D', 'Bb3')).toEqual([hz('A3')])
    expect(snapped('minor', 'd', 'Bb3')).toEqual([hz('Bb3')])
    expect(snapped('minor pentatonic', 'A', 'B3')).toEqual([hz('C4')])
  })

  it('leaves high and low notes in their octave', () => {
    expect(snapped('major', 'C', 'E7')).toEqual([hz('E7')])
    expect(snapped('major', 'C', 'C0')).toEqual([hz('C0')])
  })

  it.each([['nonsense', 'C'], ['C', 'minor'], ['minor', 'H']])('refuses %s, %s', (name, root) => {
    expect(() => Synth().scale(name, root)).toThrow(/scale\(\)/)
  })

  it('says so when the two are the wrong way round', () => {
    expect(() => Synth().scale('C', 'minor')).toThrow(/\.scale\("minor", "C"\)/)
  })
})

describe('settings that reach the engine', () => {
  const effect = (part: Built, bpm = 120) => trackIn(part, 0, bpm).effects[0]?.params

  it('turns note lengths into seconds at the tempo of the song', () => {
    expect(['4n', '8n', '8.', '8t', '16'].map(time => effect(Kick(4).delay(time))?.['time']))
      .toEqual([0.5, 0.25, 0.375, 0.5 / 3, 0.125])
    expect(effect(Kick(4).delay('8n'), 150)?.['time']).toBe(0.2)
  })

  it('leaves seconds alone', () => { expect(effect(Kick(4).delay(0.3, 0.4))).toEqual({ time: 0.3, feedback: 0.4 }) })

  it('refuses a length nobody writes', () => { expect(() => Kick(4).delay('7n')).toThrow("delay time cannot be '7n'") })

  it('does not guess one that comes from an effect object', () => {
    expect(effect(Kick({ effects: [Delay({ time: '7n' } as never), Delay({ time: '8n' } as never)] }))?.['time']).toBe('7n')
  })

  it('names distortion the way the engine does', () => { expect(effect(Kick(4).distortion(0.3))).toEqual({ amount: 0.3 }) })

  it('explains a missing part to follow', () => {
    const missing = undefined as unknown as string
    expect(() => Bass303('a2').duckWith(missing)).toThrow(/duckWith\(\)/)
    expect(() => Bass303('a2').pumpWith(missing)).toThrow(/pumpWith\(\)/)
    expect(() => Bass303('a2').swellWith(missing)).toThrow(/swellWith\(\)/)
    expect(() => Bass303('a2').sidechain(missing)).toThrow(/sidechain\(\)/)
  })
})

describe('slow() from @score/pattern', () => {
  it('spreads over bars without repeating hits', () => {
    const pattern = slow(2, [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(beats(Kick().pattern(pattern), 3)).toEqual([[0, 0.5, 1], [], [0, 0.5, 1]])
  })
})

describe('melodies written as text', () => {
  const tune = () => Bass303('a2 c3')

  it.each<[string, Built]>([
    ['euclidean', tune().euclidean(4, 16)],
    ['hits',      tune().hits(0, 4, 8, 12)],
    ['pattern',   tune().pattern('x*4')],
  ])('keep their notes in a new rhythm: %s', (_name, part) => {
    expect(pitches(part)).toEqual(['A2', 'C3', 'A2', 'C3'].map(hz))
  })

  it('keep their notes when inverted', () => {
    expect(melody(Bass303('a2 ~ c3 ~').invert(), 3)).toEqual(['A2', 'C3', 'A2'].map(hz))
  })

  it('give a plain hit the pitch of the instrument', () => {
    expect(pitches(Bass303('x a2'))).toEqual([pitches(Bass303('x'))[0], hz('A2')])
  })

  it('keep chords and holds when .apply() changes nothing', () => {
    const part = SubSynth('[a2,c3] _ e3')
    expect(trackIn(part.apply(steps => steps), 0).notes).toEqual(trackIn(part, 0).notes)
  })

  it('play or drop the notes of a chord together', () => {
    const counts = Array.from({ length: 16 }, (_, bar) => trackIn(SubSynth('[a2,c3,e3]').degrade(0.5), bar).notes.length)
    expect(new Set(counts)).toEqual(new Set([0, 3]))
  })
})

describe('masks written as text', () => {
  it('can last several bars', () => { expect(beats(Kick(4).mask('<x ~>'), 3)).toEqual([FOUR, [], FOUR]) })
  it('let hits through for as long as they last', () => { expect(beats(Kick(4).mask('x ~'))).toEqual([[0, 1]]) })
})

describe('playing early', () => {
  it('makes the others wait, also when only .every() does it', () => {
    const late = (bar: number) => resolveBar(Song({
      bpm: 120, tracks: [Kick(4), HiHat(4).every(2, part => part.push(50))] as unknown as SongProps['tracks'],
    }), bar).tracks.map(({ notes }) => Number(notes[0]?.beat.toFixed(6)))
    expect(late(0)).toEqual([0.1, 0])
    expect(late(1)).toEqual([0.1, 0.1])
  })
})

describe('chords by name', () => {
  const names = (part: Built, bar = 0) => pitches(part, bar)
  const notes = (...written: ReadonlyArray<string>) => written.map(hz)

  it('plays all notes of a chord at once, close to the chord before it', () => {
    const chords = Synth('<am f c g>')
    expect(names(chords, 0)).toEqual(notes('A3', 'C4', 'E4'))
    expect(names(chords, 1)).toEqual(notes('F3', 'A3', 'C4'))
    expect(names(chords, 2)).toEqual(notes('G3', 'C4', 'E4'))
    expect(names(chords, 3)).toEqual(notes('G3', 'B3', 'D4'))
    expect(new Set(trackIn(chords, 0).notes.map(({ beat }) => beat)).size).toBe(1)
  })
  it('keeps a ninth on top', () => {
    expect(names(Synth('cm9'))).toEqual(notes('G3', 'A#3', 'C4', 'D#4', 'D5'))
  })
  it.each([
    ['a bass', Bass303('<am f>'), 'A2'],
    ['a theremin', Theremin('<am f>'), 'A3'],
  ])('%s plays the root', (_name, part, root) => {
    expect(names(part)).toEqual(notes(root))
  })
  it('moves with .oct() and .pitch()', () => {
    expect(names(Synth('am').octave(1))).toEqual(notes('A4', 'C5', 'E5'))
    expect(names(Synth('am').pitch(2))).toEqual(notes('B3', 'D4', 'F#4'))
  })
  it('is played note by note by an arpeggio', () => {
    expect(names(Arp('am').play('x*4'))).toEqual(notes('A3', 'C4', 'E4', 'A3'))
  })
  it('keeps the chords when the part gets another rhythm', () => {
    expect(names(Synth('am f').play('x x'))).toEqual(notes('A3', 'C4', 'E4', 'F3', 'A3', 'C4'))
  })
})

describe('steps of a scale', () => {
  const inKey = (part: Built, key?: string) =>
    resolveBar(Song({ bpm: 120, seed: 7, ...(key === undefined ? {} : { key }), tracks: [part] as unknown as SongProps['tracks'] }), 0)
      .tracks[0]?.notes.map(({ frequency }) => frequency)
  const notes = (...written: ReadonlyArray<string>) => written.map(hz)

  it('counts from 0, up and down, in the key of the song', () => {
    expect(inKey(Synth('0 2 4 7 -1'), 'a minor')).toEqual(notes('A3', 'C4', 'E4', 'A4', 'G3'))
    expect(inKey(Synth('0 2 4 7 -1'), 'Am')).toEqual(notes('A3', 'C4', 'E4', 'A4', 'G3'))
  })
  it('is C major without a key', () => {
    expect(inKey(Synth('0 1 2'))).toEqual(notes('C3', 'D3', 'E3'))
  })
  it('follows the scale of the track before that of the song', () => {
    expect(inKey(Synth('0 1 2').scale('phrygian', 'e'), 'a minor')).toEqual(notes('E3', 'F3', 'G3'))
  })
  it('counts through scales of any length', () => {
    expect(inKey(Synth('0 5 -5'), 'a minor pentatonic')).toEqual(notes('A3', 'A4', 'A2'))
  })
  it('starts an octave lower on a bass', () => {
    expect(inKey(Bass303('0 4'), 'a minor')).toEqual(notes('A2', 'E3'))
  })
  it('leaves note names alone', () => {
    expect(inKey(Synth('c#4 2'), 'a minor')).toEqual(notes('C#4', 'C4'))
  })
  it('is rests and hits with only 0 and 1', () => {
    expect(inKey(Synth('0 1 0 1'), 'a minor')).toHaveLength(2)
  })
})

describe('changes in some bars', () => {
  const twice = (part: ChainablePart) => part.fast(2)
  const bars = Array.from({ length: 400 }, (_, bar) => bar)
  const changed = (part: Built): ReadonlyArray<number> => bars.filter(bar => trackIn(part, bar).notes.length === 8)

  it('fill() is for the last bar of every n', () => {
    expect(changed(Kick(4).fill(4, twice)).slice(0, 3)).toEqual([3, 7, 11])
  })
  it.each([
    ['often', Kick(4).often(twice), 0.75],
    ['sometimes', Kick(4).sometimes(twice), 0.5],
    ['rarely', Kick(4).rarely(twice), 0.25],
  ])('%s() is for its share of the bars, the same ones every time', (_name, part, share) => {
    const found = changed(part)
    expect(Math.abs(found.length / bars.length - share)).toBeLessThan(0.08)
    expect(changed(part)).toEqual(found)
  })
  it('gives two changes of one part their own chances', () => {
    const both = Kick(4).sometimes(twice).sometimes(part => part.volume(0.5))
    const quiet = bars.filter(bar => trackIn(both, bar).gain === 0.5)
    expect(quiet).not.toEqual(changed(both))
  })
  it.each([
    ['a rhythm', SubSynth().notes(['a3']).hits(0, 4)],
    ['notes alone', SubSynth().notes(['a3'])],
    ['text', SubSynth('a3 c4')],
    ['an arpeggio', Arp(['a3']).hits(0, 4)],
    ['a drone', Theremin('a4').notes(['a3'])],
  ])('mapNotes() that gives no notes is a rest: %s', (_name, part) => {
    const silent = part.mapNotes((notes, { bar }) => bar === 0 ? [] : notes)
    expect(trackIn(silent, 0).notes).toEqual([])
    expect(trackIn(silent, 1).notes.length).toBeGreaterThan(0)
  })
  it.each([
    ['.apply()', Kick(4).apply(() => undefined as never)],
    ['.apply()', Kick('x . x .').apply(() => undefined as never)],
    ['.mapNotes()', SubSynth('a3').mapNotes(() => undefined as never)],
  ])('%s says so when its function gives no list', (word, part) => {
    expect(() => trackIn(part, 0)).toThrow(`${word} has to give back a list, and gave undefined`)
  })
  it('names the command when its function is wrong', () => {
    expect(() => Kick(4).often(3 as never)).toThrow(/^often\(\) — that is not a function/)
  })
})
