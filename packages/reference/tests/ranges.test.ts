import { readFileSync } from 'node:fs'
import { readLiveSong } from '@score/play'
import { entryOf, REFERENCE } from '@score/reference'
import type { Entry, Setting } from '@score/reference'
import { resolveBar } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { placeOf, runExample, valuesWith } from '../../../tools/generate-docs.mjs'

/** What the engine plays at the ends of ranges and past them. A test of the engine (options.rs) listens to it. */
const heardByTheEngine = Object.keys(JSON.parse(readFileSync(new URL('../../../fixtures/options.json', import.meta.url), 'utf8')) as object)

/** One number that can be written somewhere, and what the language makes of another in its place. */
type Case = {
  readonly name: string
  readonly setting: Setting
  readonly make: (value: number) => unknown
  /** How fixtures/options.json calls it. */
  readonly key: string
}

const nested = (path: string, value: number): string => path.split('.').reduceRight((inside, name) => `{ ${name}: ${inside} }`, String(value))

const live = (code: string): unknown => {
  const song = readLiveSong(`seed(1)\n${code}`)
  return JSON.stringify([song.bpm, song.arrangement?.map(({ bars }) => bars), song.tracks])
}

/** A pattern can be a function of the step. */
const written = (value: unknown): unknown =>
  typeof value === 'function' ? Array.from({ length: 16 }, (_, step) => (value as (step: number, bar: number, seed: number) => unknown)(step, 0, 1)) : value

const made = (code: string): unknown => JSON.stringify(runExample(code).map(written))

type Owner = Pick<Case, 'name'> & { readonly write: (value: string) => unknown; readonly key: string }

/** A value between brackets, and those inside an object there. */
const casesOf = ({ name, write, key }: Owner, setting: Setting): ReadonlyArray<Case> => [
  { name: `${name} ${setting.name}`, setting, make: value => write(String(value)), key: `${key}(${setting.name})` },
  ...(setting.inside ?? []).map(inside => ({
    name: `${name} ${setting.name}.${inside.name}`, setting: inside, make: (value: number) => write(nested(inside.name, value)), key: `${key}(${setting.name}.${inside.name})`,
  })),
]

/** What is between the brackets in the first example, with another value in one place. */
const given = (entry: Entry, place: number, value: string): string => {
  if (entry.name === 'Song') return `${value}, [Kick()], { seed: 1 }`
  const call = placeOf(entry)?.call
  return (call === undefined ? [value] : valuesWith(call, place, value)).join(', ')
}

const ofCommand = (entry: Entry): ReadonlyArray<Case> => (entry.on ?? ['synth']).flatMap(instrument => entry.takes.flatMap((setting, place) => casesOf({
  name: `${instrument}().${entry.name}`, key: entry.id,
  write: value => live(`${instrument}('a2').${entry.name}(${given(entry, place, value)})`),
}, setting)))

/** Options that something does not work without. */
const NEEDED: Readonly<Record<string, string>> = { Song: 'bpm: 120, tracks: [Kick()], seed: 1, ', Arp: "notes: ['a3'], " }

const ofFunction = (entry: Entry): ReadonlyArray<Case> => [
  ...entry.takes.flatMap((setting, place) => casesOf({
    name: entry.name, key: entry.id, write: value => (entry.kind === 'line' ? live : made)(`${entry.name}(${given(entry, place, value)})`),
  }, setting)),
  ...(entry.options ?? []).map(setting => ({
    name: `${entry.name}({ ${setting.name} })`, key: `${entry.from === undefined ? entry.others?.[0] ?? '' : entry.name}.${setting.name}`, setting,
    make: (value: number) => entry.kind === 'instrument' && entry.from === undefined
      ? live(`${entry.name}('a2', ${nested(setting.name, value)})`)
      : made(`${entry.name}({ ${NEEDED[entry.name] ?? ''}${nested(setting.name, value).slice(2)})`),
  })),
]

const cases = REFERENCE.filter(({ kind }) => kind !== 'text').flatMap(entry => entry.kind === 'command' ? ofCommand(entry) : ofFunction(entry))
const ranged = cases.flatMap(one => one.setting.range === undefined ? [] : [{ ...one, range: one.setting.range }])

const isAccepted = ({ make }: Case, value: number): boolean => {
  try { return make(value) !== undefined } catch { return false }
}

/** The nearest values outside a range. */
const past = ({ isWhole }: Setting, [least, most]: readonly [number, number]): ReadonlyArray<number> => {
  const step = isWhole === true ? 1 : 1e-4 * Math.min(1, most - least)
  return [least - step, most + step]
}

