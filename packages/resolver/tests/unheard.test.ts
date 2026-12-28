import * as dsl from '@score/dsl'
import { Bass303, Kick909, lfo, Song } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { INSTRUMENTS } from '@score/instruments'
import { describe, expect, it } from 'vitest'
import { resolveBar, unheard } from '../src/index.js'

type Method = (...args: ReadonlyArray<unknown>) => ChainablePart
type Example = readonly [part: ChainablePart, args: ReadonlyArray<unknown>]

const bass = Bass303('A2').notes(['A2', 'C3', 'E3']).pattern([1, 0, 0, 1, 0, 1, 0, 0])
const flip = (pattern: ReadonlyArray<number>) => pattern.map(value => value === 0 ? 1 : 0)

/** One use of every chain method. A new method needs a line here. */
const EXAMPLES: Readonly<Record<string, Example>> = {
  speed: [bass, [2]], slow: [bass, [2]], fast: [bass, [2]], rev: [bass, []], halfTime: [bass, []], doubleTime: [bass, []],
  tripletTime: [bass, []], retrograde: [bass, []], augment: [bass, [2]], diminish: [bass, [2]],
  euclidean: [bass, [5]], shift: [bass, [1]], invert: [bass, []], mask: [bass, [[1, 0]]], stutter: [bass, [2]],
  palindrome: [bass, []], degrade: [bass, [0.5]], humanize: [bass, [0.02]], swing: [bass, [0.4]],
  every: [bass, [2, flip]], apply: [bass, [flip]], repeat: [bass, [2]], hits: [bass, [1, 3]],
  pattern: [bass, [['A2', 0, 0, 'D3']]], stepProb: [bass, [[0.5]]], stretch: [bass, [2]], phase: [bass, [0.3]],
  fromBar: [bass, [2]], untilBar: [bass, [2]], fadeIn: [bass, [2]], fadeOut: [bass.untilBar(4), [2]],
  note: [bass, ['C4']], notes: [bass, [['C4', 'D4']]], scale: [bass, ['major', 'F#']], pitch: [bass, [3]], octave: [bass, [1]],
  glide: [bass, [0.2]], dur: [bass, [0.4]], mapNotes: [bass, [(notes: ReadonlyArray<unknown>) => [...notes].reverse()]],
  tone: [Kick909(4), [900]], volume: [bass, [0.3]], attack: [bass, [0.1]], decay: [bass, [0.5]], sustain: [bass, [0.3]], release: [bass, [0.5]],
  duckWith: [bass, ['kick']], pumpWith: [bass, ['kick']], swellWith: [bass, ['kick']], sidechain: [bass, ['kick']],
  filter: [bass, [500, 3]], eq: [bass, [3, 0, -3]], bit: [bass, [8]], saturate: [bass, [0.5]], distortion: [bass, [0.5]],
  phaser: [bass, [0.5, 1]], compressor: [bass, [-20, 4]], limiter: [bass, [-3]], gate: [bass, [-40, 4]],
  pan: [bass, [-0.5]], widen: [bass, [0.5]], reverb: [bass, [0.4]], delay: [bass, [0.25, 0.4]], chorus: [bass, [0.5]], flange: [bass, [0.5]], rotary: [bass, [0.5]], filterType: [bass, ['diode']],
  send: [bass, ['room', 0.5]], to: [bass, ['room']], mute: [bass, []], solo: [bass, []], chokeGroup: [bass, ['a']], layer: [bass, [Kick909(4)]],
  tremolo: [bass, [4]], vibrato: [bass, [4]], wobble: [bass, [4]], autopan: [bass, [4]], flutter: [bass, []], breathe: [bass, []],
  drift: [bass, []], swell: [bass, [4]], modulate: [bass, ['filter', lfo(1)]],
  seed: [bass.degrade(0.5), [9]], name: [bass, ['lead']], model: [dsl.Kick(4), ['909']], open: [dsl.HiHat(4).model('808'), []],
  fill: [bass, [4, flip]], often: [bass, [flip]], sometimes: [bass, [flip]], chunk: [bass, [4, flip]], rarely: [bass.seed(1), [flip]],
  play: [bass, ['a2 c3']], vol: [bass, [0.3]], vel: [bass, ['1 .5']], cut: [bass, [900]], res: [bass, [4]], oct: [bass, [1]], echo: [bass, []], crunch: [bass, []],
  crush: [bass, []], room: [bass, []], hall: [bass, []], warm: [bass, []], thin: [bass, []], bright: [bass, []], punch: [bass, []],
  smooth: [bass, []], soft: [bass, []], lowcut: [bass, [200]], wide: [bass, []], duck: [bass, ['kick']], push: [bass, []], lay: [bass, []],
  use: [bass, [(part: ChainablePart) => part.volume(0.3)]], set: [bass, [{ wave: 'square' }]],
  wave: [bass, ['square']], envDepth: [bass, [900]], filterAttack: [bass, [0.1]], filterDecay: [bass, [0.5]], filterSustain: [bass, [0.5]], filterRelease: [bass, [0.5]],
  accentAmount: [bass, [2]],
  cutoff: [bass, [900]], resonance: [bass, [4]], accent: [bass, [[0]]], slide: [bass, [[0]]],
}

/** Methods that only change how a part looks, and the ones every audio component has. */
const NOT_SOUND = ['visual', 'color', 'glyph', 'label', 'connect', 'disconnect', 'dispose']

const songOf = (part: ChainablePart) =>
  Song({ bpm: 120, seed: 3, tracks: [part, Kick909(3)] as unknown as SongProps['tracks'] })
const heard = (part: ChainablePart): string => JSON.stringify([0, 1, 2, 3].map(bar => resolveBar(songOf(part), bar)))

const methodsOf = (part: ChainablePart): ReadonlyArray<string> =>
  Object.entries(part).filter(([name, value]) => typeof value === 'function' && !name.startsWith('_')).map(([name]) => name)

describe('every chain method', () => {
  it('has an example', () => {
    expect(methodsOf(bass).filter(name => !NOT_SOUND.includes(name)).filter(name => EXAMPLES[name] === undefined)).toEqual([])
  })

  it.each(Object.entries(EXAMPLES))('%s changes the plan, or says that it does nothing yet', (name, [part, args]) => {
    const changed = (part as unknown as Readonly<Record<string, Method>>)[name]?.(...args)
    if (changed === undefined) throw new Error(`there is no .${name}()`)
    const isHeard = heard(changed) !== heard(part)
    expect(isHeard).toBe(unheard(songOf(changed)).length === 0)
  })
})

describe('unheard', () => {
  it('names the track and what is missing', () => {
    const song = songOf(bass.eq(3, 0, 0).send('verb').duckWith('snare'))
    expect(unheard(song)).toEqual([
      "bass-303-1: there is no 'snare' track to follow, so it does not duck",
      "bass-303-1: there is no bus called 'verb'",
    ])
  })

  it('is empty for a song that is passed on completely', () => {
    expect(unheard(songOf(bass))).toEqual([])
  })
})

describe('every instrument', () => {
  it('that songs can use is known to the resolver', () => {
    const factories = Object.entries(dsl).filter(([name, value]) => /^[A-Z]/.test(name) && typeof value === 'function')
    const unknown = factories.flatMap(([name, factory]) => {
      const part = tryPart(factory as Method)
      return part === undefined || part.instrumentType in INSTRUMENTS ? [] : [name]
    })
    expect(unknown).toEqual([])
  })
})

const tryPart = (factory: Method): ChainablePart | undefined => {
  try {
    const part = factory()
    return part._type === 'ChainablePart' ? part : undefined
  } catch {
    return undefined
  }
}
