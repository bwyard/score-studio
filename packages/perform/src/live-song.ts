import type { Expression, ModuleDeclaration, Statement, Super, VariableDeclaration } from 'acorn'
import { createStage } from '@score/dsl'
import type { SongDefinition } from '@score/dsl'
import { lineAt, readCode } from './code.js'
import { reason } from './reason.js'

type Line = Statement | ModuleDeclaration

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

/** The code of a song as a function. It takes the values of the names, in the same order. */
export type Run = (...values: ReadonlyArray<unknown>) => void

/** A live song, ready to be made into a function by whatever runs the code. */
export type LiveScript = {
  /** The body of the function. Every line keeps its number. */
  readonly js: string
  /** The names of its parameters. */
  readonly names: ReadonlyArray<string>
  /**
   * Run it once, and take the song it makes.
   *
   * @param run - The function made from the code and the names.
   * @returns The song.
   * @throws An error that starts with the line it is about.
   */
  readonly play: (run: Run) => SongDefinition
}

/**
 * Read a live song: one where every line that makes an instrument is a track.
 *
 * It does not run anything. A command line and a window have different ways to run code, and both use this.
 *
 * @param code - The text of the song.
 * @returns The script to run.
 * @throws An error that starts with the line it is about.
 */
export const liveScript = (code: string): LiveScript => {
  // The song is read in one go, so it cannot wait for anything.
  const { body } = readCode(code, { allowAwaitOutsideFunction: false })
  const { scope, add, change, song } = createStage()
  const variables = variablesIn(body)
  const missing = [...variables].filter(name => !(name in scope))
  const place = { line: 1 }
  const given = { ...scope, $add: add, $change: change, $line: (line: number) => { place.line = line } }
  const js = withEdits(code.replace(/^#!.*/, comment => ' '.repeat(comment.length)), body.flatMap(numbered({ code, variables })))
  return {
    js: `"use strict";${missing.length === 0 ? '' : `let ${missing.join(', ')};`}{${js}\n}`,
    names: Object.keys(given),
    play: run => {
      try {
        run(...Object.values(given))
      } catch (error) {
        throw new Error(`line ${String(place.line)}: ${reason(error)}`, { cause: error })
      }
      return song()
    },
  }
}
