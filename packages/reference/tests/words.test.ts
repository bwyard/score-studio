import { readFileSync } from 'node:fs'
import { Bass303, commandFor, createStage, FM6, FMSynth, LIVE_INSTRUMENTS, OPTIONS, readChord, SubSynth } from '@score/dsl'
import { readLiveSong } from '@score/play'
import { CHORD_ENDINGS, CHORD_TYPES, completionsAt, entryOf, REFERENCE, SCALES } from '@score/reference'
import type { Entry, Setting } from '@score/reference'
import { resolveBar } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readComments, runExample } from '../../../tools/generate-docs.mjs'
import { commandOn, fitOf, wordCalled } from '../src/lookup.js'

const comments = readComments()
const commands = REFERENCE.filter(({ kind }) => kind === 'command')
const functions = REFERENCE.filter(({ from }) => from !== undefined)
const live = Object.keys(LIVE_INSTRUMENTS)

/** What a live song makes of some code, or its complaint. */
const heard = (code: string): unknown => {
  try { return JSON.stringify(readLiveSong(code)) } catch (error) { return error }
}

/** The notes of two bars. */
const played = (code: string): unknown => [0, 1].map(bar => resolveBar(readLiveSong(code), bar).tracks.map(({ notes }) => notes))

const settingsOf = ({ takes, options = [] }: Entry): ReadonlyArray<Setting> => [...takes, ...options, ...takes.flatMap(({ inside = [] }) => inside)]

describe('every word of the language', () => {
  it('has an entry when a live song knows it', () => {
    const scope = Object.keys(createStage().scope)
    expect(scope.length).toBeGreaterThan(100)
    expect(scope.filter(name => wordCalled(name, 'live') === undefined && commandOn(name) === undefined)).toEqual([])
  })

  it('has an entry when an instrument has it as a command', () => {
    const forPrograms = ['connect', 'disconnect', 'dispose']
    const names = [Bass303(), SubSynth(), FMSynth(), FM6()].flatMap(part => Object.entries(part).filter(([name, value]) => typeof value === 'function' && !name.startsWith('_')).map(([name]) => name))
    const byOption = Object.values(OPTIONS).flatMap(options => Object.keys(options).map(commandFor))
    expect([...new Set([...names, ...byOption])].filter(name => !forPrograms.includes(name) && commandOn(name) === undefined)).toEqual([])
  })

  it('has an entry when the pages explain it', () => {
    const missing = comments.functions.filter(({ name }) => !functions.some(entry => entry.name === name))
    expect(missing.map(({ name }) => name)).toEqual([])
    const missingCommands = comments.groups.slice(1).flatMap(({ methods }) => methods).filter(({ name }) => !commands.some(entry => entry.name === name))
    expect(missingCommands.map(({ name }) => name)).toEqual([])
  })

  it('has every option of every instrument', () => {
    // The six waves of `FM6` have the same options.
    const missing = comments.functions.flatMap(({ name, options }) => options
      .filter(option => !(functions.find(entry => entry.name === name)?.options ?? []).some(one => one.name === option.name.replace(/^op[2-6]\./, 'op1.'))).map(option => `${name}.${option.name}`))
    expect(missing).toEqual([])
  })

  it('is offered where it belongs', () => {
    const lines = completionsAt('', 0).map(({ label }) => label)
    expect(live.filter(name => !lines.includes(name))).toEqual([])
    const members = live.map(name => [name, completionsAt(`${name}().`, name.length + 3)] as const)
    expect(members.flatMap(([name, offered]) => commands.filter(entry => fitOf(entry, name) === 'works' && !offered.some(({ label, fit }) => label === entry.name && fit === 'works')).map(entry => `${name}.${entry.name}`))).toEqual([])
  })
})

