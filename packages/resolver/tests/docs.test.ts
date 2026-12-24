import { readFileSync } from 'node:fs'
import { Bass303, createStage, FMSynth, LIVE_INSTRUMENTS, SubSynth } from '@score/dsl'
import { INSTRUMENTS } from '@score/instruments'
import { readLiveSong } from '@score/play'
import { describe, expect, it } from 'vitest'
import { generateDocs, leavingOut, missingFromPages, readComments, runExample, runItem } from '../../../tools/generate-docs.mjs'
import type { Documented, Option } from '../../../tools/generate-docs.mjs'

const comments = readComments()
const everything = [...comments.groups.flatMap(({ methods }) => methods), ...comments.functions]

const pages = Object.entries(generateDocs()).filter(([path]) => path.endsWith('.md'))

const SAYS_WITHOUT = /without (it|them|one)\b/i

/** What a reader would still have to ask about an option. */
const missingFrom = ({ name, about, optional, usual, range, isNumber, choices }: Option): ReadonlyArray<string> => [
  ...(about === '' ? [`does not explain ${name}`] : []),
  ...(!optional || choices === undefined || usual !== undefined || SAYS_WITHOUT.test(about) || about.endsWith('Does nothing yet.') ? [] : [`does not say what happens without ${name}`]),
  ...(isNumber === true && usual !== undefined && range === undefined && choices?.length === 0 && !about.includes(' or more.') ? [`has no range for ${name}`] : []),
]

const problemsOf = ({ summary, parameters, params, options, examples }: Documented): ReadonlyArray<string> => [
  ...(summary === '' ? ['has no description'] : []),
  ...(examples.length === 0 ? ['has no example'] : []),
  ...parameters.filter(({ name }) => !params.some(param => param.name === name && param.about !== '')).map(({ name }) => `does not explain ${name}`),
  ...params.filter(({ name }) => !parameters.some(parameter => parameter.name === name)).map(({ name }) => `explains ${name}, which it does not have`),
  ...(options.length > 0 ? [] : parameters.filter(({ name, optional }) => optional && !params.some(param => param.name === name && SAYS_WITHOUT.test(param.about))))
    .map(({ name }) => `does not say what happens without ${name}`),
  ...options.flatMap(missingFrom),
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

  it.each(everything.flatMap(item => item.examples.map(code => [item.name, code, item] as const)))(
    'has a working example for %s', (_name, code, item) => { expect(() => runItem(item, code)).not.toThrow() })

  it.each(comments.groups.flatMap(({ methods }) => methods).flatMap(({ name, examples }) => examples.map(code => [name, code] as const)))(
    'has an example for %s that can be typed in a live song', (_name, code) => { expect(readLiveSong(code).tracks).not.toEqual([]) })

  it.each(everything.flatMap(item => leavingOut(item, comments.functions).map(({ parameter, without, given }) => [`${item.name}(${parameter})`, without, given] as const)))(
    'says what %s is without it', (_name, without, given) => { expect(without).toEqual(given) })

  it('checks most of the defaults it says', () => {
    expect(everything.flatMap(item => leavingOut(item, comments.functions)).length).toBeGreaterThan(50)
  })

  it('explains every word of a live song', () => {
    const explained = new Set([...everything.map(({ name }) => name), ...Object.keys(LIVE_INSTRUMENTS)])
    expect(Object.keys(createStage().scope).filter(name => !explained.has(name))).toEqual([])
  })

  it.each(pages)('has only links that lead somewhere in %s', (path, text) => {
    const headings = (page: string): ReadonlyArray<string> => [...page.matchAll(/^#+ (.+)$/gm)]
      .map(([, title = '']) => title.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-'))
    const links = [...text.matchAll(/\]\(([\w.]*)#([^)]+)\)/g)]
    const wrong = links.filter(([, page, heading = '']) => !headings(page === '' ? text : pages.find(([other]) => other === `docs/${page ?? ''}`)?.[1] ?? '').includes(heading))
    expect(links.length).toBeGreaterThan(0)
    expect(wrong.map(([link]) => link), path).toEqual([])
  })

  it.each(pages)('explains %s to someone who does not know the code', (_path, text) => {
    expect(text.match(/\{@link|See `\w+(Props|Params)`|AudioContext|hydrates|props object|engine default/g) ?? []).toEqual([])
  })

  it('counts the instruments in the README', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8')
    expect(/(\d+) instruments/.exec(readme)?.[1]).toBe(String(Object.keys(INSTRUMENTS).filter(name => name !== 'bus').length))
  })

  it('fails for an example that gives something else than it says', () => {
    expect(() => runExample('1 + 1  // → 3')).toThrow('gives 2, not 3')
    expect(() => runExample('fast(2, [1, 0]).nothing()')).toThrow()
  })

  it.each(Object.entries(generateDocs()))('is up to date in %s', (path, text) => {
    const stored = readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    expect(stored === text, 'run pnpm generate').toBe(true)
  })
})
