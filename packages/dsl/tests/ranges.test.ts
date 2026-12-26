import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createStage } from '../src/live.js'
import { Clap909, Cowbell808, HiHat, Kick } from '../src/percussion.js'
import { RANGES } from '../src/ranges.js'
import { Song } from '../src/song.js'
import type { SongProps } from '../src/types.js'

const engine = (path: string): string => readFileSync(new URL(`../../../crates/${path}`, import.meta.url), 'utf8')
/** The numbers that a pattern finds in the source of the engine. */
const numbersIn = (path: string, pattern: RegExp): ReadonlyArray<number> => (pattern.exec(engine(path)) ?? []).slice(1).map(text => Number(text.replaceAll('_', '')))

const bpm = (tempo: unknown): unknown => (createStage().scope['bpm'] as (tempo: unknown) => unknown)(tempo)
const songAt = (tempo: unknown): unknown => Song({ bpm: tempo as number, seed: 1, tracks: [Kick(4)] as unknown as SongProps['tracks'] })

type Taken = readonly [name: string, least: number, most: number, unit: string, says: string, make: (value: number) => unknown]

/** Everything that takes a number of each range. The ends are written out here, so that a change to one is seen. */
const TAKEN: ReadonlyArray<Taken> = [
  ['bpm()', 10, 1000, ' beats a minute', 'bpm', bpm],
  ['Song({ bpm })', 10, 1000, ' beats a minute', 'Song bpm', songAt],
  ['Song(bpm)', 10, 1000, ' beats a minute', 'Song bpm', value => Song(value, [Kick(4)])],
  ['.tone() of a clap', 20, 20_000, ' Hz', 'tone', value => Clap909(2).tone(value)],
  ['.tone() in text', 20, 20_000, ' Hz', 'tone', value => Clap909(2).tone(`2000 ${String(value)}`)],
  ['.set({ tone }) of a cowbell', 20, 20_000, ' Hz', 'tone', value => Cowbell808(2).set({ tone: value })],
  ['.delay() time', 0, 10, ' seconds, or a note length', 'delay time', value => HiHat(2).delay(value)],
  ['.echo() time', 0, 10, ' seconds, or a note length', 'echo time', value => HiHat(2).echo(value)],
  ['.delay() feedback', 0, 0.99, ', e.g. .delay(', 'delay feedback', value => HiHat(2).delay('8n', value)],
  ['.echo() feedback', 0, 0.99, ', e.g. .echo(', 'echo feedback', value => HiHat(2).echo('8n', value)],
]

describe.each(TAKEN)('%s', (_name, least, most, unit, says, make) => {
  it('takes both ends', () => { [least, most].forEach(value => { expect(() => make(value)).not.toThrow() }) })
  it.each([least - 0.001, most + 0.001])('names the setting, the value and the range for %s', value => {
    expect(() => make(value)).toThrow(`${says} cannot be ${String(value)}. Use a number from ${String(least)} to ${String(most)}${unit}`)
  })
})

it.each([Number.NaN, Infinity, '120', undefined, null])('refuses %s as a tempo at once', tempo => {
  expect(() => bpm(tempo)).toThrow('bpm cannot be ')
  expect(() => songAt(tempo)).toThrow('Song bpm cannot be ')
})

describe('an error', () => {
  it.each(['delay', 'echo'] as const)('of .%s() has the name and an example of what was written', command => {
    expect(() => HiHat(2)[command]('8x')).toThrow(expect.objectContaining({ message: `${command} time cannot be '8x'. Use a number from 0 to 10 seconds, or a note length: 1, 2, 4, 8, 16, 32 or 64, then n, t for a triplet or . for dotted, e.g. .${command}('8.'). More than 5 sounds the same.` }))
    expect(() => HiHat(2)[command](1, 2)).toThrow(expect.objectContaining({ message: `${command} feedback cannot be 2. Use a number from 0 to 0.99, e.g. .${command}('8.', 0.4). More than 0.95 sounds the same.` }))
  })

  it.each([
    ['a function', () => 128, 'a function'],
    ['a list', [128], 'a list or an object'],
    ['a text of 40', 'x'.repeat(40), `'${'x'.repeat(40)}'`],
    ['a longer text', 'x'.repeat(41), `'${'x'.repeat(40)}…'`],
  ])('is short for %s', (_name, value, shown) => {
    expect(() => bpm(value)).toThrow(`bpm cannot be ${shown}. Use`)
  })
})

describe('the engine', () => {
  it('stops an echo where the errors say', () => {
    const space = 'score-engine/src/effects/space.rs'
    expect(numbersIn(space, /LONGEST_DELAY: f32 = ([\d.]+);/)).toEqual([RANGES.echoTime.heard[1]])
    expect(numbersIn(space, /MOST_FEEDBACK: f32 = ([\d.]+);/)).toEqual([RANGES.feedback.heard[1]])
  })
  it('plays every tempo that is taken', () => {
    expect(numbersIn('score-engine/src/bar.rs', /const TEMPO: .* = ([\d.]+)\.\.=([\d_.]+);/)).toEqual([RANGES.tempo.least, RANGES.tempo.most])
  })
  it.each([['snare', 20], ['snare909', 20], ['clap909', 100], ['cowbell808', 100]])('plays the tone of %s from %s', (voice, least) => {
    expect(numbersIn(`score-voices/src/voices/${voice}.rs`, /"tone", ([\d._]+)\.\.=([\d_.]+)\)/)).toEqual([least, RANGES.tone.most])
  })
})
