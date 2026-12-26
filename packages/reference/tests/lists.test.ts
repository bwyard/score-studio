import { readFileSync } from 'node:fs'
import * as dsl from '@score/dsl'
import { readLiveSong } from '@score/play'
import { REFERENCE, SCALES } from '@score/reference'
import { resolveBar } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { runExample } from '../../../tools/generate-docs.mjs'
import { READY_BUSES, SEEN_SCALES, TUNED } from '../src/inside-text.js'
import { PART_MAKERS } from '../src/song.js'

const tracksOf = (code: string) => resolveBar(readLiveSong(code), 0).tracks

/** Lists that are written by hand in the source, compared with the language. */
describe('the list of', () => {
  it('buses that are always there has those of the resolver', () => {
    const source = readFileSync(new URL('../../resolver/src/buses.ts', import.meta.url), 'utf8')
    const ready = /const READY[^{]*{([\s\S]*?)\n}/.exec(source)?.[1] ?? ''
    expect(Array.from(ready.matchAll(/^ {2}(\w+):/gm), ([, name]) => name).sort()).toEqual([...READY_BUSES].sort())
    expect(READY_BUSES.map(name => tracksOf(`kick('x').send('${name}')`).length)).toEqual(READY_BUSES.map(() => 2))
    expect(tracksOf("kick('x').send('nothing')")).toHaveLength(1)
  })

  it('drums with notes has every drum that plays two notes differently', () => {
    const notesOf = (name: string, note: string): string => JSON.stringify(tracksOf(`${name}('${note}')`)[0]?.notes)
    const drums = REFERENCE.filter(({ kind, plays, live, id }) => kind === 'instrument' && plays === 'hits' && live === id && id !== 'sample').map(({ id }) => id)
    // Every drum gets the note, so the engine has the last word: these are the ones whose voice reads it.
    expect(TUNED.filter(name => !drums.includes(name))).toEqual([])
    expect(TUNED.filter(name => notesOf(name, 'a2') === notesOf(name, 'e3'))).toEqual([])
    const unmoved = JSON.parse(readFileSync(new URL('../../../fixtures/unmoved.json', import.meta.url), 'utf8')) as Readonly<Record<string, ReadonlyArray<string>>>
    expect(TUNED.filter(name => unmoved['note']?.includes(name))).toEqual([])
  })

  it('scales that come first has real ones', () => { expect(SEEN_SCALES.filter(name => !SCALES.includes(name))).toEqual([]) })

  it('functions that make a part has every one that songs can import', () => {
    const isPart = (value: unknown): boolean => (value as { readonly _type?: unknown } | null | undefined)?._type === 'ChainablePart'
    const isMaker = (value: unknown): boolean => {
      try { return isPart(value) || (typeof value === 'function' && isPart((value as () => unknown)())) } catch { return false }
    }
    // The first thing an example makes, when it makes that with the function itself.
    const makers = REFERENCE.filter(({ kind }) => kind === 'function')
      .filter(({ id, examples }) => examples.some(code => /^(?:\/\/.*\n)*const \w+ = (\w+)\(/.exec(code)?.[1] === id && isMaker(runExample(code)[0]))).map(({ id }) => id)
    expect(makers.sort()).toEqual([...PART_MAKERS].sort())
  })

  it('functions of live songs has those that a song can call', () => {
    const scope = dsl.createStage().scope
    const listed = REFERENCE.filter(({ from, songs }) => from !== undefined && songs.includes('live')).map(({ name }) => name)
    expect(listed.sort()).toEqual(['chord', 'logistic', 'lorenz', 'lfo', 'ou', 'ramp'].sort())
    expect(listed.filter(name => !(name in scope))).toEqual([])
    const known = new Set(REFERENCE.filter(({ kind, from }) => kind === 'command' || from === undefined).map(({ name }) => name))
    expect(Object.keys(scope).filter(name => !known.has(name.replace(/^op[2-6]/, 'op1')) && !listed.includes(name))).toEqual([])
  })
})
