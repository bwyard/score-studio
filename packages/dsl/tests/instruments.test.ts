import { describe, it, expect } from 'vitest'
import { Kick, Snare, HiHat } from '../src/percussion.js'
import { euclidean } from '@score/pattern'
import { fromProps } from '../src/fromProps.js'
import { Synth, SubSynth, FMSynth, Bass303, Arp, Sample, Theremin, Sax } from '../src/melodic.js'

describe('Arp', () => {
  it('returns a ChainablePart with instrumentType arp', () => {
    const arp = Arp(['C4', 'E4', 'G4'])
    expect(arp._type).toBe('ChainablePart')
    expect(arp.instrumentType).toBe('arp')
  })

  it('stores notes in _notes and props', () => {
    const arp = Arp(['A3', 'C4', 'E4'])
    expect(arp._notes).toEqual(['A3', 'C4', 'E4'])
    const props = arp.props as { notes: string[] }
    expect(props.notes).toEqual(['A3', 'C4', 'E4'])
  })

  it('has a unique id per instance', () => {
    const a = Arp(['C4'])
    const b = Arp(['C4'])
    expect(a.id).not.toBe(b.id)
  })

  it('has no-op connect/disconnect/dispose', () => {
    const arp = Arp(['C4'])
    expect(() => { arp.connect({} as never) }).not.toThrow()
    expect(() => { arp.disconnect() }).not.toThrow()
    expect(() => { arp.dispose() }).not.toThrow()
  })

  it('chain methods work — notes via .notes()', () => {
    const arp = Arp(['C4']).notes(['C4', 'E4', 'G4']).volume(0.5)
    expect(arp._notes).toEqual(['C4', 'E4', 'G4'])
    expect(arp._volume).toBe(0.5)
  })
})

describe('rests in the text of an arp', () => {
  it.each<[string, string, ReadonlyArray<string>]>([
    ['~',                    'a3 ~ e4',         ['A3', '-', 'E4']],
    ['-',                    'a3 - e4',         ['A3', '-', 'E4']],
    ['. and r',              'a3 . r e4',       ['A3', '-', '-', 'E4']],
    ['0 without steps',      'a3 0 e4',         ['A3', '-', 'E4']],
    ['several together',     'a3 -- e4',        ['A3', '-', '-', 'E4']],
    ['first and last',       '~ a3 e4 ~',       ['-', 'A3', 'E4', '-']],
    ['chords',               'am ~ f',          ['Am', '-', 'F']],
    ['steps of a scale',     '0 ~ 2',           ['0', '-', '2']],
    ['inside brackets',      '[a3 ~] e4',       ['A3', '-', 'E4']],
    ['repeated',             'a3 ~*2 e4 ~!2',   ['A3', '-', '-', 'E4', '-', '-']],
    ['with what they are in', '[a3 ~]*2',       ['A3', '-', 'A3', '-']],
    ['long ones, as one',    'a3 ~@3 e4 ~ _',   ['A3', '-', 'E4', '-']],
    ['in turns of the bar',  '<a3 ~> c4',       ['A3', 'C4', '-', 'C4']],
    ['next to another note', '[a3 ~, c4]',      ['A3', 'C4']],
    ['at once, as one',      '[~, ~] a3',       ['-', 'A3']],
    ['none for a rhythm',    'a3(3,8) e4*2',    ['A3', 'A3', 'A3', 'E4', 'E4']],
  ])('are rests in its notes: %s', (_name, text, notes) => { expect(Arp(text)._notes).toEqual(notes) })
})

describe('an arp without notes', () => {
  it.each<[string, () => unknown]>([
    ['an empty list',         () => Arp([])],
    ['no options',            () => Arp({} as never)],
    ['an empty list in them', () => Arp({ notes: [] })],
    ['nothing',               () => Arp(undefined as never)],
    ['text in the options',   () => Arp({ notes: 'c4 e4' as never })],
    ['only rests',            () => Arp(['-', '~', 0])],
    ['only rests in text',    () => Arp('~ ~')],
    ['only hits in text',     () => Arp('x x')],
  ])('is explained with an example: %s', (_name, make) => { expect(make).toThrow(/^arp — .*no notes.*arp\('c4 e4 g4'\)/) })
})

