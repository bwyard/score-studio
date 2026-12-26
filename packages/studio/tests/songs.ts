import { readdirSync, readFileSync } from 'node:fs'
import { readComments, runExample } from '../../../tools/generate-docs.mjs'
import { SHELF } from '../src/room/shelf.js'

/** A song to compare: what it is for, and its text. */
export type SongCase = { readonly name: string; readonly code: string }

const examples = new URL('../../../examples/', import.meta.url)

/** The songs that come with Score. */
export const exampleSongs: ReadonlyArray<SongCase> = readdirSync(examples).filter(file => file.endsWith('.js'))
  .map(name => ({ name, code: readFileSync(new URL(name, examples), 'utf8') }))

const comments = readComments()

/** Every command of a live song, as its documentation writes it. */
export const commandSongs: ReadonlyArray<SongCase> = comments.groups.flatMap(({ methods }) => methods)
  .flatMap(({ name, examples: codes }) => codes.map(code => ({ name: `${name}: ${code}`, code })))

const isPart = (value: unknown): boolean => (value as { readonly _type?: unknown } | undefined)?._type === 'ChainablePart'

const importsFor = (code: string): string => Object.entries(SHELF).map(([from, given]) => {
  const used = Object.keys(given).filter(name => new RegExp(`\\b${name}\\b`).test(code))
  return used.length === 0 ? '' : `import { ${used.join(', ')} } from '${from}'\n`
}).join('')

const songWith = (code: string): string => {
  const song = `export default Song({ bpm: 120, seed: 1, tracks: [\n  ${code.trim()},\n] })\n`
  return `${importsFor(song)}\n${song}`
}

const givesPart = (code: string): boolean => {
  try {
    return !/\n|\/\//.test(code.trim()) && runExample(code).some(isPart)
  } catch {
    return false
  }
}

/** Every function whose documentation makes a part, in a song with imports. */
export const functionSongs: ReadonlyArray<SongCase> = comments.functions.flatMap(({ name, examples: codes }) =>
  codes.filter(givesPart).map(code => ({ name: `${name}: ${code}`, code: songWith(code) })))

/** Every name a song can import, over several lines, each checked to be there. */
export const importSongs: ReadonlyArray<SongCase> = Object.entries(SHELF).map(([from, given]) => ({
  name: `everything in ${from}`,
  code: `import {\n  ${Object.keys(given).map(name => `${name} as its_${name}`).join(',\n  ')},\n} from '${from}'
import * as whole from '${from}'
import {
  Kick,
  Song,
} from '@score/dsl'

const all = { ${Object.keys(given).map(name => `${name}: its_${name}`).join(', ')} }
Object.entries(all).forEach(([name, value]) => {
  if (value === undefined || value !== whole[name]) throw new Error(name + ' is not there')
})
export default Song({ bpm: 120, seed: 1, tracks: [Kick(Object.keys(all).length > 0 ? 4 : 1)] })
`,
}))

export const everySong: ReadonlyArray<SongCase> = [...exampleSongs, ...commandSongs, ...functionSongs, ...importSongs]
