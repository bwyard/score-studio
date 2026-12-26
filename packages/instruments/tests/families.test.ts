import { expect, it } from 'vitest'
import { FAMILIES, familyOf, INSTRUMENTS } from '../src/index.js'

it('has a family for every instrument, and an instrument for every family', () => {
  expect(new Set(Object.values(INSTRUMENTS).map(({ family }) => family))).toEqual(new Set(FAMILIES))
})

it('knows a family by the name of the instrument', () => {
  expect(['kick909', 'clap909', 'ride', 'bass-303', 'supersaw', 'pad', 'sample', 'sax'].map(familyOf)).toEqual(FAMILIES)
  expect(familyOf('kazoo')).toBe('other')
  expect(familyOf('constructor')).toBe('other')
})
