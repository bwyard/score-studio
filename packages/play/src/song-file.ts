import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import { parse } from 'acorn'
import type { Expression, ModuleDeclaration, Options, Program, Statement, Super, VariableDeclaration } from 'acorn'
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

const read = (code: string, options: Partial<Options> = {}): Program => {
  try {
    return parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, ...options })
  } catch (error) {
    throw syntaxError(code, error)
  }
}

// ── The names in a song ───────────────────────────────────────────────────────

const present = (...lines: ReadonlyArray<Line | null | undefined>): ReadonlyArray<ReadonlyArray<Line>> =>
  lines.flatMap(line => line ? [[line]] : [])

/** The groups of lines inside a block, an `if` or a loop. Functions are left alone: what they make belongs to their caller. */
const blocksIn = (line: Line): ReadonlyArray<ReadonlyArray<Line>> => {
  switch (line.type) {
    case 'BlockStatement':      return [line.body]
    case 'IfStatement':         return present(line.consequent, line.alternate)
    case 'TryStatement':        return present(line.block, line.handler?.body, line.finalizer)
    case 'SwitchStatement':     return line.cases.map(({ consequent }) => consequent)
    case 'FunctionDeclaration': return []
    default:                    return 'body' in line && !Array.isArray(line.body) ? present(line.body as Line) : []
  }
}

const everyLine = (line: Line): ReadonlyArray<Line> => [line, ...blocksIn(line).flat().flatMap(everyLine)]

/** The name a line gives, when it is written as `lead = ...`. */
const assigned = (line: Line): string | undefined => {
  if (line.type !== 'ExpressionStatement' || line.expression.type !== 'AssignmentExpression') return undefined
  const { left, operator } = line.expression
  return left.type === 'Identifier' && operator === '=' ? left.name : undefined
}

const declared = (line: Line): ReadonlyArray<string> =>
  line.type === 'VariableDeclaration' ? line.declarations.flatMap(({ id }) => id.type === 'Identifier' ? [id.name] : []) : []

/** Declarations of plain names. Those at the top can be changed by a later line, as `lead.vol(0.5)` does. */
const isPlain = (line: Line): line is VariableDeclaration =>
  line.type === 'VariableDeclaration' && line.declarations.every(({ id }) => id.type === 'Identifier')

/** Names that any line can give a new value. */
const variablesIn = (body: ReadonlyArray<Line>): ReadonlySet<string> => {
  const inner = new Set(body.flatMap(line => everyLine(line).slice(1)).flatMap(declared))
  const given = [...body.filter(isPlain).flatMap(declared), ...body.flatMap(everyLine).map(assigned)]
  return new Set(given.filter(name => name !== undefined && !inner.has(name)) as string[])
}

/** The variable a line starts with, as `lead` in `lead.vol(0.5).cut(400)`. */
const startOf = (expression: Expression | Super): string | undefined => {
  if (expression.type !== 'CallExpression' || expression.callee.type !== 'MemberExpression') return undefined
  const { object } = expression.callee
  return object.type === 'Identifier' ? object.name : startOf(object)
}

// ── Handing lines to the stage ────────────────────────────────────────────────

/** Replace the code from `at` to `to`. */
type Edit = { readonly at: number; readonly to?: number; readonly text: string }

const wrapped = ({ start, end }: Expression, before: string, after: string): ReadonlyArray<Edit> => [
  { at: start, text: `${before}(` },
  { at: end, text: `)${after}` },
]

const named = (value: Expression, name: string): ReadonlyArray<Edit> => wrapped(value, '$add(', `, ${JSON.stringify(name)})`)

type Song = { readonly code: string; readonly variables: ReadonlySet<string> }

const expressionEdits = ({ variables }: Song, expression: Expression): ReadonlyArray<Edit> => {
  if (expression.type === 'SequenceExpression') return expression.expressions.flatMap(part => wrapped(part, '$add(', ')'))
  const start = startOf(expression)
  return start !== undefined && variables.has(start)
    ? wrapped(expression, `${start} = $change(${start}, `, ')')
    : wrapped(expression, '$add(', ')')
}

