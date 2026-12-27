import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { generateTypes, SCHEMAS } from '../../../tools/generate-types.mjs'
import schema from '../../../schema/bar-plan.schema.json'
import { BAR_PLAN_VERSION } from '../src/index.js'

it.each(SCHEMAS)('has TypeScript types that match $schema', async file => {
  const stored = readFileSync(new URL(`../../../${file.output}`, import.meta.url), 'utf8')
  expect(stored.replaceAll('\r\n', '\n')).toBe(await generateTypes(file))
})

it('writes the version the schema accepts', () => {
  expect(BAR_PLAN_VERSION).toBe(schema.properties.version.maximum)
})