/** The language takes these from the first number on, but the engine plays no song with them. */
const REFUSED_LATER: ReadonlyArray<string> = ['bpm(tempo)', 'Song.bpm', 'Song(propsOrBpm)']

describe('every range', () => {
  it('is of something that was found', () => { expect(ranged.length).toBeGreaterThan(400) })

  it.each(ranged.map(one => [one.name, one.range, one] as const))('of %s has ends that are accepted: %j', (_name, range, one) => {
    expect(range.filter(value => !isAccepted(one, value))).toEqual([])
  })

  it.each(ranged.filter(({ key }) => !REFUSED_LATER.includes(key)).map(one => [one.name, one.range, one] as const))('of %s ends where the language does: %j', (_name, range, one) => {
    // What the language does not refuse, the engine has to play like the end.
    const accepted = past(one.setting, range).filter((value, end) => isAccepted(one, value) && one.make(value) !== one.make(range[end] ?? value))
    expect(accepted.length === 0 || heardByTheEngine.includes(one.key), `${String(accepted)} works, and fixtures/options.json has no ${one.key}`).toBe(true)
  })

  it('of a tempo is that of the engine', () => {
    const source = readFileSync(new URL('../../../crates/score-engine/src/bar.rs', import.meta.url), 'utf8')
    const range = /const TEMPO: .* = ([\d.]+)\.\.=([\d_.]+);/.exec(source)?.slice(1).map(end => Number(end.replaceAll('_', '')))
    expect(range).toBeDefined()
    expect([entryOf('bpm')?.takes[0]?.range, entryOf('Song')?.takes[0]?.range, entryOf('Song')?.options?.find(({ name }) => name === 'bpm')?.range]).toEqual([range, range, range])
  })
})

describe('every number', () => {
  const numbers = cases.filter(({ setting, name }) => setting.takes.includes('number') && setting.choices === undefined && !name.includes('.hits ') && /\)\.|^bpm|^seed/.test(name))
  const usual = ({ setting }: Case): number => typeof setting.usual === 'number' ? setting.usual : setting.range?.[1] ?? 1

  it.each(numbers.filter(one => isAccepted(one, usual(one))).map(one => [one.name, one] as const))('says whether %s is a whole one', (_name, one) => {
    const inside = Math.floor(usual(one)) - 0.5
    const isWhole = !isAccepted(one, inside) && !isAccepted(one, inside + 1) && !isAccepted(one, usual(one) - 0.01)
    expect(one.setting.isWhole ?? false).toBe(isWhole)
  })

  it.each(numbers.filter(({ setting }) => setting.range === undefined && !/ or more|negative/i.test(setting.about)).map(one => [one.name, one] as const))(
    'has a range for %s, or says where it starts', (_name, one) => {
      // Without a range, everything has to work.
      expect([-1e6, 1e6].filter(value => !isAccepted(one, value))).toEqual([])
    })
})

describe('a number that sounds the same past some point', () => {
  const LEVELS = /(?:More|Less) than ([\d.]+) sounds the same/
  const level = cases.filter(({ setting }) => LEVELS.test(setting.about))

  it.each(level.map(one => [one.name, one] as const))('is played by the engine: %s', (_name, one) => { expect(heardByTheEngine).toContain(one.key) })
  it('goes as far as the engine does', () => {
    const source = readFileSync(new URL('../../../crates/score-engine/src/effects/space.rs', import.meta.url), 'utf8')
    const most = (name: string): number => Number(new RegExp(`const ${name}: f32 = ([\\d.]+);`).exec(source)?.[1])
    const said = (id: string): ReadonlyArray<number> => (entryOf(id)?.takes ?? []).map(({ about }) => Number(LEVELS.exec(about)?.[1]))
    expect([said('.delay'), said('.echo')]).toEqual([[most('LONGEST_DELAY'), most('MOST_FEEDBACK')], [most('LONGEST_DELAY'), most('MOST_FEEDBACK')]])
  })
  it('is there', () => { expect(level.map(({ name }) => name)).toEqual(expect.arrayContaining(['synth().delay feedback', 'synth().echo time'])) })
})

describe('where a pattern starts', () => {
  it('counts back from the end below 0', () => {
    const played = (amount: number): unknown => resolveBar(readLiveSong(`synth('a2 c3 e3 g3').phase(${String(amount)})`), 0).tracks[0]?.notes
    expect(played(-0.25)).toEqual(played(0.75))
    expect(played(-0.25)).not.toEqual(played(0.25))
  })
})
