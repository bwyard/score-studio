import type { NotePlan } from '@score/bar-plan'
import { resolveBar, startsAfter, unheard } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/song-file.js'

const notes = (code: string, bar = 0, track = 0): ReadonlyArray<NotePlan> => resolveBar(readLiveSong(code), bar).tracks[track]?.notes ?? []
const pitches = (code: string, bar = 0, track = 0): ReadonlyArray<number | undefined> => notes(code, bar, track).map(({ pitch }) => pitch)
const frequencies = (code: string, bar = 0, track = 0): ReadonlyArray<number | undefined> =>
  notes(code, bar, track).map(({ frequency }) => frequency === undefined ? undefined : Math.round(frequency))

describe('the pitch of a drum', () => {
  it('stays out of the plan when the song does not ask for one', () => {
    expect(notes("kick('x*4')").flatMap(note => Object.keys(note))).toEqual(['beat', 'beat', 'beat', 'beat'])
  })

  it.each([
    ["kick808('x*2').pitch(-5)", [-5, -5]],
    ["kick808('x*2').octave(1)", [12, 12]],
    ["kick808('x*2').oct(1).pitch(2)", [14, 14]],
    ["kick808('x*4').pitch('0 0 3 5')", [undefined, undefined, 3, 5]],
    ["hat('x*2').pitch(7)", [7, 7]],
    ["sample('a.wav', 'x*2').pitch(-12)", [-12, -12]],
  ])('moves by semitones: %s', (code, expected) => { expect(pitches(code)).toEqual(expected) })

  it.each([
    ["kick808('c2 - e2 -')", [65, 82]],
    ["kick808('c2 x')", [65, undefined]],
    ["kick808('x*2').note('c2')", [65, 65]],
    ["kick808('c2').octave(1).pitch(2)", [147]],
    ["snare('Cm7')", [131]],
    ["sample('a.wav', 'c4 g4')", [262, 392]],
  ])('can be a note: %s', (code, expected) => {
    expect(frequencies(code)).toEqual(expected)
    expect(pitches(code).every(pitch => pitch === undefined)).toBe(true)
  })

  it('changes from bar to bar', () => {
    expect([0, 1, 2].map(bar => pitches("kick808('x').pitch('<0 3>')", bar))).toEqual([[undefined], [3], [undefined]])
    expect([0, 1].map(bar => pitches("kick808('x').every(2, pitch(5))", bar))).toEqual([[5], [undefined]])
  })

  it('takes notes in turn, and none when they are taken away', () => {
    expect(frequencies("kick808('x*4').notes(['c2', 'e2'])")).toEqual([65, 82, 65, 82])
    expect(notes("kick808('x*4').notes(['c2']).mapNotes(() => [])")).toEqual([])
  })

  it('is not that of the melody it is a layer of', () => {
    expect(resolveBar(readLiveSong("bass('a2 c3').pitch(3).layer(kick())"), 0).tracks.find(({ instrument }) => instrument === 'kick')?.notes)
      .toEqual([{ beat: 0 }, { beat: 2 }])
  })
})

describe('a sound file', () => {
  it('stops after a length, and plays to its end without one', () => {
    expect(notes("sample('a.wav').dur(.3)")).toEqual([{ beat: 0, seconds: 0.3 }])
    expect(notes("sample('a.wav')")).toEqual([{ beat: 0 }])
    expect(notes("kick('x').dur(.3)")).toEqual([{ beat: 0 }])
  })

  it('has fades', () => {
    expect(resolveBar(readLiveSong("sample('a.wav').attack(.1).decay(.2).sustain(.5).release(.3)"), 0).tracks[0]?.params)
      .toEqual({ path: 'a.wav', attack: 0.1, decay: 0.2, sustain: 0.5, release: 0.3 })
  })
})

it('has nothing to say about pitch, slides and fades that are heard', () => {
  expect(unheard(readLiveSong("kick808('x').pitch(3).glide(.1).vibrato(5)\nsample('a.wav').pitch(3).release(.1)"))).toEqual([])
})

