import { Arp, Bass303, Clap909, createPart, FMSynth, Kick909, lfo, Pluck, Sample, Song, SubSynth, SuperSaw, Synth } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar } from '../src/index.js'

const planOf = (part: ChainablePart, bar = 0) =>
  resolveBar(Song({ bpm: 120, seed: 7, tracks: [part] as unknown as SongProps['tracks'] }), bar).tracks

/** The track of a layer, by what comes after the id of its part. */
const layerIn = (part: ChainablePart, name: string, bar = 0) => {
  const tracks = planOf(part, bar)
  const track = tracks.find(({ id }) => id.endsWith(`-1/${name}`))
  if (track === undefined) throw new Error(`no ${name} in ${tracks.map(({ id }) => id).join(', ')}`)
  return track
}
const notesIn = (part: ChainablePart, name: string, bar = 0) => layerIn(part, name, bar).notes
const beats = (notes: ReadonlyArray<{ readonly beat: number }>) => notes.map(({ beat }) => beat)
const moving = (part: ChainablePart, name: string) => layerIn(part, name).movement?.map(({ setting }) => setting) ?? []
const lead = (text = 'a3*2') => SuperSaw(text)

describe('the rhythm of a layer', () => {
  it.each<[string, ChainablePart]>([
    ['a synth',      SuperSaw()],
    ['a drum',       Kick909()],
    ['an arpeggio',  Arp(['A3', 'C4', 'E4'])],
    ['steps',        SuperSaw('A3').pattern([1, 0, 0, 1, 0])],
  ])('is that of the part, for %s', (_name, part) => {
    const own = beats(planOf(part)[0]?.notes ?? [])
    expect(own.length).toBeGreaterThan(1)
    const notesOf = (name: string) => beats(notesIn(part.layer(Clap909(), SubSynth()), name))
    expect(notesOf('clap909-1')).toEqual(own)
    expect(notesOf('subsynth-1')).toEqual(own)
  })

  it('has no pitch when the part has none', () => {
    expect(notesIn(SuperSaw().layer(SubSynth()), 'subsynth-1').every(({ frequency }) => frequency === undefined)).toBe(true)
  })

  it('has no pitch from .mapNotes() either when the part has no notes to change', () => {
    const part = SuperSaw().mapNotes(() => ['a3']).layer(SubSynth())
    expect(planOf(part)[0]?.notes[0]).not.toHaveProperty('frequency')
    expect(notesIn(part, 'subsynth-1')[0]).not.toHaveProperty('frequency')
  })

  it('has one hit on a drum for notes that sound together', () => {
    expect(beats(notesIn(lead('[a3,c4,e4] g3').layer(Clap909()), 'clap909-1'))).toEqual([0, 2])
  })

  it('comes as rarely as a sample that fits several bars', () => {
    const part = Sample({ path: 'a.wav', fit: 2 }).layer(SubSynth(), Clap909())
    expect(['subsynth-1', 'clap909-1'].map(name => [0, 1, 2].map(bar => beats(notesIn(part, name, bar))))).toEqual([[[0], [], [0]], [[0], [], [0]]])
  })

  it('is its own for a sample that fits', () => {
    expect(beats(notesIn(lead('a3*4').layer(Sample({ path: 'a.wav', fit: 1 })), 'sample-1'))).toEqual([0])
  })

  it('keeps the accents and slides of the part', () => {
    const part = Bass303().notes(['a2', 'c2', 'e2', 'g2']).accent([2]).slide([1]).layer(Bass303())
    expect(notesIn(part, 'bass-303-2').slice(0, 4).map(({ accent = false, slide = false }) => [accent, slide]))
      .toEqual([[false, false], [false, true], [true, false], [false, false]])
  })
})

describe('text for the notes of a part', () => {
  it('gives a layer the lengths, unless it has its own or plays other notes', () => {
    const part = lead().dur('.1 .5').layer(SubSynth(), Synth().dur(0.3), Pluck().note('a1'))
    const seconds = (name: string) => notesIn(part, name).map(note => note.seconds)
    expect(['subsynth-1', 'synth-1'].map(seconds)).toEqual([[0.1, 0.5], [0.3, 0.3]])
    expect(seconds('pluck-1')).toEqual(notesIn(lead().layer(Pluck().note('a1')), 'pluck-1').map(note => note.seconds))
  })

  it('gives a layer the glide, unless it has its own or plays other notes', () => {
    const part = Bass303('a2*2').glide('.1 .5').layer(Bass303(), Bass303().glide(0.3), Bass303().note('a1'))
    const glides = (name: string) => {
      const { params, notes } = layerIn(part, name)
      return notes.map(note => note.params?.['glide'] ?? params['glide'])
    }
    expect(['bass-303-2', 'bass-303-3', 'bass-303-4'].map(glides)).toEqual([[0.1, 0.5], [0.3, 0.3], [undefined, undefined]])
  })

  it('gives a layer the resonance, unless it has its own', () => {
    const part = lead().cut(700).res('2 9').layer(SubSynth(), Synth().res(4))
    const filters = (name: string) => {
      const { params, notes } = layerIn(part, name)
      return notes.map(note => note.params?.['filter'] ?? params['filter'])
    }
    const at = (Q: number) => ({ frequency: 700, Q })
    expect(['subsynth-1', 'synth-1'].map(filters)).toEqual([[at(2), at(9)], [at(4), at(4)]])
  })

  it('leaves a layer its own text, and its own envelope', () => {
    const part = lead().dur('.1 .5').attack('.3 .4').layer(SubSynth().attack('.01 .02'), Synth())
    const attacks = (name: string) => {
      const { params, notes } = layerIn(part, name)
      return notes.map(note => note.params?.['envelope'] ?? params['envelope'])
    }
    expect(attacks('subsynth-1')).toEqual([{ attack: 0.01 }, { attack: 0.02 }])
    expect(notesIn(part, 'subsynth-1').map(({ seconds }) => seconds)).toEqual([0.1, 0.5])
    expect(attacks('synth-1')).toEqual([undefined, undefined])
  })
})

