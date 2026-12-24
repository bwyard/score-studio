import { describe, expect, it } from 'vitest'
import { readOptions, readSeed } from '../src/options.js'

describe('readOptions', () => {
  it.each([
    [['song.js'], { file: 'song.js', bars: Infinity }],
    [['song.js', '8'], { file: 'song.js', bars: 8 }],
    [['song.js', '--seed', '42'], { file: 'song.js', bars: Infinity, seed: 42 }],
    [['song.js', '--ahead', '40'], { file: 'song.js', bars: Infinity, ahead: 40 }],
    [['--seed', 'new', 'song.js', '1'], { file: 'song.js', bars: 1, seed: 'new' }],
  ])('reads %j', (args, options) => {
    expect(readOptions(args)).toEqual(options)
  })

  it.each([
    [[]], [['song.js', '0']], [['song.js', '1.5']], [['song.js', 'many']], [['song.js', '1', '2']],
    [['song.js', '--seed']], [['song.js', '--seed', 'banana']], [['song.js', '--loud']], [['song.js', '--ahead', '5']], [['song.js', '--ahead', '2000']], [['song.js', '--ahead', 'soon']],
  ])('refuses %j', args => {
    expect(readOptions(args)).toBeUndefined()
  })
})

it('reads only seeds that can be played', () => {
  expect(['0', '7', 'new', '-1', '1.5', '', '99999999999999999999'].map(readSeed))
    .toEqual([0, 7, 'new', undefined, undefined, undefined, undefined])
})
