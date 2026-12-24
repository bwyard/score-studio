import { describe, expect, it } from 'vitest'
import * as dsl from '../src/index.js'
import type { ChainablePart } from '../src/index.js'

const { Bass303, Kick, lfo } = dsl
const part = Kick(4)
const effect = (built: ChainablePart) => built._effects?.map(({ effectType, props }) => [effectType, props])
const modulated = (built: ChainablePart) => built._modulations?.map(({ param }) => param)

describe('settings', () => {
  it.each<[string, ChainablePart, object]>([
    ['speed',      part.fast(4).slow(2),       { _speed: 2 }],
    ['repeat',     part.repeat(2),             { _speed: 2 }],
    ['phase',      part.phase(0.25),           { _phase: 0.25 }],
    ['stretch',    part.stretch(2),            { _stretch: 2 }],
    ['stepProb',   part.stepProb([1, 0.5]),    { _stepProb: [1, 0.5] }],
    ['stutter 0',  part.stutter(0),            { _pattern: part._pattern }],
    ['bar range',  part.fromBar(4).untilBar(8), { _fromBar: 4, _untilBar: 8 }],
    ['fades',      part.fadeIn(2).fadeOut(1),  { _fadeInBars: 2, _fadeOutBars: 1 }],
    ['note',       part.note('C3'),            { _notes: ['C3'] }],
    ['scale',      part.scale('minor', 'A'),   { _scale: { name: 'minor', root: 'A' } }],
    ['pitch',      part.pitch(-2).octave(1),   { _pitchOffset: -2, _octave: 1 }],
    ['glide, dur', part.glide(0.1).dur(0.4),   { _glide: 0.1, _dur: 0.4 }],
    ['tone',       part.tone(4000),            { _tone: 4000 }],
    ['envelope',   part.attack(0.1).sustain(0.5), { _adsr: { attack: 0.1, sustain: 0.5 } }],
    ['send',       part.send('verb'),          { _sends: [{ bus: 'verb', amount: 1 }] }],
    ['choke',      part.chokeGroup('hats'),    { _chokeGroup: 'hats' }],
    ['layer',      part.layer(part),           { _layers: [part] }],
    ['visuals',    part.color('#ff0000').label('boom'), { _visual: { color: '#ff0000', label: 'boom' } }],
    ['name, seed', part.name('low').seed(3),   { _name: 'low', _seed: 3 }],
  ])('%s', (_name, built, fields) => { expect(built).toMatchObject(fields) })

  it.each<[string, ChainablePart, string]>([
    ['duckWith',  part.duckWith(part),           'duck'],
    ['pumpWith',  part.pumpWith(part),           'duck'],
    ['swellWith', part.swellWith(part),          'reverse'],
    ['sidechain', part.sidechain(part, { mode: 'reverse' }), 'reverse'],
  ])('%s listens to another part', (_name, built, mode) => {
    expect(built._sidechain).toMatchObject({ source: part, mode })
  })
})

describe('patterns', () => {
  const shape = (built: ChainablePart) => built._pattern
  it('inverts and mirrors', () => {
    expect(shape(part.hits(0, { of: 3 }).invert())).toEqual([0, 1, 1])
    expect(shape(part.hits(0, 1, { of: 3 }).palindrome())).toEqual([1, 1, 0, 0, 1, 1])
  })

  it.each(['rev', 'retrograde'] as const)('%s turns the pattern round', method => {
    expect(shape(part.hits(0, { of: 3 })[method]())).toEqual([0, 0, 1])
  })

  it.each([['halfTime', 0.5], ['doubleTime', 2], ['tripletTime', 1.5], ['augment', 0.5], ['diminish', 2]] as const)(
    '%s keeps the pattern and plays it at another speed', (method, speed) => {
      expect(part[method]()).toMatchObject({ _pattern: part._pattern, _speed: speed })
    })
})

describe('effects', () => {
  it('stack in the order they are written', () => {
    const built = part.bit(8).widen(0.5).delay(0.25, 0.4).chorus().flange().distortion().phaser().compressor().limiter().gate()
    expect(effect(built)?.map(([type]) => type)).toEqual([
      'bitcrusher', 'stereo-widener', 'delay', 'chorus', 'flanger', 'distortion', 'phaser', 'compressor', 'limiter', 'gate',
    ])
  })
})

describe('modulation', () => {
  it('takes the short names of settings', () => {
    expect(modulated(part.modulate('vol', lfo()).modulate('cut', lfo()))).toEqual(['volume', 'filter'])
  })

  it('records which setting moves', () => {
    const built = part.tremolo(4).vibrato(5).wobble(0.5).autopan(1).flutter().breathe().drift().swell(4)
    expect(modulated(built)).toEqual(['volume', 'pitch', 'filter', 'pan', 'volume', 'volume', 'pitch', 'volume'])
  })
})

describe('movement', () => {
  const paces = (built: ChainablePart) => built._modulations?.map(({ source }) => source.params)
  it('counts per bar, and in Hz where the tempo does not matter', () => {
    expect(paces(part.wobble(4).tremolo(8, 0.5).autopan(0.5).breathe())).toMatchObject([
      { rate: 4, depth: 1, per: 'bar' }, { rate: 8, depth: 0.5, per: 'bar' }, { rate: 0.5, per: 'bar' }, { rate: 0.5, per: 'bar' },
    ])
    expect(paces(part.vibrato(5).flutter())?.map(params => 'per' in params)).toEqual([false, false])
    expect(() => part.wobble(0)).toThrow(/in one bar/)
  })
})

describe('303', () => {
  it('keeps its own methods through the chain', () => {
    const bass = Bass303('A2').filter(500, 3).volume(0.5).accent([0]).slide([2])
    expect(bass.props).toEqual({ accentSteps: [0], slideSteps: [2] })
    expect(bass._filter).toEqual({ frequency: 500, Q: 3 })
  })
})

describe('every instrument', () => {
  const pitched = [
    'Pad', 'Pluck', 'Stab', 'Rhodes', 'Wurlitzer', 'Hammond', 'Clavinet', 'DX7Lead', 'WavetableSynth', 'SuperSaw',
    'WobbleBass', 'KarplusSynth', 'Guitar', 'AcousticGuitar', 'BassGuitar', 'Trumpet', 'Trombone', 'FrenchHorn', 'Flugelhorn',
  ] as const
  it.each(pitched)('%s takes a pitch', name => {
    expect(dsl[name]('C3')._notes).toEqual(['C3'])
    expect(dsl[name]()._notes).toBeUndefined()
  })

  const drums = ['Clap909', 'Cowbell808', 'KickHardstyle', 'KickHardcore', 'HihatOpen808'] as const
  it.each(drums)('%s takes a hit count', name => {
    expect((dsl[name](4)._pattern as number[]).filter(Boolean)).toHaveLength(4)
  })
})