describe('melodic factories return ChainablePart', () => {
  it('Synth returns synth descriptor', () => {
    const s = Synth()
    expect(s._type).toBe('ChainablePart')
    expect(s.instrumentType).toBe('synth')
  })

  it('Synth accepts wave and pitch', () => {
    const s = Synth('square', 'C3')
    expect(s.props).toMatchObject({ wave: 'square' })
    expect(s._notes).toEqual(['C3'])
  })

  it('SubSynth returns subsynth descriptor with unison/detune extras', () => {
    const s = SubSynth('C2')
    expect(s.instrumentType).toBe('subsynth')
    expect(s._notes).toEqual(['C2'])
    expect(typeof s.unison).toBe('function')
    expect(typeof s.detune).toBe('function')
  })

  it('SubSynth.unison() and .detune() store in props', () => {
    const s = SubSynth().unison(2).detune(12)
    expect((s.props).unison).toBe(2)
    expect((s.props).detune).toBe(12)
  })

  it('FMSynth returns fmsynth descriptor with ratio/modIndex/feedback extras', () => {
    const s = FMSynth('A3')
    expect(s.instrumentType).toBe('fmsynth')
    expect(typeof s.ratio).toBe('function')
    expect(typeof s.modIndex).toBe('function')
    expect(typeof s.feedback).toBe('function')
  })

  it('FMSynth.ratio().modIndex() chain stores in props', () => {
    const s = FMSynth().ratio(1.273).modIndex(3).feedback(0.2)
    expect((s.props).modRatio).toBe(1.273)
    expect((s.props).modIndex).toBe(3)
    expect((s.props).feedback).toBe(0.2)
  })

  it('Bass303 returns bass-303 descriptor with cutoff/resonance/accent/slide extras', () => {
    const b = Bass303('C2')
    expect(b.instrumentType).toBe('bass-303')
    expect(typeof b.cutoff).toBe('function')
    expect(typeof b.resonance).toBe('function')
    expect(typeof b.accent).toBe('function')
    expect(typeof b.slide).toBe('function')
  })

  it('Bass303 chain stores in props', () => {
    const b = Bass303().cutoff(600).resonance(2.0).accent([0, 4]).slide([1])
    const p = b.props
    expect(b._filter).toEqual({ frequency: 600, Q: 2 })
    expect(p.accentSteps).toEqual([0, 4])
    expect(p.slideSteps).toEqual([1])
  })

  it('Sample returns sample descriptor', () => {
    const s = Sample('./kick.wav')
    expect(s._type).toBe('ChainablePart')
    expect(s.instrumentType).toBe('sample')
    expect((s.props).path).toBe('./kick.wav')
  })

  it('Theremin returns theremin descriptor', () => {
    expect(Theremin().instrumentType).toBe('theremin')
    expect(Theremin('A4')._notes).toEqual(['A4'])
  })

  it('Sax returns sax descriptor', () => {
    expect(Sax().instrumentType).toBe('sax')
    expect(Sax('A4')._notes).toEqual(['A4'])
  })
})

// ── Sub-type chain preservation ────────────────────────────
// These tests guard against the wrap-threading regression where calling any
// base ChainablePart method (volume, reverb, pattern) dropped sub-type extras.

describe('Bass303 — sub-type methods survive base chain calls', () => {
  it('cutoff() survives after volume()', () => {
    const b = Bass303('C2').volume(0.8)
    expect(typeof b.cutoff).toBe('function')
  })

  it('resonance() survives after volume()', () => {
    const b = Bass303().volume(0.5)
    expect(typeof b.resonance).toBe('function')
  })

  it('resonance() survives after cutoff()', () => {
    expect(typeof Bass303().cutoff(600).resonance).toBe('function')
  })

  it('accent() survives after cutoff().resonance()', () => {
    expect(typeof Bass303().cutoff(600).resonance(2.0).accent).toBe('function')
  })

  it('slide() survives after full chain', () => {
    const b = Bass303('C2').cutoff(600).resonance(2.0).volume(0.8)
    expect(typeof b.slide).toBe('function')
  })

  it('pattern() survives after cutoff()', () => {
    expect(typeof Bass303().cutoff(600).pattern).toBe('function')
  })

  it('props accumulate correctly through chain', () => {
    const b = Bass303('C2').cutoff(700).resonance(1.5).volume(0.6)
    expect(b._filter).toEqual({ frequency: 700, Q: 1.5 })
    expect(b._volume).toBe(0.6)
    expect(b._notes).toEqual(['C2'])
  })
})

