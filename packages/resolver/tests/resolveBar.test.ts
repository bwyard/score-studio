import { Arp, Bass303, createPart, Drop, Intro, Kick, Kick909, Pluck, Reese, Sample, Song, SubSynth, Synth, Theremin, Track, noteHz } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const hz = (name: string) => Number(noteHz(name).toPrecision(14))

type Tracks = SongProps['tracks']

const song = (tracks: ReadonlyArray<unknown>, rest: Partial<SongProps> = {}) =>
  Song({ bpm: 120, seed: 7, ...rest, tracks: tracks as Tracks })

const trackAt = (part: unknown, bar = 0) => {
  const track = resolveBar(song([part]), bar).tracks[0]
  if (track === undefined) throw new Error('no track')
  return track
}

const pitches = (part: unknown, bar = 0) => trackAt(part, bar).notes.map(note => note.frequency)
const beats = (part: unknown, bar = 0) => trackAt(part, bar).notes.map(note => note.beat)

describe('pitch', () => {
  it('plays chained notes on the hits of the pattern', () => {
    expect(pitches(Bass303('A2').hits(0, 4))).toEqual([hz('A2'), hz('A2')])
  })

  it('takes the notes in turn, starting over with the pattern', () => {
    expect(pitches(SubSynth().hits(0, 2, 4, { of: 8 }).notes(['C3', 'E3'])))
      .toEqual(['C3', 'E3', 'C3', 'C3', 'E3', 'C3'].map(hz))
  })

  it('keeps the pitches of a mixed pattern', () => {
    const part = Bass303().pattern(['A2', 0, 'D3', 0])
    expect(pitches(part).slice(0, 3)).toEqual(['A2', 'D3', 'A2'].map(hz))
    expect(beats(part).slice(0, 3)).toEqual([0, 0.5, 1])
  })

  it('keeps the notes when a pattern of hits follows them', () => {
    expect(pitches(Bass303().notes(['C3', 'E3']).pattern([1, 0, 1, 0])).slice(0, 2)).toEqual(['C3', 'E3'].map(hz))
    expect(pitches(Bass303('A2').pattern([1, 0, 0, 0]))[0]).toBe(hz('A2'))
  })

  it('leaves the pitch to the instrument when the song gives none', () => {
    expect(pitches(Bass303().hits(0))).toEqual([undefined])
  })

  it('treats R as a rest', () => {
    expect(beats(SubSynth().hits(0, 4, 8).notes(['C3', 'R', 'E3']))).toEqual([0, 2])
  })

  it('transposes and snaps to a scale', () => {
    expect(pitches(Synth('sine', 'A3').hits(0).octave(1))).toEqual([hz('A4')])
    expect(pitches(Synth('sine', 'A3').hits(0).pitch(1).scale('minor', 'A'))).toEqual([hz('A3')])
  })

  it('gives mapNotes the current bar', () => {
    const part = Synth('sine').hits(0).notes(['A3', 'C4']).mapNotes((notes, { bar }) => bar === 1 ? [...notes].reverse() : notes)
    expect(pitches(part, 0)).toEqual([hz('A3')])
    expect(pitches(part, 1)).toEqual([hz('C4')])
  })
})

describe('Math.random in a song', () => {
  const chancy = () => Kick(4).apply(pattern => pattern.map(() => Math.random() < 0.5 ? 1 : 0))
  const heard = (seed: number, bar: number) => resolveBar(song([chancy()], { seed }), bar).tracks[0]?.notes

  it('follows the seed and the bar', () => {
    expect(heard(1, 0)).toEqual(heard(1, 0))
    expect(heard(1, 0)).not.toEqual(heard(2, 0))
    expect(heard(1, 0)).not.toEqual(heard(1, 1))
  })

  it('does not change when another track is added before it', () => {
    const alone = resolveBar(song([chancy()]), 2).tracks[0]?.notes
    expect(resolveBar(song([Kick909(4).apply(p => p.map(() => Math.random())), chancy()]), 2).tracks[1]?.notes).toEqual(alone)
  })

  it('is left as it was afterwards, even when the song fails', () => {
    const original = Math.random
    expect(() => resolveBar(song([Kick(4).apply(() => { throw new Error('oops') })]), 0)).toThrow('oops')
    expect(Math.random).toBe(original)
  })
})