describe('a drum under a melody', () => {
  const movements = (code: string): ReadonlyArray<ReadonlyArray<string>> =>
    resolveBar(readLiveSong(code), 0).tracks.map(({ instrument, movement = [] }) => [instrument, ...movement.map(({ setting }) => setting)])

  it.each(['vibrato(5, 1)', 'pitch(lfo(1, 12))', 'drift(1)'])('does not move with .%s', change => {
    expect(movements(`bass('a1 a1').${change}.layer(kick808(), sample('a.wav'), sub())`)).toEqual([
      ['bass-303', 'pitch'], ['kick808'], ['sample'], ['subsynth', 'pitch'], ['bus'],
    ])
  })

  it('hands the movement on to its own layers', () => {
    expect(movements("bass('a1').vibrato(5).layer(kick808().layer(sub()))")).toEqual([
      ['bass-303', 'pitch'], ['kick808'], ['subsynth', 'pitch'], ['bus'], ['bus'],
    ])
  })

  it('still takes the filter, and has its own movement', () => {
    expect(movements("bass('a1').vibrato(5).wobble(4).layer(kick808().vibrato(3))")).toEqual([
      ['bass-303', 'pitch', 'filter'], ['kick808', 'filter', 'pitch'], ['bus'],
    ])
  })
})

it('starts the ramp of a drum when it is added, and not when that of the melody was', () => {
  const song = (layer: string) => readLiveSong(`bass('a1').modulate('pitch', ramp(8)).layer(${layer})`)
  const starts = startsAfter({ song: song('kick808()'), starts: {} }, song("kick808().modulate('pitch', ramp(8))"), 4)
  expect(Object.values(starts)).toEqual([4])
})

it('plays the root of a chord in the octave of the drum', () => {
  expect(frequencies("kick808('Cm7')")).toEqual([33])
  expect(frequencies("snare('Cm7')")).toEqual([131])
})

describe('a sound file that fits some bars', () => {
  const bars = (code: string): ReadonlyArray<ReadonlyArray<number>> => [0, 1, 2, 3].map(bar => notes(code, bar).map(({ beat }) => beat))

  it.each([
    ["sample('a.wav').fit(1)", [[0], [0], [0], [0]]],
    ["sample('a.wav').fit(2)", [[0], [], [0], []]],
    ["sample('a.wav').fit(4)", [[0], [], [], []]],
    ["sample('a.wav').fit(1.5)", [[0], [2], [], [0]]],
    ["sample('a.wav').fit(0.5)", [[0, 2], [0, 2], [0, 2], [0, 2]]],
    ["sample('a.wav').fit(4).rate(2)", [[0], [], [0], []]],
    ["sample('a.wav').fit(2).stretch(1)", [[0], [0], [0], [0]]],
    ["sample('a.wav', 'x*2').fit(2)", [[0, 2], [0, 2], [0, 2], [0, 2]]],
  ])('starts again when it is over, unless it has a pattern: %s', (code, expected) => { expect(bars(code)).toEqual(expected) })

  it.each([
    ["sample('a.wav').layer(sample('b.wav').fit(2))", [1, 1, 1, 1], [1, 0, 1, 0]],
    ["sample('a.wav').fit(2).layer(kick())", [1, 0, 1, 0], [1, 0, 1, 0]],
    ["kick('x*4').layer(sample('b.wav').fit(2))", [4, 4, 4, 4], [1, 0, 1, 0]],
    ["sample('a.wav').fit(2).layer(sample('b.wav').fit(1))", [1, 0, 1, 0], [1, 1, 1, 1]],
  ])('does that in layers too: %s', (code, ...expected) => {
    const song = readLiveSong(code)
    const hits = [0, 1, 2, 3].map(bar => resolveBar(song, bar).tracks.filter(({ instrument }) => instrument !== 'bus').map(({ notes: played }) => played.length))
    expect([0, 1].map(track => hits.map(bar => bar[track]))).toEqual(expected)
  })

  it('says so to the engine, with its key lock', () => {
    expect(resolveBar(readLiveSong("sample('a.wav').fit(2).keyLock(false)"), 0).tracks[0]?.params).toEqual({ path: 'a.wav', fit: 2, keyLock: false })
  })

  it.each(['0', '2000', "'long'"])('explains what fits when it is given %s', bad => {
    expect(() => readLiveSong(`sample('a.wav').fit(${bad})`)).toThrow(/fit/)
  })
})
