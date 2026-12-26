import { inspect, isDeepStrictEqual } from 'node:util'
import type { ScoreErrorInstance } from '@score/core'
import { describe, expect, it } from 'vitest'
import * as validators from '../src/validators.js'
import { lfo } from '../src/modulation.js'

type Check = (value: unknown) => unknown

const v = validators

/** Every check of a value, by the command a song uses it with. */
const CHECKS: Readonly<Record<string, readonly [keyof typeof validators, Check]>> = {
  speed: ['validateSpeed', v.validateSpeed],
  slow: ['validateSlow', value => v.validateSlow(value)],
  augment: ['validateSlow', value => v.validateSlow(value, 'augment')],
  fast: ['validateFast', value => v.validateFast(value)],
  'euclidean hits': ['validateEuclidean', value => v.validateEuclidean(value, 8).hits],
  'euclidean steps': ['validateEuclidean', value => v.validateEuclidean(3, value).steps],
  shift: ['validateShift', v.validateShift],
  stutter: ['validateStutter', v.validateStutter],
  degrade: ['validateDegrade', v.validateDegrade],
  humanize: ['validateHumanize', v.validateHumanize],
  swing: ['validateSwing', v.validateSwing],
  push: ['validateNudge', value => v.validateNudge(value, 'push')],
  every: ['validateEvery', value => v.validateEvery(value)],
  repeat: ['validateRepeat', v.validateRepeat],
  pattern: ['validatePattern', v.validatePattern],
  stepProb: ['validateStepProb', v.validateStepProb],
  stretch: ['validateStretch', v.validateStretch],
  phase: ['validatePhase', v.validatePhase],
  fromBar: ['validateBarNumber', value => v.validateBarNumber(value, 'fromBar')],
  fadeIn: ['validateFadeBars', value => v.validateFadeBars(value, 'fadeIn')],
  note: ['validateNote', v.validateNote],
  notes: ['validateNotes', v.validateNotes],
  'scale name': ['validateScale', value => v.validateScale(value, 'C').name],
  'scale root': ['validateScale', value => v.validateScale('minor', value).root],
  pitch: ['validatePitch', v.validatePitch],
  octave: ['validateOctave', v.validateOctave],
  glide: ['validateGlide', v.validateGlide],
  dur: ['validateDur', v.validateDur],
  volume: ['validateVolume', value => v.validateVolume(value)],
  tone: ['validateTone', v.validateTone],
  attack: ['validateAdsrTime', value => v.validateAdsrTime(value, 'attack')],
  sustain: ['validateSustain', v.validateSustain],
  pan: ['validatePan', v.validatePan],
  widen: ['validateWiden', v.validateWiden],
  to: ['validateBus', value => v.validateBus(value, 'to')],
  duckWith: ['validateSource', value => v.validateSource(value, 'duckWith')],
  cut: ['validateCut', value => v.validateCut(value)],
  res: ['validateRes', v.validateRes],
  'filter frequency': ['validateFilter', value => v.validateFilter(value, undefined).frequency],
  'filter Q': ['validateFilter', value => v.validateFilter(800, value).Q],
  'eq low': ['validateEq', value => v.validateEq(value, 0, 0).low],
  'eq mid': ['validateEq', value => v.validateEq(0, value, 0).mid],
  'eq high': ['validateEq', value => v.validateEq(0, 0, value).high],
  bit: ['validateBit', v.validateBit],
  warm: ['validateSoundAmount', value => v.validateSoundAmount(value, 'warm')],
  saturate: ['validateSaturate', v.validateSaturate],
  reverb: ['validateReverbWet', v.validateReverbWet],
  'delay time': ['validateDelay', value => v.validateDelay(value, undefined).time],
  'delay feedback': ['validateDelay', value => v.validateDelay('8n', value).feedback],
  chorus: ['validateModDepth', value => v.validateModDepth(value, 'chorus')],
  tremolo: ['validatePerBar', value => v.validatePerBar(value, 'tremolo')],
  vibrato: ['validateLfoRate', value => v.validateLfoRate(value, 'vibrato')],
  swell: ['validateSwell', v.validateSwell],
  send: ['validateSend', value => v.validateSend('room', value).amount],
  chokeGroup: ['validateChokeGroup', v.validateChokeGroup],
  'modulate setting': ['validateModulateParam', v.validateModulateParam],
  'modulate source': ['validateMovement', value => v.validateMovement('pan', value)],
  drift: ['validateBend', value => v.validateBend(value, 'drift', '.drift(0.1)')],
  'lfo shape': ['validateShape', v.validateShape],
  'lorenz axis': ['validateAxis', v.validateAxis],
  within: ['validateWithin', value => v.validateWithin('ou', value, [0.5, 3])],
  color: ['validateColor', v.validateColor],
  glyph: ['validateGlyph', v.validateGlyph],
  label: ['validateLabel', value => v.validateLabel(value, 'label')],
  seed: ['validateSeed', v.validateSeed],
  opacity: ['validateOpacity', v.validateOpacity],
  gain: ['validateGain', v.validateGain],
  model: ['validateModel', v.validateModel],
  bars: ['validateBarCount', v.validateBarCount],
}

