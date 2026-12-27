import { describe, expect, it } from 'vitest'
import { Bass303, createStage, Kick, Song } from '@score/dsl'
import type { SongDefinition, SongProps } from '@score/dsl'
import { originOf, resolveBar } from '../src/index.js'

/** What was written for every note of the first bar. */
const origins = (song: SongDefinition): ReadonlyArray<unknown> =>
  resolveBar(song, 0).tracks.flatMap(({ notes }) => notes.map(note => {
    const origin = originOf(note)
    if (origin === undefined) return undefined
    return 'text' in origin ? origin.text.slice(origin.from, origin.to) : origin.step
  }))

const live = (write: (scope: Readonly<Record<string, never>>) => unknown): SongDefinition => {
  const { scope, add, song } = createStage()
  add(write(scope as never))
  return song()
}

const songOf = (...tracks: ReadonlyArray<unknown>): SongDefinition => Song({ bpm: 120, tracks: tracks as unknown as SongProps['tracks'] })

type Word = (...given: ReadonlyArray<unknown>) => { readonly layer: (...parts: ReadonlyArray<unknown>) => unknown; readonly stutter: (times: number) => unknown }
const word = (scope: Readonly<Record<string, never>>, name: string): Word => scope[name] as unknown as Word

describe('finding what was written for a note', () => {
  it('finds the word of text', () => {
    expect(origins(live(scope => word(scope, 'bass')('a2 ~ [c3 e3]')))).toEqual(['a2', 'c3', 'e3'])
  })

  it('finds it for a glide, a chord and a step that stutters', () => {
    expect(origins(live(scope => word(scope, 'theremin')('a4 c5')))).toEqual(['a4', 'c5'])
    expect(origins(live(scope => word(scope, 'pad')('[a2,c3]')))).toEqual(['a2', 'c3'])
    expect(origins(live(scope => word(scope, 'kick')('x ~').stutter(2)))).toEqual(['x', 'x'])
  })

  it('finds the step of a list', () => {
    expect(origins(songOf(Kick({ pattern: [1, 0, 0, 1] }))).slice(0, 4)).toEqual([0, 3, 0, 3])
    expect(origins(songOf(Bass303({ pattern: ['A2', 0] }))).slice(0, 2)).toEqual([0, 0])
  })

  it('says nothing about a pattern that a function made', () => {
    expect(origins(songOf(Kick({ pattern: ((step: number) => step === 0 ? 1 : 0) as unknown as number[] })))).toEqual([undefined])
  })
})
