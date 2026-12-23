// Writes the TypeScript BarPlan types from schema/bar-plan.schema.json.
// The Rust types come from the same file at compile time (crates/score-plan).
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { compile } from 'json-schema-to-typescript'

const schemaPath = fileURLToPath(new URL('../schema/bar-plan.schema.json', import.meta.url))
export const outputPath = fileURLToPath(new URL('../packages/bar-plan/src/generated.ts', import.meta.url))

export const generateTypes = async () => {
  const source = await compile(JSON.parse(readFileSync(schemaPath, 'utf8')), 'BarPlan', {
    bannerComment: '// Generated from schema/bar-plan.schema.json by `pnpm generate`. Do not edit.',
    format: false,
  })
  return `${source
    .replace(/\n?.*via the `definition`[^\n]*\n[^\n]*"[^\n]*"\.?/g, '')
    .replace(/export interface (\w+) \{/g, 'export type $1 = {')
    .replace(/^(\w+\??: )(\w+)\[\]/gm, '$1ReadonlyArray<$2>')
    .replace(/^(\w+\??: |\[k: string\])/gm, '  readonly $1')
    .trimEnd()}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(outputPath, await generateTypes())