/** At the top a declaration becomes a plain assignment. In a loop it makes a new track each time, so it has no name to share. */
const declarationEdits = ({ variables }: Song, line: VariableDeclaration): ReadonlyArray<Edit> => {
  const isShared = declared(line).length > 0 && isPlain(line) && declared(line).every(name => variables.has(name))
  const first = line.declarations[0]?.start ?? line.start
  return [
    ...(isShared ? [{ at: line.start, to: first, text: line.declarations.length === 1 ? '' : ';' }] : []),
    ...line.declarations.flatMap(({ id, init }) => {
      if (!init) return []
      return isShared && id.type === 'Identifier' ? named(init, id.name) : wrapped(init, '$add(', ')')
    }),
  ]
}

const editsFor = (song: Song) => (line: Line): ReadonlyArray<Edit> => {
  if (line.type === 'VariableDeclaration') return declarationEdits(song, line)
  if (line.type === 'ExpressionStatement') {
    const name = assigned(line)
    return name !== undefined && line.expression.type === 'AssignmentExpression'
      ? named(line.expression.right, name)
      : expressionEdits(song, line.expression)
  }
  // A single line after `if (…)` has no room for its number.
  return line.type === 'BlockStatement' || line.type === 'SwitchStatement'
    ? blocksIn(line).flat().flatMap(numbered(song))
    : blocksIn(line).flat().flatMap(editsFor(song))
}

/** Line breaks stay, so every line keeps its number. */
const numbered = (song: Song) => (line: Line): ReadonlyArray<Edit> =>
  line.type === 'FunctionDeclaration' || line.type === 'ClassDeclaration'
    ? []
    : [{ at: line.start, text: `;$line(${String(lineAt(song.code, line.start))});` }, ...editsFor(song)(line)]

const withEdits = (code: string, edits: ReadonlyArray<Edit>): string => {
  const ends = [...edits.map(({ at }) => at), code.length]
  return code.slice(0, ends[0]) + edits.map(({ at, to = at, text }, i) => text + code.slice(to, ends[i + 1])).join('')
}

// ── Running it ────────────────────────────────────────────────────────────────

type Run = (...values: ReadonlyArray<unknown>) => void

const compile = (js: string, names: ReadonlyArray<string>, path: string): Run => {
  try {
    return compileFunction(js, [...names], { filename: path }) as Run
  } catch (error) {
    const line = /:(\d+)\n/.exec((error as Error).stack ?? '')?.[1]
    throw new Error(`${line === undefined ? '' : `line ${line}: `}${reason(error)}`, { cause: error })
  }
}

const songFrom = (code: string, path: string): SongDefinition => {
  // The song is read in one go, so it cannot wait for anything.
  const { body } = read(code, { allowAwaitOutsideFunction: false })
  const { scope, add, change, song } = createStage()
  const variables = variablesIn(body)
  const missing = [...variables].filter(name => !(name in scope))
  const place = { line: 1 }
  const given = { ...scope, $add: add, $change: change, $line: (line: number) => { place.line = line } }
  const js = withEdits(code.replace(/^#!.*/, comment => ' '.repeat(comment.length)), body.flatMap(numbered({ code, variables })))
  const run = compile(`"use strict";${missing.length === 0 ? '' : `let ${missing.join(', ')};`}{${js}\n}`, Object.keys(given), path)
  try {
    run(...Object.values(given))
  } catch (error) {
    throw new Error(`line ${String(place.line)}: ${reason(error)}`, { cause: error })
  }
  return song()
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
export const readLiveSong = (code: string, path = 'song.js'): SongDefinition => songFrom(code, path)

/**
 * Read a song file, live or with imports.
 *
 * @param path - The file.
 * @param importSong - Imports a file that has `import` or `export` in it.
 * @returns What the file gives. A live song always gives a song.
 * @throws When the file has a mistake.
 */
export const readSongFile = async (path: string, importSong: () => Promise<unknown>): Promise<unknown> => {
  // TypeScript only comes with imports, and the parser does not know it.
  if (/\.[cm]?ts$/.test(path)) return importSong()
  const code = readFileSync(path, 'utf8')
  return isModule(read(code)) ? importSong() : songFrom(code, path)
}