describe('patterns', () => {
  it('inverts and mirrors patterns that are functions', () => {
    const sparse = Kick().pattern([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).slow(1).fast(1)
    const written = createPart({ instrumentType: 'kick', _pattern: (step: number) => step === 1 ? 1 : 0 })
    expect(beats(sparse.invert())).toHaveLength(15)
    expect(beats(written.invert())).toHaveLength(15)
    expect([0, 1].map(bar => beats(written.palindrome(), bar))).toEqual([[0.25], [3.5]])
  })

  it('gives apply the current bar', () => {
    const part = Kick(4).apply((pattern, { bar }) => bar % 2 === 1 ? pattern.map(() => 0) : pattern)
    expect(beats(part, 0)).toHaveLength(4)
    expect(beats(part, 1)).toHaveLength(0)
  })

  it('applies every() to function patterns too', () => {
    const part = Kick().pattern(step => step % 2).every(2, pattern => pattern.map(() => 0))
    expect(beats(part, 0)).toHaveLength(0)
    expect(beats(part, 1)).toHaveLength(8)
  })

  it('never moves a note into the bar before', () => {
    const starts = Array.from({ length: 32 }, (_, bar) => beats(Kick(4).humanize(0.02), bar)).flat()
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(0)
  })

  it('uses the seed of the part when it has one', () => {
    const at = (part: ChainablePart, seed: number) => resolveBar(song([part], { seed }), 0).tracks[0]?.notes
    const part = Kick(16).degrade(0.5)
    expect(at(part, 1)).not.toEqual(at(part, 2))
    expect(at(part.seed(9), 1)).toEqual(at(part.seed(9), 2))
  })

  it('is silent for an empty pattern', () => {
    expect(beats(Synth({ pattern: [] }))).toEqual([])
  })
})

describe('note length', () => {
  const seconds = (part: unknown) => trackAt(part).notes[0]?.seconds

  it('follows .dur(), then the envelope', () => {
    expect(seconds(SubSynth('C3').hits(0).dur(0.4))).toBe(0.4)
    expect(seconds(SubSynth('C3').hits(0).attack(0.1).decay(0.2).release(0.3))).toBeCloseTo(0.62)
  })

  it('takes a time below 0 in the options as none', () => {
    const envelope = { attack: 0.1, decay: -5, release: 0.3 }
    expect(seconds(Reese({ envelope }).hits(0))).toBeCloseTo(0.42)
  })

  it('is absent for sounds that ring out', () => {
    expect(seconds(Kick909(4))).toBeUndefined()
    expect(seconds(Pluck('C3').hits(0))).toBeUndefined()
  })
})

describe('303 steps', () => {
  it('marks accents and slides on their steps', () => {
    const notes = trackAt(Bass303('A2').hits(0, 4, 8).accent([0, 8]).slide([4])).notes
    expect(notes.map(note => note.accent ?? false)).toEqual([true, false, true])
    expect(notes.map(note => note.slide ?? false)).toEqual([false, true, false])
  })
})

describe('arpeggio', () => {
  const four = ['C4', 'E4', 'G4', 'B4']
  const first = (mode: 'up' | 'down' | 'pingpong', count: number) =>
    pitches(Arp({ notes: four, mode })).slice(0, count)

  it('walks up, down and back again', () => {
    expect(first('up', 5)).toEqual(['C4', 'E4', 'G4', 'B4', 'C4'].map(hz))
    expect(first('down', 5)).toEqual(['B4', 'G4', 'E4', 'C4', 'B4'].map(hz))
    expect(first('pingpong', 7)).toEqual(['C4', 'E4', 'G4', 'B4', 'G4', 'E4', 'C4'].map(hz))
  })

  it('carries on across bars and counts only the hits', () => {
    const part = Arp(four).hits(0, 5, 10)
    expect(pitches(part, 0)).toEqual(['C4', 'E4', 'G4'].map(hz))
    expect(pitches(part, 1)).toEqual(['B4', 'C4', 'E4'].map(hz))
  })

  it('stays on a note for rate hits', () => {
    expect(pitches(Arp({ notes: four, rate: 2 })).slice(0, 4)).toEqual(['C4', 'C4', 'E4', 'E4'].map(hz))
  })

  it('picks random notes from the chord, the same ones each time', () => {
    const part = Arp({ notes: ['C4', 'E4', 'G4'], mode: 'random' })
    const chord = ['C4', 'E4', 'G4'].map(hz)
    expect(pitches(part)).toEqual(pitches(part))
    expect(pitches(part).every(pitch => chord.includes(pitch ?? 0))).toBe(true)
    expect(new Set(pitches(part)).size).toBeGreaterThan(1)
  })
})

describe('drone', () => {
  it('holds one note across bars', () => {
    expect(trackAt(Theremin('A4')).notes).toEqual([{ beat: 0, frequency: 440, seconds: 2, slide: true }])
  })
})

describe('mix', () => {
  const muted = (tracks: ReadonlyArray<unknown>, bar = 0, rest: Partial<SongProps> = {}) =>
    resolveBar(song(tracks, rest), bar).tracks.map(track => track.muted)

  it('resolves mute and solo', () => {
    expect(muted([Kick(), Kick().mute()])).toEqual([false, true])
    expect(muted([Kick(), Kick().solo()])).toEqual([true, false])
    expect(muted([Kick().solo().mute(), Kick()])).toEqual([true, true])
  })

  it('takes volume and pan from the part or its track', () => {
    expect(trackAt(Kick().volume(0.5).pan(-0.2))).toMatchObject({ gain: 0.5, pan: -0.2 })
    const wrapped = Track(Kick().volume(0.5), { volume: 0.5, pan: 0.3, mute: true })
    expect(trackAt(wrapped)).toMatchObject({ gain: 0.25, pan: 0.3, muted: true })
  })

  it('plays only the tracks of the current section and loops the arrangement', () => {
    const kick = Kick()
    const bass = Bass303('A2')
    const arrangement = [Intro(2, [kick as never]), Drop(2, [kick as never, bass as never])]
    const bassMuted = [0, 1, 2, 3, 4, 6].map(bar => muted([kick, bass], bar, { arrangement })[1])
    expect(bassMuted).toEqual([true, true, false, false, true, false])
  })

  it('plays between fromBar and untilBar', () => {
    const part = Kick().fromBar(1).untilBar(3)
    expect([0, 1, 2, 3].map(bar => trackAt(part, bar).muted)).toEqual([true, false, false, true])
  })

  it('fades in and out in straight lines', () => {
    const part = Kick().fromBar(1).untilBar(5).fadeIn(2).fadeOut(1)
    expect([1, 2, 3, 4].map(bar => trackAt(part, bar).fade)).toEqual([
      { from: 0, to: 0.5 }, { from: 0.5, to: 1 }, undefined, { from: 1, to: 0 },
    ])
  })
})

describe('ducking', () => {
  const duckOf = (bass: ChainablePart, ...others: ReadonlyArray<unknown>) =>
    resolveBar(song([bass, ...others]), 0).tracks[0]?.duck
  const bass = Bass303('A2')

  it('names the track of the part it follows, also when that part was changed afterwards', () => {
    const kick = Kick909(4)
    expect(duckOf(bass.duckWith(kick), Kick(4), kick.volume(0.5)))
      .toEqual({ sources: ['kick909-1'], amount: 0.8, attack: 0.001, release: 0.3, rises: false })
  })

  it('finds a track by name, by instrument, or by how its instrument starts', () => {
    const tracks = [Kick909(4).name('boom'), Kick909(2), Kick909(3)]
    const sources = (name: string) => duckOf(bass.duckWith(name), ...tracks)?.sources
    expect(sources('boom')).toEqual(['boom-1'])
    expect(sources('kick909')).toEqual(['boom-1', 'kick909-1', 'kick909-2'])
    expect(sources('kick909-2')).toEqual(['kick909-2'])
    expect(sources('kick')).toEqual(['boom-1', 'kick909-1', 'kick909-2'])
  })

  it('passes on how far, how fast and which way', () => {
    const kick = Kick(4)
    expect(duckOf(bass.duckWith(kick, { amount: 0.5, attack: 0.01, release: 0.2 }), kick))
      .toMatchObject({ amount: 0.5, attack: 0.01, release: 0.2 })
    expect(duckOf(bass.pumpWith(kick, 0.4), kick)).toMatchObject({ release: 0.4, rises: false })
    expect(duckOf(bass.swellWith(kick), kick)).toMatchObject({ rises: true })
  })

  it('is left out when there is nothing to follow', () => {
    expect(duckOf(bass.duckWith('snare'), Kick(4))).toBeUndefined()
  })

  it('refuses an amount beyond 1 while the song is edited', () => {
    expect(() => duckOf(bass.duckWith('kick', { amount: 2 }), Kick(4))).toThrow(/amount/)
  })
})

describe('tracks', () => {
  it('keeps the same ids when the song is loaded again', () => {
    const ids = () => resolveBar(song([Kick909(4), Kick909(2), Bass303('A2').name('acid')]), 0).tracks.map(track => track.id)
    expect(ids()).toEqual(['kick909-1', 'kick909-2', 'acid-1'])
    expect(ids()).toEqual(ids())
  })

  it('passes settings and effects through', () => {
    const track = trackAt(Bass303('A2').cutoff(600).resonance(2).glide(0.05).decay(0.3).saturate(0.4).reverb(0.2))
    expect(track.params).toEqual({ cutoff: 600, resonance: 2, glide: 0.05, envelope: { decay: 0.3 } })
    expect(track.effects).toEqual([
      { effect: 'saturation', params: { drive: 0.4 } },
      { effect: 'reverb', params: { mix: 0.2 } },
    ])
  })

  it('puts drum envelope times next to the other drum settings', () => {
    expect(trackAt(Kick909(4).decay(0.3)).params).toMatchObject({ decay: 0.3 })
  })

  it('keeps the settings of a sample and of a filter written as props', () => {
    expect(trackAt(Sample({ path: 'clap.wav', rate: 0.5 })).params).toEqual({ path: 'clap.wav', rate: 0.5 })
    expect(trackAt(Synth({ filter: { type: 'highpass', frequency: 200 } }).filter(400)).params['filter'])
      .toEqual({ type: 'highpass', frequency: 400 })
  })

  it('starts a sample that fits no more often than the fastest rate allows', () => {
    expect(trackAt(Sample({ path: 'a.wav', fit: 1, rate: 100_000 })).notes).toHaveLength(100)
  })

  it('explains a track that is not an instrument', () => {
    expect(() => trackAt({ _type: 'Other' })).toThrow(/not an instrument/)
  })

  it('names an instrument that has no voice', () => {
    expect(() => trackAt(createPart({ instrumentType: 'kazoo' }))).toThrow(/kazoo/)
  })
})