describe('FMSynth — sub-type methods survive base chain calls', () => {
  it('ratio() survives after volume()', () => {
    const s = FMSynth('A3').volume(0.7)
    expect(typeof s.ratio).toBe('function')
  })

  it('modIndex() survives after ratio()', () => {
    expect(typeof FMSynth().ratio(2).modIndex).toBe('function')
  })

  it('feedback() survives after modIndex()', () => {
    expect(typeof FMSynth().ratio(1.5).modIndex(3).feedback).toBe('function')
  })

  it('props accumulate correctly through full chain', () => {
    const s = FMSynth().ratio(1.273).modIndex(3).feedback(0.2).volume(0.7)
    expect((s.props).modRatio).toBe(1.273)
    expect((s.props).modIndex).toBe(3)
    expect((s.props).feedback).toBe(0.2)
    expect(s._volume).toBe(0.7)
  })
})

describe('SubSynth — sub-type methods survive base chain calls', () => {
  it('unison() survives after volume()', () => {
    const s = SubSynth('C2').volume(0.8)
    expect(typeof s.unison).toBe('function')
  })

  it('detune() survives after unison()', () => {
    expect(typeof SubSynth().unison(2).detune).toBe('function')
  })

  it('props accumulate through chain', () => {
    const s = SubSynth().unison(2).detune(15).volume(0.5)
    expect((s.props).unison).toBe(2)
    expect((s.props).detune).toBe(15)
    expect(s._volume).toBe(0.5)
  })
})

// ── ChainablePart.pattern() — pitch+rhythm combined ───────────────────

describe('ChainablePart.pattern() — combined pitch+rhythm', () => {
  it('extracts binary pattern from mixed array', () => {
    const b = Bass303().pattern([0, 'C2', 0, 'E2'])
    expect(b._pattern).toEqual([0, 1, 0, 1])
  })

  it('extracts note sequence from mixed array', () => {
    const b = Bass303().pattern([0, 'C2', 'E2', 0])
    expect(b._notes).toEqual(['C2', 'E2'])
  })

  it('handles all-rest pattern', () => {
    const b = Bass303().pattern([0, 0, 0, 0])
    expect(b._pattern).toEqual([0, 0, 0, 0])
    expect(b._notes).toEqual([])
  })

  it('handles numeric note values', () => {
    const b = Bass303().pattern([0, 440, 0, 550])
    expect(b._pattern).toEqual([0, 1, 0, 1])
    expect(b._notes).toEqual([440, 550])
  })
})

describe('props objects', () => {
  const props = { pattern: euclidean(3, 16), volume: 0.7 }

  it.each([['Kick', Kick], ['Snare', Snare], ['HiHat', HiHat]])('%s keeps its pattern and volume', (_name, factory) => {
    const part = factory(props)
    expect(part._pattern).toEqual(props.pattern)
    expect(part._volume).toBe(0.7)
  })

  it('keeps instrument settings in props', () => {
    expect(Kick({ synth: { frequency: 65 } }).props).toEqual({ synth: { frequency: 65 } })
  })

  it.each([
    ['Synth',    Synth({ gain: 0.2 })],
    ['SubSynth', SubSynth({ volume: 0.2 })],
    ['FMSynth',  FMSynth({ volume: 0.2 })],
    ['Sax',      Sax({ gain: 0.2 })],
    ['Theremin', Theremin({ gain: 0.2 })],
    ['Arp',      Arp({ notes: ['C4'], gain: 0.2 })],
    ['Sample',   Sample({ path: 'clap.wav', volume: 0.2 })],
  ])('%s takes props and still chains', (_name, part) => {
    expect(part._volume).toBe(0.2)
    expect(part.volume(0.5).swing(0.1)._volume).toBe(0.5)
  })

  it.each([
    ['Theremin', Theremin({ gain: 0.4, volume: 0.5 })],
    ['Theremin the other way round', Theremin({ volume: 0.5, gain: 0.4 })],
  ])('%s uses both gain and volume', (_name, part) => {
    expect(part._volume).toBeCloseTo(0.2)
    expect(part.props).toEqual({})
  })

  it('reads a volume next to a gain that is not a number', () => {
    expect(fromProps({ gain: 'loud', volume: 0.5 })._volume).toBe(0.5)
    expect(fromProps({ volume: 0.5, gain: 'loud' })._volume).toBe('loud')
  })
})
