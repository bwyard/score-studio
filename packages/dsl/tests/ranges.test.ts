import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createStage } from '../src/live.js'
import { Clap909, Cowbell808, HiHat, Kick } from '../src/percussion.js'
import { RANGES } from '../src/ranges.js'
import { Song } from '../src/song.js'
import type { SongProps } from '../src/types.js'

const engine = (path: string): string => readFileSync(new URL(`../../../crates/${path}`, import.meta.url), 'utf8')
const numberIn = (source: string, pattern: RegExp): number => Number(pattern.exec(source)?.[1]?.replaceAll('_', ''))

const bpm = (tempo: unknown): unknown => (createStage().scope['bpm'] as (tempo: unknown) => unknown)(tempo)
const songAt = (tempo: unknown): unknown => Song({ bpm: tempo as number, seed: 1, tracks: [Kick(4)] as unknown as SongProps['tracks'] })

/** Everything that takes a number of each range. */
const TAKEN: ReadonlyArray<readonly [name: string, range: { readonly least: number; readonly most: number }, says: string, make: (value: number) => unknown]> = [
  ['bpm()', RANGES.tempo, 'bpm cannot be', bpm],
  ['Song({ bpm })', RANGES.tempo, 'Song bpm cannot be', songAt],
  ['Song(bpm)', RANGES.tempo, 'Song bpm cannot be', value => Song(value, [Kick(4)])],
  ['.tone() of a clap', RANGES.tone, 'tone cannot be', value => Clap909(2).tone(value)],
  ['.tone() in text', RANGES.tone, 'tone cannot be', value => Clap909(2).tone(`2000 ${String(value)}`)],
  ['.set({ tone }) of a cowbell', RANGES.tone, 'tone cannot be', value => Cowbell808(2).set({ tone: value })],
  ['.delay() time', RANGES.echoTime, 'delay time cannot be', value => HiHat(2).delay(value)],
  ['.echo() time', RANGES.echoTime, 'delay time cannot be', value => HiHat(2).echo(value)],
  ['.delay() feedback', RANGES.feedback, 'delay feedback cannot be', value => HiHat(2).delay('8n', value)],
  ['.echo() feedback', RANGES.feedback, 'delay feedback cannot be', value => HiHat(2).echo('8n', value)],
]

describe.each(TAKEN)('%s', (_name, { least, most }, says, make) => {
  it('takes both ends', () => { [least, most].forEach(value => { expect(() => make(value)).not.toThrow() }) })
  it.each([least - 0.001, most + 0.001])('names the setting, the value and the range for %s', value => {
    expect(() => make(value)).toThrow(`${says} ${String(value)}. `)
    expect(() => make(value)).toThrow(`from ${String(least)} to ${String(most)}`)
  })
})

it.each([Number.NaN, Infinity, '120', undefined, null])('refuses %s as a tempo at once', tempo => {
  expect(() => bpm(tempo)).toThrow('bpm cannot be ')
  expect(() => songAt(tempo)).toThrow('Song bpm cannot be ')
})

it('says what an echo time can be when it is no note length', () => {
  expect(() => HiHat(2).delay('8x')).toThrow(/delay time cannot be '8x'\..*from 0 to 10.*'8n'/)
})

describe('past some point it sounds the same', () => {
  it('where the engine keeps the time and feedback of an echo', () => {
    const space = engine('score-engine/src/effects/space.rs')
    expect([RANGES.echoTime.heard[1], RANGES.feedback.heard[1]]).toEqual([numberIn(space, /LONGEST_DELAY: f32 = ([\d.]+);/), numberIn(space, /MOST_FEEDBACK: f32 = ([\d.]+);/)])
    expect(() => HiHat(2).delay(11)).toThrow('More than 5 sounds the same.')
    expect(() => HiHat(2).delay(1, 1)).toThrow('More than 0.95 sounds the same.')
  })
  it.each(['clap909', 'cowbell808'])('where %s keeps its tone', voice => {
    expect(numberIn(engine(`score-voices/src/voices/${voice}.rs`), /"tone", ([\d._]+)\.\.=/)).toBe(100)
  })
})
