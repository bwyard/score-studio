// Writes the TypeScript types of everything in schema/.
// The Rust types come from the same files at compile time (crates/score-plan and apps/studio/src-tauri).
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { compile } from 'json-schema-to-typescript'

const inRepo = path => fileURLToPath(new URL(`../${path}`, import.meta.url))

const mostTracks = schema => `
/** The most tracks one bar can hold. */
export const MOST_TRACKS = ${schema.properties.tracks.maxItems}
`

/** Each schema, the name of its main type, the constant it becomes and the file with its TypeScript. */
export const SCHEMAS = [
  { schema: 'schema/bar-plan.schema.json', name: 'BarPlan', constant: 'barPlanSchema', output: 'packages/bar-plan/src/generated.ts', more: mostTracks },
  { schema: 'schema/song-room.schema.json', name: 'RoomMessage', constant: 'songRoomSchema', output: 'packages/studio/src/generated/song-room.ts' },
  { schema: 'schema/studio-engine.schema.json', name: 'StudioEngine', constant: 'studioEngineSchema', output: 'packages/studio/src/generated/studio-engine.ts' },
]

export const generateTypes = async ({ schema: path, name, constant, more = () => '' }) => {
  const schema = JSON.parse(readFileSync(inRepo(path), 'utf8'))
  const source = await compile(structuredClone(schema), name, {
    bannerComment: `// Generated from ${path} by \`pnpm generate\`. Do not edit.`,
    ignoreMinAndMaxItems: true,
    format: false,
  })
  return `${source
    .replace(/\n?.*via the `definition`[^\n]*\n[^\n]*"[^\n]*"\.?/g, '')
    .replace(/\/\*\*\n \* @maxItems \d+\n \*\/\n/g, '')
    .replace(/\n \* ?\n \* @(min|max)Items \d+/g, '')
    .replace(/export interface (\w+) \{/g, 'export type $1 = {')
    .replace(/^(\w+\??: )(\w+)\[\]/gm, '$1ReadonlyArray<$2>')
    .replace(/^(\w+\??: |\[k: string\])/gm, '  readonly $1')
    .trimEnd()}
${more(schema)}
/** The schema itself, to check values against. */
export const ${constant}: object = ${JSON.stringify(schema, null, 2)}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await Promise.all(SCHEMAS.map(async one => { writeFileSync(inRepo(one.output), await generateTypes(one)) }))
}
