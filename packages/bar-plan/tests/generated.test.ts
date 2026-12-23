import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { generateTypes, outputPath } from '../../../tools/generate-types.mjs'
import schema from '../../../schema/bar-plan.schema.json'
import { BAR_PLAN_VERSION } from '../src/index.js'

it('has TypeScript types that match the schema', async () => {
  expect(readFileSync(outputPath, 'utf8').replaceAll('\r\n', '\n')).toBe(await generateTypes())
})

it('writes the version the schema accepts', () => {
  expect(BAR_PLAN_VERSION).toBe(schema.properties.version.maximum)
})
