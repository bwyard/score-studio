import type { Control } from '@score/edits'
import { describe, expect, it } from 'vitest'
import { amountOf, turnedTo, valueNow } from '../src/amount.js'

const control = (more: Partial<Control>): Control =>
  ({ command: 'cut', about: 'How open it is.', least: 20, most: 20_000, unit: 'Hz', reading: { is: 'usual', value: undefined }, ...more }) as Control

const written = (value: number, unit?: string): string => amountOf(control({ unit, reading: { is: 'written', value, at: { from: 0, to: 1 } } } as Partial<Control>))

describe('the number of a control', () => {
  it.each([
    [800, 'Hz', '800 Hz'], [1000, 'Hz', '1 kHz'], [12_345, 'Hz', '12.3 kHz'], [-2000, 'Hz', '-2 kHz'],
    [0.005, 's', '5 ms'], [0.35, 's', '350 ms'], [1, 's', '1 s'], [2.5, 's', '2.5 s'],
    [7, 'semitones', '+7 st'], [0, 'semitones', '0 st'], [-12, 'semitones', '-12 st'],
    [0.85, undefined, '0.85'], [1 / 3, undefined, '0.333'],
  ])('%d %s is short', (value, unit, wanted) => {
    expect(written(value, unit)).toBe(wanted)
  })

  it('says so when nothing gives a number, and when the code moves it', () => {
    expect(amountOf(control({}))).toBe('–')
    expect(amountOf(control({ reading: { is: 'code', at: { from: 0, to: 1 } } }))).toBe('in code')
  })
})

describe('where a control stands', () => {
  it('is open for a filter that nobody set, and at the least for the others', () => {
    expect([turnedTo(control({})), valueNow(control({}))]).toEqual([1, 20_000])
    const other = control({ command: 'res', least: 0, most: 30 })
    expect([turnedTo(other), valueNow(other)]).toEqual([0, 0])
  })

  it('is at its number when it has one', () => {
    const set = control({ reading: { is: 'usual', value: 20_000 } } as Partial<Control>)
    expect([turnedTo(set), valueNow(set)]).toEqual([1, 20_000])
    expect(turnedTo(control({ reading: { is: 'usual', value: 20 } } as Partial<Control>))).toBe(0)
  })
})
