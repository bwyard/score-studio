import { describe, expect, it } from 'vitest'
import { chord, progression, Progression, readChord, readKey, scale, Scale } from '../src/theory.js'

describe('chord', () => {
  it('spells chords from their root, crossing octaves', () => {
    expect(chord('C4', 'major')).toEqual(['C4', 'E4', 'G4'])
    expect(chord('A3', 'minor')).toEqual(['A3', 'C4', 'E4'])
  })

  it('names the types it knows when the type is wrong', () => {
    expect(() => chord('C4', 'wide')).toThrow(/Unknown chord type/)
    expect(() => chord('H4', 'major')).toThrow(/Invalid root/)
  })
})

describe('readChord', () => {
  it.each([
    ['c', 0, [0, 4, 7]], ['Am', 9, [0, 3, 7]], ['f#m7', 6, [0, 3, 7, 10]], ['bb', 10, [0, 4, 7]], ['bbmaj7', 10, [0, 4, 7, 11]], ['edom7', 4, [0, 4, 7, 10]],
  ])('reads %s', (text, root, intervals) => { expect(readChord(text)).toEqual({ root, intervals }) })
  it.each(['c7', 'a2', 'h', 'amx', 'x', 'r', '', 'cconstructor'])('leaves %s alone', text => { expect(readChord(text)).toBeUndefined() })
})

describe('readKey', () => {
  it.each([
    ['a minor', 'minor', 'a'], ['Am', 'minor', 'A'], ['eb', 'major', 'eb'], ['f# minor pentatonic', 'minor pentatonic', 'f#'], ['bm', 'minor', 'b'],
  ])('reads %s', (text, name, root) => { expect(readKey(text)).toEqual({ name, root }) })
  it.each(['', 'h minor', 'a2 minor', 'am minor'])('refuses "%s"', text => { expect(() => readKey(text)).toThrow(/is not a key/) })
  it('names the scales when it does not know one', () => { expect(() => readKey('a wide')).toThrow(/Use one of: minor/) })
})

describe('scale', () => {
  it('spells one or more octaves', () => {
    expect(scale('major', 'C4')).toEqual(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'])
    expect(scale('minor pentatonic', 'A3', { octaves: 2 })).toHaveLength(10)
  })

  it('rejects unknown scales', () => {
    expect(() => scale('sideways', 'C4')).toThrow(/Unknown scale/)
  })

  it('has an object form', () => {
    expect(Scale('major', 'C4')).toEqual({ name: 'major', root: 'C4', notes: scale('major', 'C4') })
  })
})

describe('progression', () => {
  it('reads Roman numerals and Nashville numbers', () => {
    expect(progression(['I', 'V', 'vi', 'IV'], 'C')).toEqual(['C', 'G', 'Am', 'F'])
    expect(progression(['1', '5', '6m', '4'], 'C')).toEqual(['C', 'G', 'Am', 'F'])
    expect(progression(['i', 'VI', 'VII'], 'Am')).toEqual(['Am', 'F', 'G'])
  })

  it('adds sevenths and rejects unknown symbols', () => {
    expect(progression(['I', 'ii', 'V', 'vii°'], 'C', '7')).toEqual(['Cmaj7', 'Dm7', 'Gdom7', 'Bm7b5'])
    expect(progression(['i', 'VI', 'VII'], 'Am', '7')).toEqual(['Am7', 'Fmaj7', 'Gdom7'])
    expect(progression(['I', 'ii', 'V', 'vii°'], 'C', '7').every(name => readChord(name) !== undefined), 'text can play them').toBe(true)
    expect(() => progression(['X'], 'C')).toThrow(/Unrecognised chord symbol/)
  })

  it('has an object form', () => {
    expect(Progression(['I'], 'C')).toEqual({ chords: ['C'], key: 'C' })
  })
})
