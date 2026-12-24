import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { INSTRUMENTS } from '../src/index.js'

// The engine checks itself against the same file, so the two cannot drift apart.
it('has the levels that the engine has', () => {
  const gains: unknown = JSON.parse(readFileSync(new URL('../../../fixtures/gains.json', import.meta.url), 'utf8'))
  expect(Object.fromEntries(Object.entries(INSTRUMENTS).map(([name, { gain }]) => [name, gain]))).toEqual(gains)
})
