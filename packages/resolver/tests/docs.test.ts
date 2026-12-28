import { readFileSync } from 'node:fs'
import { Bass303, commandFor, createStage, EFFECT_SETTINGS, FM6, FMSynth, INSTRUMENT_SETTINGS, LIVE_INSTRUMENTS, OPTIONS, Pluck, SubSynth } from '@score/dsl'
import type { Setting, SongDefinition } from '@score/dsl'
import { INSTRUMENTS } from '@score/instruments'
import { readLiveSong } from '@score/play'
import { resolveBar } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { generateDocs, leavingItOut, leavingOut, missingFromPages, optionTrials, readComments, runExample, runItem } from '../../../tools/generate-docs.mjs'
import type { Documented, Option } from '../../../tools/generate-docs.mjs'

const comments = readComments()
/** Commands named after options are in the tables of their instruments. */
const optionCommands = Object.values(OPTIONS).flatMap(options => Object.keys(options).map(commandFor))

const everything = [...comments.groups.flatMap(({ methods }) => methods), ...comments.functions]

const pages = Object.entries(generateDocs()).filter(([path]) => path.endsWith('.md'))

/** The pitch of the notes says it already, or it would be another instrument. */
const LEFT_OUT = ['arp filter.type', 'arp frequency', 'bass-303 frequency', 'donk algorithm', 'donk operators', 'dx7-lead frequency', 'sax filter.type']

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

/** The commands of every part: a plucked string has no options of its own. */
const ofEveryPart = Pluck() as unknown as Readonly<Record<string, unknown>>

