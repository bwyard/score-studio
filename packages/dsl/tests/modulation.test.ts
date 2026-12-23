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
    ['a broken logistic',  () => logistic(4.1),                       /0 to 4/],
    ['a bend of 25',       () => Bass303('a2').vibrato(5, 25),        /semitones/],
    ['an unknown setting', () => Bass303('a2').modulate('frequency' as 'pan', lfo()), /volume, pan, pitch or filter/],
  ])('refuse %s', (_name, make, message) => { expect(make).toThrow(message) })
})
