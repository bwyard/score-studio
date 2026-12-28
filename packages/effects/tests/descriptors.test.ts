import { expect, it } from 'vitest'
import * as effects from '../src/index.js'

const names = {
  Delay: 'delay', Reverb: 'reverb', Filter: 'filter', Compressor: 'compressor', EQ: 'eq',
  Distortion: 'distortion', Limiter: 'limiter', BitCrusher: 'bitcrusher', Chorus: 'chorus', Phaser: 'phaser',
  Flanger: 'flanger', Rotary: 'rotary', StereoWidener: 'stereo-widener', Gate: 'gate', Saturation: 'saturation', AutoPan: 'autopan',
} as const

it('covers every effect', () => {
  expect(Object.keys(effects).sort()).toEqual(Object.keys(names).sort())
})

it.each(Object.entries(names))('%s describes itself as data', (factory, effectType) => {
  const create = effects[factory as keyof typeof names] as (props?: object) => unknown
  expect(create({ mix: 0.3 })).toEqual({ _type: 'EffectDescriptor', effectType, props: { mix: 0.3 } })
  expect(create()).toEqual({ _type: 'EffectDescriptor', effectType, props: {} })
})
