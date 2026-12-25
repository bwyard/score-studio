import { describe, it, expect } from 'vitest'
import { Bass303, lfo, sine, ramp, lorenz, ou, logistic } from '../src/index.js'

describe('sources of movement', () => {
  it.each([
    [lfo(2, 0.5),               'lfo',      { rate: 2, depth: 0.5, shape: 'sine' }],
    [sine(4, 0.8),              'sine',     { rate: 4, depth: 0.8, phaseOffset: 0 }],
    [ramp(8),                   'ramp',     { bars: 8, loop: false }],
    [lorenz({ axis: 'y' }),     'lorenz',   { r: 28, sigma: 10, b: 2.667, speed: 0.01, axis: 'y' }],
    [ou(0.3, 0.5),              'ou',       { theta: 0.3, sigma: 0.5 }],
    [logistic(3.9),             'logistic', { r: 3.9, seed: 0.5 }],
  ])('are plain data', (made, source, params) => {
    expect(made).toEqual({ _type: 'ModulationDescriptor', source, params })
  })

  it.each([
    ['a rate of 0',        () => lfo(0),                              /lfo\(\).*0\.01 to 50/],
    ['no such shape',      () => lfo(1, 1, 'saw' as 'sine'),          /'sawtooth'/],
    ['a loop of 0 bars',   () => ramp(0, true),                       /ramp\(\)/],
    ['no such axis',       () => lorenz({ axis: 'w' as 'x' }),        /'x', 'y' or 'z'/],
    ['a broken logistic',  () => logistic(4.1),                       /0 to 3.99/],
    ['a bend of 25',       () => Bass303('a2').vibrato(5, 25),        /semitones/],
    ['a wander of -1',     () => Bass303('a2').drift(-1),             /\.drift\(0\.3\)/],
    ['an endless swell',   () => Bass303('a2').swell(1e5),            /swell\(\)/],
    ['too deep a filter',  () => Bass303('a2').modulate('cut', lfo(1, 2)), /2 is too much.*filter use 0–1/],
    ['too deep a wander',  () => Bass303('a2').modulate('pan', ou(0.3, 2)), /too much/],
    ['a setting without a source', () => Bass303('a2').modulate('cut', undefined as never), /needs a source of movement/],
    ['a source without brackets',  () => Bass303('a2').modulate('cut', lfo as never), /lfo needs brackets/],
    ['a number as a source', () => Bass303('a2').modulate('cut', 4 as never), /needs a source of movement/],
    ['a part as a source', () => Bass303('a2').modulate('cut', Bass303('a2') as never), /Use lfo, ramp/],
    ['a bad source in every()', () => Bass303('a2').every(4, p => p.modulate('cut', 4 as never)), /source of movement/],
    ['an unknown setting', () => Bass303('a2').modulate('frequency' as 'pan', lfo()), /volume, pan, pitch, cut, res, modIndex, detune or drive/],
  ])('refuse %s', (_name, make, message) => { expect(make).toThrow(message) })
})

it('lets pitch go further than 1', () => {
  expect(Bass303('a2').modulate('pitch', lfo(1, 12))._modulations).toHaveLength(1)
})