describe('documentation', () => {
  it('covers every command an instrument has', () => {
    const audio = ['connect', 'disconnect', 'dispose']
    const commands = [Bass303(), SubSynth(), FMSynth(), FM6()].flatMap(part =>
      Object.entries(part).filter(([name, value]) => typeof value === 'function' && !name.startsWith('_')).map(([name]) => name))
    const documented = comments.groups.flatMap(({ methods }) => methods.map(({ name }) => name))
    expect([...new Set(commands)].filter(name => !audio.includes(name) && !documented.includes(name) && !optionCommands.includes(name))).toEqual([])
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

  it('says which key a song has without one', () => {
    const about = comments.functions.find(({ name }) => name === 'Song')?.options.find(({ name }) => name === 'key')?.about ?? ''
    const usual = /`'([^']+)'` without it/.exec(about)?.[1]
    const song = (key: string): unknown => runExample(`Song({ bpm: 120, seed: 1, ${key} tracks: [Synth('0 2 4 6')] })`).map(made => resolveBar(made as SongDefinition, 0).tracks[0]?.notes)
    expect(usual).toBeDefined()
    expect(song(`key: '${usual ?? ''}',`)).toEqual(song(''))
    expect(song("key: 'd minor',")).not.toEqual(song(''))
  })

  // Names and seeds are for other commands, and one part alone has nobody to silence or cut off.
  const heardElsewhere = ['name', 'seed', 'solo', 'chokeGroup']
  it.each(comments.groups.flatMap(({ methods }) => methods).filter(({ name, isLive }) => isLive !== true && !heardElsewhere.includes(name)).map(item => [item.name, item] as const))(
    'has an example in which %s changes something, or says that it does nothing yet', (_name, item) => {
      const { written, without } = leavingItOut(item)
      expect(JSON.stringify(written) === JSON.stringify(without)).toBe(item.summary.includes('Does nothing yet.'))
    })

  it('tries the pitch that every instrument with notes has without them', () => {
    const tried = Object.keys(optionTrials(comments))
    const pitched = comments.functions.filter(({ params }) => params.some(({ about }) => about.includes('in its usual pattern without it')))
    expect(pitched.length).toBeGreaterThan(20)
    expect(pitched.map(({ name }) => `${name}()`).filter(name => !tried.includes(name))).toEqual([])
  })

  it('has the same options on the pages and in songs', () => {
    const instruments = comments.functions.filter(({ file, name }) => ['percussion', 'melodic'].includes(file) && /^[A-Z]/.test(name))
    const typeOf = (name: string): string => (runExample(`${name}('a4')`)[0] as { readonly instrumentType: string }).instrumentType
    const written = instruments.flatMap(({ name, options }) => options.filter(({ choices }) => choices !== undefined).map(option => ({ type: typeOf(name), ...option })))
    const isSame = (option: (typeof OPTIONS)[string][string], path: string, { about, range, choices = [] }: Option): boolean => 'choices' in option
      ? [...option.choices].sort().join() === [...choices].sort().join()
      // For a band the resonance goes further, which its text says.
      : range === undefined ? about.includes(`${String(option.least)} or more.`) : option.least === range[0] && (path === 'filter.Q' || option.most === range[1])
    const wrong = Object.entries(OPTIONS).flatMap(([type, options]) => Object.entries(options)
      .filter(([path, option]) => !written.some(other => other.type === type && other.name === path && isSame(option, path, other)))
      .map(([path]) => `${type}.${path}`))
    expect(wrong).toEqual([])
    // Every other option on the pages stands for a command.
    const withoutCommand = ['effects', 'path', 'gain', 'sequence']
    expect(written.filter(({ type, name }) => OPTIONS[type]?.[name] === undefined && !withoutCommand.includes(name) && typeof ofEveryPart[commandFor(name)] !== 'function')
      .map(({ type, name }) => `${type}.${name}`)).toEqual([])
  })

  it('says of every setting what the engine says', () => {
    const plain = (usual: unknown): string | undefined => usual === undefined ? undefined : String(usual).replace(/^['`]+|['`]+$/g, '')
    const differences = (owner: string, settings: Readonly<Record<string, Setting>>, options: ReadonlyArray<Option>): ReadonlyArray<string> => options.flatMap(({ name, usual, range, choices = [] }) => {
      const setting = settings[name]
      if (setting === undefined) return []
      const isRight = 'choices' in setting
        ? [...setting.choices].sort().join() === [...choices].sort().join()
        : range === undefined || name.endsWith('Q') || (range[0] === setting.least && range[1] === setting.most)
      return [
        ...(isRight ? [] : [`${owner} ${name} can be something else`]),
        ...(plain(usual) === plain(setting.usual) ? [] : [`${owner} ${name} is ${String(setting.usual)} without it`]),
      ]
    })
    const instruments = comments.functions.filter(({ file, name }) => ['percussion', 'melodic'].includes(file) && /^[A-Z]/.test(name))
      .map(({ name, options }) => [(runExample(`${name}('a4')`)[0] as { readonly instrumentType: string }).instrumentType, options] as const)
    const effects = comments.functions.filter(({ file }) => file === 'descriptors')
      .map(({ name, options }) => [(runExample(`${name}()`)[0] as { readonly effectType: string }).effectType, options] as const)
    expect(effects.map(([type]) => type).sort()).toEqual(Object.keys(EFFECT_SETTINGS))
    expect(effects.flatMap(([type, options]) => Object.keys(EFFECT_SETTINGS[type] ?? {}).filter(name => !options.some(option => option.name === name)).map(name => `${type} ${name}`)), 'not explained').toEqual([])
    expect([
      ...instruments.flatMap(([type, options]) => differences(type, INSTRUMENT_SETTINGS[type] ?? {}, options)),
      ...effects.flatMap(([type, options]) => differences(type, EFFECT_SETTINGS[type] ?? {}, options)),
    ]).toEqual(['reverb decay is 2 without it']) // Its text says that it goes with the size.
  })

  it('lets a song set all that the engine lets it set', () => {
    const cannot = Object.entries(INSTRUMENT_SETTINGS).flatMap(([type, settings]) => Object.keys(settings)
      .filter(path => OPTIONS[type]?.[path] === undefined && typeof ofEveryPart[commandFor(path)] !== 'function')
      .map(path => `${type} ${path.replace(/^op[1-6]..+/, 'operators')}`))
    // What a song does not get, on purpose. A new setting of the engine has to become an option, or be added here.
    expect([...new Set(cannot)]).toEqual(LEFT_OUT)
  })

  it('explains every word of a live song', () => {
    const explained = new Set([...everything.map(({ name }) => name), ...Object.keys(LIVE_INSTRUMENTS), ...optionCommands])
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

  it('fails for an example that gives something else than it says, or that cannot be copied into a song', () => {
    expect(() => runExample('1 + 1  // → 3')).toThrow('gives 2, not 3')
    expect(() => runExample('fast(2, [1, 0]).nothing()')).toThrow()
    expect(() => runExample('const double = (n: number) => 2 * n')).toThrow()
    expect(() => runExample("import { range } from './transforms.js'")).toThrow('cannot import range')
  })

  it.each(Object.entries(generateDocs()))('is up to date in %s', (path, text) => {
    const stored = readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    expect(stored === text, 'run pnpm generate').toBe(true)
  })
})
