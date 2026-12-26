import { expect, it } from 'vitest'
import { readSeed } from '../src/seed.js'

it('reads only seeds that can be played', () => {
  expect(['0', '7', 'new', '-1', '1.5', '', '99999999999999999999'].map(readSeed))
    .toEqual([0, 7, 'new', undefined, undefined, undefined, undefined])
})
