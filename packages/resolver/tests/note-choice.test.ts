import { Arp, Bass303, Kick, Pluck, Sample, Song, SubSynth, Synth, Theremin } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const notesOf = (part: ChainablePart, bar = 0, { id, seed = 7 }: { readonly id?: string; readonly seed?: number } = {}) => {
  const { tracks } = resolveBar(Song({ bpm: 120, seed, tracks: [part] as unknown as SongProps['tracks'] }), bar)
  const track = id === undefined ? tracks[0] : tracks.find(one => one.id === id)
  if (track === undefined) throw new Error(`no track ${String(id)}`)
  return track.notes
}
const pitches = (...args: Parameters<typeof notesOf>) => notesOf(...args).map(({ frequency = 0 }) => Math.round(frequency))
const beats = (...args: Parameters<typeof notesOf>) => notesOf(...args).map(({ beat }) => beat)
const bars = Array.from({ length: 16 }, (_, bar) => bar)

const [C2, E2, A2, E3] = [65, 82, 110, 165]
const [A3, C4, E4, G4] = [220, 262, 330, 392]
const CHORD = ['A3', 'C4', 'E4', 'G4']

describe('.mapNotes()', () => {
  it('leaves a part without notes as it is', () => {
    expect(beats(Bass303().pattern([1, 0, 1, 0]).mapNotes(() => []))).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])
    expect(beats(Kick(4).mapNotes(() => []))).toEqual([0, 1, 2, 3])
    expect(pitches(Bass303().mapNotes(() => ['c5']))).toEqual(pitches(Bass303()))
    expect(notesOf(Theremin().mapNotes(() => []))).toHaveLength(1)
  })

  it('can take a chance, which is another one in each bar and the same one each time', () => {
    const part = () => Pluck().notes(['a2', 'e3']).mapNotes(([low = 'a2', high = 'e3']) => [Math.random() < 0.5 ? low : high])
    const heard = bars.map(bar => pitches(part(), bar)[0])
    expect(new Set(heard)).toEqual(new Set([A2, E3]))
    expect(bars.map(bar => pitches(part(), bar)[0])).toEqual(heard)
  })
})

describe('notes with rests between them', () => {
  const MELODIES: ReadonlyArray<ReadonlyArray<string | number>> = [
    ['a3', '-', 'e4', 'g4'], ['a3', 0, 'e4', 'g4'], ['~', 'a3', '-', '-', 'e4'], [220, 0, 330, 392], [220, '-', 'e4'], ['-', 1, 'a3'], ['am', '-', 'c4'],
  ]
  const timed = (part: ChainablePart) => notesOf(part).map(({ beat, frequency }) => [beat, frequency])

  it('plays each note at its own place', () => {
    expect(pitches(Synth().notes(['a3', '-', 'e4', 'g4'])).slice(0, 3)).toEqual([A3, E4, G4])
    expect(pitches(Synth().notes([220, 0, 330, 392])).slice(0, 3)).toEqual([A3, E4, G4])
    expect(beats(Synth().notes([220, 0, 330, 392])).slice(0, 3)).toEqual([0, 0.5, 0.75])
  })

  it.each(MELODIES)('stays the same melody when .mapNotes() gives back what it got: %s %s %s', (...melody) => {
    const notes = melody.filter(note => note !== undefined)
    for (const part of [Synth().notes(notes), Synth().notes(notes).rev(), Synth().notes(notes).pattern([1, 1, 0, 1])]) {
      expect(timed(part.mapNotes(same => same))).toEqual(timed(part))
    }
  })

  it('goes where .mapNotes() puts it, rests too', () => {
    const part = Synth().notes(['a3', '-', 'e4', 'g4']).mapNotes(notes => [...notes].reverse())
    expect(pitches(part).slice(0, 3)).toEqual([G4, E4, A3])
    expect(beats(part).slice(0, 3)).toEqual([0, 0.25, 0.75])
  })

  it('still takes notes in turn for the hits that .apply() makes', () => {
    expect(pitches(Synth().notes(['a3', 'c4', 'e4', 'g4']).apply(steps => steps.map(() => 1))).slice(0, 4)).toEqual([A3, C4, E4, G4])
  })
})

