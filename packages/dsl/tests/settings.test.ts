import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { generateSettings, outputPath } from '../../../tools/generate-settings.mjs'

it('has the settings of the engine', () => {
  expect(readFileSync(outputPath, 'utf8').replaceAll('\r\n', '\n')).toBe(generateSettings())
})
