import { readFileSync } from 'node:fs'
import { Bass303, FMSynth, SubSynth } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { generateDocs, missingFromPages, readComments, runExample } from '../../../tools/generate-docs.mjs'
import type { Documented } from '../../../tools/generate-docs.mjs'

const comments = readComments()
const everything = [...comments.groups.flatMap(({ methods }) => methods), ...comments.functions]

const problemsOf = ({ summary, parameters, params, examples }: Documented): ReadonlyArray<string> => [
  ...(summary === '' ? ['has no description'] : []),
  ...(examples.length === 0 ? ['has no example'] : []),
  ...parameters.filter(({ name }) => !params.some(param => param.name === name && param.about !== '')).map(({ name }) => `does not explain ${name}`),
  ...params.filter(({ name }) => !parameters.some(parameter => parameter.name === name)).map(({ name }) => `explains ${name}, which it does not have`),
]

describe('documentation', () => {
  it('covers every command an instrument has', () => {
    const audio = ['connect', 'disconnect', 'dispose']
    const commands = [Bass303(), SubSynth(), FMSynth()].flatMap(part =>
      Object.entries(part).filter(([name, value]) => typeof value === 'function' && !name.startsWith('_')).map(([name]) => name))
    const documented = comments.groups.flatMap(({ methods }) => methods.map(({ name }) => name))
    expect([...new Set(commands)].filter(name => !audio.includes(name) && !documented.includes(name))).toEqual([])
  })

  it('has a place for every function', () => { expect(missingFromPages(comments)).toEqual([]) })

  it.each(everything.map(item => [item.name, item] as const))('explains %s', (_name, item) => {
    expect(problemsOf(item)).toEqual([])
  })

  it.each(everything.flatMap(({ name, examples }) => examples.map(code => [name, code] as const)))(
    'has a working example for %s', (_name, code) => { expect(() => runExample(code)).not.toThrow() })

  it('fails for an example that gives something else than it says', () => {
    expect(() => runExample('1 + 1  // → 3')).toThrow('gives 2, not 3')
    expect(() => runExample('fast(2, [1, 0]).nothing()')).toThrow()
  })

  it.each(Object.entries(generateDocs()))('is up to date in %s', (path, text) => {
    const stored = readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    expect(stored === text, 'run pnpm generate').toBe(true)
  })
})
