import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { generateTheory, outputPath } from '../../../tools/generate-theory.mjs'
import tables from '../../../fixtures/theory.json'
import { chord, CHORD_TYPES, pitchClasses, readChord, readKey, scale, SCALE_NAMES } from '../src/theory.js'
import { noteHz } from '../src/notes.js'

const stepsOf = (name: string) => tables.chords.find(one => one.name === name)?.steps

const keyOf = (text: string) => {
  try {
    const { name, root } = readKey(text)
    return pitchClasses(name, root)
  } catch {
    return undefined
  }
}

const inKey = (root: number, name: string) =>
  tables.scales.find(one => one.name === name)?.steps.map(step => (root + step) % 12)

describe('the notes, scales and chords of the engine', () => {
  it('are the ones in the generated file', () => {
    expect(readFileSync(outputPath, 'utf8').replaceAll('\r\n', '\n')).toBe(generateTheory())
  })

  it('all have their name in the language', () => {
    expect([...SCALE_NAMES].sort()).toEqual(tables.scales.flatMap(one => [one.name, ...one.aliases]).sort())
    expect(CHORD_TYPES).toEqual(tables.chords.map(one => one.name))
  })

  it.each(tables.read.chords)('reads the chord "$text" as the engine does', ({ text, root, name }) => {
    expect(readChord(text)).toEqual(name === null ? undefined : { root, intervals: stepsOf(name) })
  })

  it.each(tables.read.keys)('reads the key "$text" as the engine does', ({ text, root, name }) => {
    expect(keyOf(text)).toEqual(name === null ? undefined : inKey(root, name))
  })
})

it.each(['Cb', 'B#', 'C', 'B', 'Bb', 'D#'])('starts chords and scales on the same %s as a note', root => {
  const note = noteHz(`${root}4`)
  expect(noteHz(chord(`${root}4`, 'major')[0] ?? '')).toBe(note)
  expect(noteHz(scale('major', `${root}4`)[0] ?? '')).toBe(note)
  expect(noteHz(scale('major', root)[0] ?? '')).toBe(note)
})

it('does not take what every object has for a chord', () => {
  expect(() => chord('C4', 'constructor')).toThrow(/Unknown chord type/)
})
