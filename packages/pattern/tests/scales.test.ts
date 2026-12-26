import { describe, it, expect } from 'vitest'
import tables from '../../../fixtures/theory.json'
import { scaleNotes, chordNotes } from '../src/scales.js'

describe('scaleNotes', () => {
  it('scaleNotes("Am", 3, 1) returns 7 notes', () => {
    expect(scaleNotes('Am', 3, 1)).toHaveLength(7)
  })

  it('scaleNotes("C", 4, 1) returns C major scale', () => {
    expect(scaleNotes('C', 4, 1)).toEqual(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'])
  })

  it('scaleNotes("Am", 3, 1) starts on A3', () => {
    const notes = scaleNotes('Am', 3, 1)
    expect(notes[0]).toBe('A3')
  })

  it('scaleNotes returns correct count for 2 octaves', () => {
    expect(scaleNotes('C', 3, 2)).toHaveLength(14)
  })

  it('scaleNotes minor scale has correct intervals', () => {
    // A minor: A B C D E F G
    expect(scaleNotes('Am', 3, 1)).toEqual(['A3', 'B3', 'C4', 'D4', 'E4', 'F4', 'G4'])
  })
})

describe('chordNotes', () => {
  it('chordNotes("Am", 3) returns [A3, C4, E4]', () => {
    expect(chordNotes('Am', 3)).toEqual(['A3', 'C4', 'E4'])
  })

  it('chordNotes("C", 4) returns [C4, E4, G4]', () => {
    expect(chordNotes('C', 4)).toEqual(['C4', 'E4', 'G4'])
  })

  it('chordNotes always returns 3 notes', () => {
    expect(chordNotes('Dm', 3)).toHaveLength(3)
    expect(chordNotes('G', 4)).toHaveLength(3)
  })

  it('chordNotes("Dm", 3) returns correct minor triad', () => {
    // D minor: D F A
    expect(chordNotes('Dm', 3)).toEqual(['D3', 'F3', 'A3'])
  })
})

it('starts on the B below for Cb and on the C above for B#', () => {
  expect([scaleNotes('Cb', 4)[0], chordNotes('Cb', 4)[0], scaleNotes('B#', 4)[0], chordNotes('B#', 4)[0]]).toEqual(['B3', 'B3', 'C5', 'C5'])
})

describe('every root', () => {
  const sharps = tables.notes.map((name, place) => [name, place] as const)
  const flats = [['Db', 1], ['Eb', 3], ['Gb', 6], ['Ab', 8], ['Bb', 10], ['Cb', 11], ['Fb', 4], ['E#', 5], ['B#', 0]] as const
  const placeOf = (note: string) => ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].indexOf(note.replace(/\d+$/, ''))
  const stepsOf = (name: string) => tables.scales.find(one => one.name === name)?.steps ?? []

  it.each([...sharps, ...flats])('%s has the scales of the engine and the right chords', (root, place) => {
    const from = (steps: ReadonlyArray<number>) => steps.map(step => (place + step) % 12)
    expect(scaleNotes(root).map(placeOf)).toEqual(from(stepsOf('major')))
    expect(scaleNotes(`${root}m`).map(placeOf)).toEqual(from(stepsOf('natural minor')))
    expect(chordNotes(root).map(placeOf)).toEqual(from([0, 4, 7]))
    expect(chordNotes(`${root}m`).map(placeOf)).toEqual(from([0, 3, 7]))
  })
})