describe('a drum with notes', () => {
  it('is tuned to the notes in its text', () => {
    expect(pitches(Kick('c2 e2'))).toEqual([C2, E2])
  })

  it('is tuned to what .mapNotes() makes of them', () => {
    expect(pitches(Kick('c2 e2').mapNotes(notes => [...notes].reverse()))).toEqual([E2, C2])
  })

  it('takes notes in turn, and keeps its own pitch for a plain hit', () => {
    expect(pitches(Kick(4).notes(['c2', 'e2']))).toEqual([C2, E2, C2, E2])
    expect(notesOf(Kick(4).notes(['c2', 1])).map(note => 'frequency' in note)).toEqual([true, false, true, false])
  })

  it('goes up from its own pitch by semitones and octaves', () => {
    expect(notesOf(Kick(1).pitch(2))).toMatchObject([{ pitch: 2 }])
    expect(notesOf(Kick(1).octave(1))).toMatchObject([{ pitch: 12 }])
    expect(notesOf(Kick(1).octave(1).pitch(2))).toMatchObject([{ pitch: 14 }])
    expect(notesOf(Kick(1))[0]).not.toHaveProperty('pitch')
  })
})

describe('how long a sound file plays', () => {
  it('is up to .dur(), and to the file without it', () => {
    const clap = Sample({ path: 'clap.wav' }).pattern('x*2')
    expect(notesOf(clap.dur(0.5)).map(({ seconds }) => seconds)).toEqual([0.5, 0.5])
    expect(notesOf(clap).some(note => 'seconds' in note)).toBe(false)
    expect(notesOf(Kick(1).dur(0.5))[0]).not.toHaveProperty('seconds')
  })
})

describe('an arpeggio', () => {
  it('goes there and back again and again', () => {
    expect(pitches(Arp({ notes: CHORD, mode: 'pingpong' }).pattern('x*14'))).toEqual([A3, C4, E4, G4, E4, C4, A3, C4, E4, G4, E4, C4, A3, C4])
  })

  it('goes on in each layer from what that layer has played', () => {
    const part = () => Arp(CHORD).pattern('x*3').layer(Pluck().every(2, p => p.fast(2)), SubSynth().every(3, p => p.fast(2)))
    const ids = ['arp-1/pluck-1', 'arp-1/subsynth-1']
    ids.forEach(id => {
      const played = bars.flatMap(bar => pitches(part(), bar, { id }))
      expect(played).toEqual(played.map((_, i) => [A3, C4, E4, G4][i % 4]))
    })
    const shared = part()
    bars.forEach(bar => { ids.forEach(id => { expect(pitches(shared, bar, { id })).toEqual(pitches(part(), bar, { id })) }) })
  })

  it('counts anew when the same part is in a song with another seed', () => {
    const part = () => Arp(CHORD).pattern('x*8').degrade(0.5)
    const shared = part()
    const heard = [1, 2, 3, 4, 5, 6].map(seed => [seed, pitches(shared, 9, { seed })] as const)
    heard.forEach(([seed, notes]) => { expect(notes).toEqual(pitches(part(), 9, { seed })) })
  })

  it('leaves a gap for a rest among its notes', () => {
    expect(beats(Arp(['A3', 0, 'E4']).pattern('x*4'))).toEqual([0, 2, 3])
  })

  it('glides in a layer that holds its notes, and in no other', () => {
    const part = Arp(CHORD).pattern('x*4').layer(Theremin(), Pluck())
    expect(notesOf(part, 0, { id: 'arp-1/theremin-1' }).map(({ slide }) => slide)).toEqual([true, true, true, true])
    expect(notesOf(part, 0, { id: 'arp-1/pluck-1' }).some(note => 'slide' in note)).toBe(false)
  })
})