describe('entries', () => {
  it('have ids that are their own', () => { expect(new Set(REFERENCE.map(({ id }) => id)).size).toBe(REFERENCE.length) })

  it('are complete', () => {
    const incomplete = REFERENCE.filter(({ what, examples, places, songs, group }) => what === '' || !/[.!?)]$/.test(what) || examples.length === 0 || places.length === 0 || songs.length === 0 || group === '')
    expect(incomplete.map(({ id }) => id)).toEqual([])
  })

  it('lead to other entries', () => {
    expect(REFERENCE.flatMap(({ id, related }) => related.filter(other => other === id || entryOf(other) === undefined).map(other => `${id} → ${other}`))).toEqual([])
    expect(REFERENCE.filter(({ related }) => related.length === 0).map(({ id }) => id)).toEqual([])
  })

  it('name real instruments', () => {
    expect(REFERENCE.flatMap(({ on = [], nothingOn = [] }) => [...on, ...nothingOn]).filter(name => !live.includes(name))).toEqual([])
  })

  it('explain each value and option', () => {
    // What is in the objects of functions for programs is only in their types.
    expect(REFERENCE.flatMap(entry => (entry.from === undefined ? settingsOf(entry) : [...entry.takes, ...entry.options ?? []]).filter(({ about, name }) => about === '' || name === '').map(({ name }) => `${entry.id} ${name}`))).toEqual([])
  })

  it('say what text means', () => {
    expect(REFERENCE.flatMap(entry => settingsOf(entry).filter(({ takes, text, choices }) => takes.includes('text') && text === undefined && choices === undefined).map(({ name }) => `${entry.id} ${name}`))).toEqual([])
  })

  it('have defaults and choices within their range', () => {
    const isOutside = ({ range, usual }: Setting): boolean => range !== undefined && (range[0] >= range[1] || (typeof usual === 'number' && (usual < range[0] || usual > range[1])))
    expect(REFERENCE.flatMap(entry => settingsOf(entry).filter(isOutside).map(({ name, usual, range }) => `${entry.id} ${name} ${String(usual)} ${String(range)}`))).toEqual([])
  })

  it('are few enough to load at the start', () => {
    const size = readFileSync(new URL('../src/generated.ts', import.meta.url)).length
    expect(size).toBeLessThan(400_000)
  })
})

describe('what entries say', () => {
  it.each(REFERENCE.flatMap(entry => entry.examples.map(code => [entry.id, code, entry] as const)))('is shown for %s in an example that runs: %s', (_id, code, { songs }) => {
    if (songs.includes('live') && !/\b[A-Z]\w+\(/.test(code)) expect(heard(code)).toBeTypeOf('string')
    else expect(() => runExample(code)).not.toThrow()
  })

  it.each(commands.flatMap(entry => entry.takes.length === 1 && entry.takes[0]?.range !== undefined && !entry.isSilent ? [[entry.id, entry, entry.takes[0].range] as const] : []))(
    'is right about the range of %s', (_id, { name, on = ['synth'] }, range) => {
      const answers = on.map(instrument => range.map(value => heard(`${instrument}('a2').${name}(${String(value)})`)))
      expect(answers.some(ends => ends.every(answer => typeof answer === 'string'))).toBe(true)
    })

  it.each(live.flatMap(name => (entryOf(name)?.options ?? []).flatMap(option => option.range === undefined || option.name.includes('.') || option.about.endsWith('Does nothing yet.') ? [] : [[name, option.name, option.range] as const])))(
    'is right about the range of the option %s %s', (instrument, option, range) => {
      expect(range.map(value => heard(`${instrument}('a2', { ${option}: ${String(value)} })`)).filter(answer => typeof answer !== 'string')).toEqual([])
    })

  it.each(live.flatMap(name => (entryOf(name)?.options ?? []).flatMap(({ name: option, choices = [] }) => option.includes('.') ? [] : choices.map(choice => [name, option, choice] as const))))(
    'is right about the choice %s %s %s', (instrument, option, choice) => {
      expect(heard(`${instrument}('a2', { ${option}: ${JSON.stringify(choice)} })`)).toBeTypeOf('string')
    })

  it.each(commands.filter(({ takes, places, on, isSilent }) => takes.length === 0 && places.includes('change') && on === undefined && !isSilent).map(({ name }) => name))(
    'is right that %s needs no brackets in a change', name => {
      expect(played(`hat('x ~ x x ~').every(2, ${name})`)).toEqual(played(`hat('x ~ x x ~').every(2, p => p.${name}())`))
    })
})

describe('names of notes', () => {
  it.each(CHORD_ENDINGS)('has a chord that ends with %j', ending => { expect(readChord(`a${ending}`)).toBeDefined() })
  it.each(SCALES)('has the scale %s', scale => { expect(heard(`synth('0 2').scale('${scale}', 'a')`)).toBeTypeOf('string'); expect(heard(`key('a ${scale}')\nsynth('0 2')`)).toBeTypeOf('string') })
  it.each(CHORD_TYPES)('has the chord type %s', type => { expect(() => runExample(`chord('C4', '${type}')`)).not.toThrow() })
})
