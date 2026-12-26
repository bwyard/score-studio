import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { generateReference, outputPath } from '../../../tools/generate-reference.mjs'

it('says the same as the comments in the code', () => {
  expect(readFileSync(outputPath, 'utf8').replaceAll('\r\n', '\n') === generateReference(), 'run pnpm generate').toBe(true)
}, 120_000)