describe('the sound of a layer', () => {
  it('has none of the settings that only the instrument of the part has', () => {
    expect(layerIn(SuperSaw({ detune: 30 }).pattern('a3').layer(SubSynth()), 'subsynth-1').params).toEqual({})
  })

  it('has no filter when nobody asked for one', () => {
    expect(layerIn(lead().layer(Synth()), 'synth-1').params['filter']).toBeUndefined()
  })

  it('has its filter in every bar when only some bars move it', () => {
    const part = lead().layer(Synth().every(2, layer => layer.modulate('cut', lfo(1))))
    expect([0, 1].map(bar => layerIn(part, 'synth-1', bar).params['filter'])).toEqual([{ frequency: 1000 }, { frequency: 1000 }])
  })

  it('has the place of the part on the bus when text gives only one', () => {
    expect(layerIn(lead().pan('.5 .5').layer(SubSynth()), 'all').pan).toBe(0.5)
    expect(layerIn(lead().layer(SubSynth()), 'all')).not.toHaveProperty('pan')
  })

  it('is played as hard as both of them say', () => {
    const notes = notesIn(lead().vel('1 .5').layer(FMSynth().vel('.5 .5')), 'fmsynth-1')
    expect(notes.map(({ velocity }) => velocity)).toEqual([0.5, 0.25])
  })

  it('names an instrument that does not exist', () => {
    const kazoo = createPart({ instrumentType: 'kazoo' })
    ;[lead().layer(kazoo), kazoo.layer(SubSynth())].forEach(part => { expect(() => planOf(part)).toThrow(/no 'kazoo' instrument/) })
  })
})

describe('movements that a layer takes', () => {
  const part = lead().vibrato(5).modulate('res', lfo(1)).modulate('cut', lfo(1))

  it('are those of pitch, filter and resonance', () => {
    expect(moving(part.tremolo(4).layer(SubSynth()), 'subsynth-1')).toEqual(['pitch', 'resonance', 'filter'])
  })

  it('leave out the pitch on a drum, which hands it on to its own layers', () => {
    const layered = part.layer(Kick909().layer(SubSynth()))
    expect(moving(layered, 'kick909-1')).toEqual(['resonance', 'filter'])
    expect(moving(layered, 'kick909-1/subsynth-1')).toEqual(['pitch', 'resonance', 'filter'])
  })
})

describe('a piece of a bar without sound', () => {
  it('is silent for the layers of a part, and only for a layer that asks for it', () => {
    const part = lead('a3*4').chunk(4, piece => piece.mute()).layer(SubSynth(), Synth().chunk(2, piece => piece.mute()))
    expect([0, 1].map(bar => beats(notesIn(part, 'subsynth-1', bar)))).toEqual([[1, 2, 3], [0, 2, 3]])
    expect([0, 1].map(bar => beats(notesIn(part, 'synth-1', bar)))).toEqual([[2, 3], [0]])
  })
})

describe('changes of some bars', () => {
  const pitches = (part: ChainablePart, bar: number) => notesIn(part, 'pluck-1', bar).map(({ frequency = 0 }) => Math.round(frequency))
  const arp = () => Arp(['A3', 'C4', 'E4']).pattern('x*4')

  it('keep an arpeggio going, whether the layer has them or the part', () => {
    const own = arp().layer(Pluck().every(2, layer => layer.fast(2)))
    const whole = arp().every(2, one => one.fast(2)).layer(Pluck())
    // Eight notes in the first bar, so the second goes on with the last of three.
    ;[own, whole].forEach(part => {
      expect(pitches(part, 0)).toEqual([220, 262, 330, 220, 262, 330, 220, 262])
      expect(pitches(part, 1)).toEqual([330, 220, 262, 330])
    })
  })

  it('come by chance in other bars for a layer that goes its own way', () => {
    const part = lead('a3*2').sometimes(one => one.fast(2)).layer(SubSynth('a1*2').sometimes(one => one.fast(2)))
    const isFast = (bar: number) => [planOf(part, bar).find(({ id }) => id === 'supersaw-1')?.notes ?? [], notesIn(part, 'subsynth-1', bar)].map(notes => notes.length === 4)
    const bars = Array.from({ length: 24 }, (_, bar) => isFast(bar))
    expect(bars.some(([whole, own]) => whole !== own)).toBe(true)
  })

  it('and Math.random() are its own for a layer that goes its own way', () => {
    const thinned = (part: ChainablePart) => part.apply(steps => steps.map(step => Math.random() < 0.5 ? step : 0))
    const part = thinned(lead('a3*16')).layer(thinned(SubSynth('a1*16')))
    expect(beats(notesIn(part, 'subsynth-1'))).not.toEqual(beats(planOf(part).find(({ id }) => id === 'supersaw-1')?.notes ?? []))
  })

  it('that send a layer to a ready bus keep the bus in every bar', () => {
    const part = lead().layer(SubSynth().every(2, layer => layer.send('room', 0.5)))
    expect([0, 1].map(bar => planOf(part, bar).some(({ id }) => id === 'room-1'))).toEqual([true, true])
  })
})