const NUMBERS = [
  0, -0, 1, -1, 2, 3, 4, 5, 8, 0.5, -0.5, 1.5, 0.99, 0.995, 1.01, -1.01, 2.01, 0.1, 0.09, 0.01, 0.009, 1 / 16, 1 / 17, 1 / 64, 1 / 65, -1 / 65,
  -4, -5, 10, 10.1, 19.9, 20, 24, 24.1, 30, 30.1, 32, 33, 40, 40.1, -40, -40.1, 48, 49, -48, -49, 50, 50.1, 60, 60.1, 64, 65, -64, -65,
  100, 100.1, 128, 129, 1024, 1025, 10_000, 10_001, 20_000, 20_001, 2 ** 53, -(2 ** 53), 1e300, 1e-300, Infinity, -Infinity, NaN,
]

const TEXTS = [
  '', ' ', '1', 'a', 'c4', 'C', 'minor', 'room', '8', '8n', '8t', '8.', '3n', '8nn', '#fff', '#ff3366', '#ff', '#ff3366aa0', 'ff3366', '#ggg',
  'volume', 'vol', 'cutoff', 'Volume', 'toString', 'sine', 'saw', 'sawtooth', 'x', 'y', 'w',
]

const LISTS = [
  [], [1], [0, 0.5, 1], ['c4', 60], ['x', '-'], [''], [undefined], [null], [NaN], [Infinity], [2], [-1], [1, 2, 'a'], [1, 'a', 2], [true], [[1]], [{}], [1, undefined, 1],
  // eslint-disable-next-line no-sparse-arrays
  [1, , 1],
]

const OTHERS = [
  undefined, null, true, false, 1n, Symbol('s'), {}, { _type: 'ChainablePart' }, { length: 1 }, Object(1), Object('a'), () => 1, lfo,
  new Map(), new Set(), new Date(0), new Date(NaN), /a/, Promise.resolve(1), lfo(2), lfo(2, 0.5, 'square'),
]

const VALUES: readonly unknown[] = [...NUMBERS, ...TEXTS, ...LISTS, ...OTHERS]

const written = (value: unknown): string => inspect(value, { breakLength: Infinity })

/** Whether a value is taken, or how to write it instead. */
const told = (check: Check, value: unknown): string => {
  try {
    const result = check(value)
    return isDeepStrictEqual(result, value) ? 'good' : `good, as ${written(result)}`
  } catch (error) {
    if (error instanceof Error && error.name === 'ScoreError') return (error as ScoreErrorInstance).context.fix
    throw error
  }
}

const everythingTold = (check: Check): Readonly<Record<string, string>> => {
  const answers = VALUES.map(value => ({ text: told(check, value), value: written(value) }))
  return Object.fromEntries([...new Set(answers.map(({ text }) => text))]
    .map(text => [text, answers.filter(answer => answer.text === text).map(({ value }) => value).join('  ')]))
}

describe('what a song is told about a value', () => {
  it('is known for every check', () => {
    expect(new Set(Object.values(CHECKS).map(([name]) => name))).toEqual(new Set(Object.keys(validators)))
  })

  it('stays the same', async () => {
    const all = Object.fromEntries(Object.entries(CHECKS).map(([command, [, check]]) => [command, everythingTold(check)]))
    await expect(`${JSON.stringify(all, null, 2)}\n`).toMatchFileSnapshot('../../../fixtures/told.json')
  })

  it.each<readonly [string, () => unknown, string]>([
    ['no number', () => v.validateVolume(undefined), 'volume() cannot be undefined. Use a number 0–2 e.g. .volume(0.8). Values above 1 amplify.'],
    ['text for a number', () => v.validateVolume('1'), "volume() cannot be '1'. Use a number 0–2 e.g. .volume(0.8). Values above 1 amplify."],
    ['the first of three mistakes', () => v.validateEq(99, 'a', -99), 'eq() cannot be 99. Use dB values -40 to +40 e.g. .eq(3, 0, -2).'],
    ['a fraction', () => v.validateEvery(0.5), 'every() cannot be 0.5. Use a positive integer e.g. .every(4, p => p.fast(2)).'],
    ['the first bad step', () => v.validateStepProb([0.5, 2, 'a']), 'stepProb() cannot have 2 in its list. Use an array of numbers 0–1 e.g. .stepProb([1, 0.5, 0.8, 1]).'],
    ['an empty list', () => v.validateNotes([]), 'notes() cannot be an empty list. Use a non-empty array e.g. .notes(["C4","E4","G4"]).'],
    ['a long text', () => v.validateVolume('la '.repeat(40)), `volume() cannot be '${'la '.repeat(40).slice(0, 40)}…'. Use a number 0–2 e.g. .volume(0.8). Values above 1 amplify.`],
    ['a function', () => v.validateVolume(() => 1), 'volume() cannot be a function. Use a number 0–2 e.g. .volume(0.8). Values above 1 amplify.'],
    ['an unknown choice', () => v.validateShape('saw'), "lfo() cannot be 'saw'. Use 'sine', 'triangle', 'square' or 'sawtooth', e.g. lfo(2, 1, 'square')."],
  ])('names %s', (_, check, text) => {
    expect(check).toThrow(expect.objectContaining({ name: 'ScoreError', message: text }))
  })
})
