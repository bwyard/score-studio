import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import { parse } from 'acorn'
import type { Expression, ModuleDeclaration, Program, Statement } from 'acorn'
import { createStage } from '@score/dsl'
import type { SongDefinition } from '@score/dsl'
import { reason } from './reason.js'

type Line = Statement | ModuleDeclaration

const isModule = ({ body }: Program): boolean => body.some(({ type }) => /^(Import|Export)/.test(type))

const lineAt = (code: string, position: number): number => code.slice(0, position).split('\n').length

const syntaxError = (code: string, error: unknown): Error => {
  const { pos } = error as { readonly pos?: number }
  const problem = reason(error).replace(/ \(\d+:\d+\)$/, '')
  return new Error(pos === undefined ? problem : `line ${String(lineAt(code, pos))}: ${problem}`)
}

const read = (code: string): Program => {
  try {
    return parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
  } catch (error) {
    throw syntaxError(code, error)
  }
}

type Edit = { readonly at: number; readonly text: string }

const wrapped = ({ start, end }: Expression, name?: string): ReadonlyArray<Edit> => [
  { at: start, text: '$add((' },
  { at: end, text: name === undefined ? '))' : `), ${JSON.stringify(name)})` },
]

/** The name a line gives, when it is written as `lead = ...`. */
const assigned = (line: Line): string | undefined => {
  if (line.type !== 'ExpressionStatement' || line.expression.type !== 'AssignmentExpression') return undefined
  const { left, operator } = line.expression
  return left.type === 'Identifier' && operator === '=' ? left.name : undefined
}

/** The lines inside a block, an `if` or a loop. Functions are left alone: what they make belongs to their caller. */
const inside = (line: Line): ReadonlyArray<Line> => {
  switch (line.type) {
    case 'BlockStatement': return line.body
    case 'IfStatement':    return [line.consequent, ...(line.alternate ? [line.alternate] : [])]
    case 'ForStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'WhileStatement': return [line.body]
    default:               return []
  }
}

/** Hand what a line makes to the stage. */
const handedOver = (line: Line): ReadonlyArray<Edit> => {
  if (line.type === 'VariableDeclaration') {
    return line.declarations.flatMap(({ id, init }) => id.type === 'Identifier' && init ? wrapped(init, id.name) : [])
  }
  if (line.type !== 'ExpressionStatement') return inside(line).flatMap(handedOver)
  const { expression } = line
  const name = assigned(line)
  return name !== undefined && expression.type === 'AssignmentExpression' ? wrapped(expression.right, name) : wrapped(expression)
}

/** Line breaks stay, so every line keeps its number. */
const editsFor = (code: string) => (line: Line): ReadonlyArray<Edit> =>
  line.type === 'FunctionDeclaration' ? [] : [{ at: line.start, text: `$line(${String(lineAt(code, line.start))});` }, ...handedOver(line)]

const withEdits = (code: string, edits: ReadonlyArray<Edit>): string => {
  const ends = [...edits.map(({ at }) => at), code.length]
  return code.slice(0, ends[0]) + edits.map(({ at, text }, i) => text + code.slice(at, ends[i + 1])).join('')
}

/**
 * Read a live song: one where every line that makes an instrument is a track.
 *
 * `lead = synth('a4 c5')` is a track called lead. No `import`, `const` or `export` is needed.
 *
 * BOUNDARY — it runs the song's code.
 *
 * @param code - The text of the file.
 * @param path - Where it is, for error messages.
 * @returns The song.
 * @throws An error that starts with the line it is about.
 *
 * @example
 * ```ts
 * readLiveSong("bpm(128)\nkick('x*4')").bpm // → 128
 * ```
 */
export const readLiveSong = (code: string, path = 'song.js'): SongDefinition => songFrom(code, read(code), path)

const songFrom = (code: string, { body }: Program, path: string): SongDefinition => {
  const { scope, add, song } = createStage()
  const names = [...new Set(body.map(assigned).filter(name => name !== undefined && !(name in scope)))]
  const place = { line: 1 }
  const given = { ...scope, $add: add, $line: (line: number) => { place.line = line } }
  const js = withEdits(code, body.flatMap(editsFor(code)))
  try {
    const run = compileFunction(`"use strict";${names.length === 0 ? '' : `let ${names.join(', ')};`}${js}`, Object.keys(given), { filename: path }) as (...values: ReadonlyArray<unknown>) => void
    run(...Object.values(given))
    return song()
  } catch (error) {
    throw new Error(`line ${String(place.line)}: ${reason(error)}`, { cause: error })
  }
}

/**
 * Read a song file, live or with imports.
 *
 * @param path - The file.
 * @param importSong - Imports a file that has `import` or `export` in it.
 * @returns What the file gives. A live song always gives a song.
 * @throws When the file has a mistake.
 */
export const readSongFile = async (path: string, importSong: () => Promise<unknown>): Promise<unknown> => {
  const code = readFileSync(path, 'utf8')
  // TypeScript only comes with imports, and the parser does not know it.
  if (/\.[cm]?ts$/.test(path)) return importSong()
  const program = read(code)
  return isModule(program) ? importSong() : songFrom(code, program, path)
}
