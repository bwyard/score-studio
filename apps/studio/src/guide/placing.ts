import { completionsAt, entryOf } from '@score/reference'
import { around, readCode } from '../editor/code.js'
import type { Piece, Tree } from '../editor/code.js'
import type { Insertion, Range } from '../editor/help.js'

/** Where something goes, and what is written there. */
export type Placed = { readonly place: Range; readonly insertion: Insertion }

type Code = { readonly text: string; readonly tree: Tree; readonly at: number }

const COMMENTS = new Set(['LineComment', 'BlockComment'])
const TEXTS = new Set(['String', 'TemplateString', 'RegExp'])
/** What can have one more thing in it. */
const OPEN = new Set(['Script', 'Block', 'ArgList', 'ArrayExpression', 'AssignmentExpression', 'VariableDeclaration', 'ArrowFunction', 'ParenthesizedExpression'])

const lineOf = ({ text, at }: Code): Range => {
  const end = text.indexOf('\n', at)
  return { from: text.lastIndexOf('\n', at - 1) + 1, to: end < 0 ? text.length : end }
}

/** A comment goes on until its last character, and the end of a line belongs to it. */
const isInComment = ({ tree, at }: Code): boolean =>
  around(tree.resolveInner(at, -1), ({ name, from, to }) => COMMENTS.has(name) && from < at && (at < to || name === 'LineComment')) !== undefined

// ── A command goes behind a sound ─────────────────────────────────────────────

const rootOf = (piece: Piece): Piece =>
  piece.firstChild !== null && ['CallExpression', 'MemberExpression'].includes(piece.name) ? rootOf(piece.firstChild) : piece

const isNamed = ({ name, parent, from }: Piece): boolean =>
  name === 'VariableName' && !(parent?.firstChild?.from === from && ['CallExpression', 'AssignmentExpression'].includes(parent.name))

/** Whether it gives a sound, so that a command can follow it. `mute('kick')` and `lfo(1)` do not. */
const isSound = (text: string) => (piece: Piece): boolean => {
  if (piece.name !== 'CallExpression' && !isNamed(piece)) return false
  const root = rootOf(piece)
  const kind = root.parent?.name === 'CallExpression' ? entryOf(text.slice(root.from, root.to))?.kind ?? 'instrument' : 'instrument'
  return kind === 'instrument' && completionsAt(`${text.slice(0, piece.to)}.`, piece.to + 1).some(one => one.kind === 'command')
}

/** The next line belongs to the one before it when it stands further in. */
const GOES_ON = /^(?:[ \t]*|\s*\n[ \t]+)[\w$]/

/** The start of a command, as in `.vo|`. */
const startedCommand = ({ parent, lastChild }: Piece, at: number): Range | undefined => {
  if (lastChild?.name !== 'PropertyName' || parent?.name === 'CallExpression') return undefined
  return lastChild.from < at && at <= lastChild.to ? { from: lastChild.from - 1, to: lastChild.to } : undefined
}

/** A dot, or the start of a command, that waits for the rest. The command takes its place. */
const unfinished = ({ text, tree, at }: Code): Range | undefined => {
  const member = around(tree.resolveInner(at, -1), ({ name }) => name === 'MemberExpression')
  const object = member?.firstChild ?? undefined
  if (member === undefined || object === undefined || !isSound(text)(object)) return undefined
  return text[at - 1] === '.' && !GOES_ON.test(text.slice(at)) ? { from: at - 1, to: at } : startedCommand(member, at)
}

const soundOnLine = (code: Code): Piece | undefined => {
  const { from, to } = lineOf(code)
  const found: Piece[] = []
  const isThere = isSound(code.text)
  code.tree.iterate({
    from, to,
    enter: ({ node }) => {
      if (node.to > to || !isThere(node)) return true
      found.push(node)
      return false
    },
  })
  return found.findLast(piece => piece.to <= code.at) ?? found[0]
}

const behindSound = (code: Code): Range | undefined => {
  const { text, tree, at } = code
  const isThere = isSound(text)
  const here = isInComment(code) ? undefined : unfinished(code) ?? around(tree.resolveInner(at, -1), isThere) ?? around(tree.resolveInner(at, 1), isThere)
  const end = (here ?? soundOnLine(code))?.to
  if (end === undefined) return undefined
  return here !== undefined && !('name' in here) ? here : { from: end, to: end }
}

// ── A word goes where one can stand ───────────────────────────────────────────

const mistakesIn = (tree: Tree): number => {
  const found: number[] = []
  tree.iterate({ enter: ({ type, from }) => { if (type.isError) found.push(from) } })
  return found.length
}

const isInText = ({ tree, at }: Code): boolean =>
  around(tree.resolveInner(at), ({ name, from, to }) => TEXTS.has(name) && from < at && at < to) !== undefined

const isFree = (code: Code, { text: word, isLine }: Insertion): boolean => {
  const { text, tree, at } = code
  const { from, to } = lineOf(code)
  const isInWord = /^\.|[\w$]/.test(text.slice(Math.max(0, at - 1), at + 1))
  if (isInWord || isInComment(code) || isInText(code) || (isLine === true && text.slice(from, to).trim() !== '')) return false
  return OPEN.has(tree.resolveInner(at).name) && mistakesIn(readCode(text.slice(0, at) + word + text.slice(at))) <= mistakesIn(tree)
}

/** The end of the line on which everything that is on this line is over. */
const endOfAll = (code: Code): number => {
  const { from, to } = lineOf(code)
  const all: number[] = [to]
  code.tree.iterate({ from, to, enter: ({ node }) => {
    if (node.name === 'Script') return true
    all.push(node.to)
    return false
  } })
  const end = Math.max(...all)
  return end === to ? to : endOfAll({ ...code, at: end })
}

/**
 * Find the place for something from the guide, so that the song can still be read.
 *
 * A command goes behind the sound that the cursor is in, or else the one on its line. Anything else goes to the cursor
 * when it can stand there, and on a line of its own when it cannot.
 *
 * @param text - The text of the song.
 * @param at - The cursor.
 * @param insertion - What to write.
 * @returns The place and what to write there, or `undefined` for a command on a line without a sound.
 */
export const placeFor = (text: string, at: number, insertion: Insertion): Placed | undefined => {
  const code: Code = { text, tree: readCode(text), at }
  if (insertion.text.startsWith('.')) {
    const place = behindSound(code)
    return place === undefined ? undefined : { place, insertion }
  }
  if (isFree(code, insertion)) return { place: { from: at, to: at }, insertion }
  const end = endOfAll(code)
  const { text: word, cursor = word.length } = insertion
  return { place: { from: end, to: end }, insertion: { ...insertion, text: `\n${word}`, cursor: cursor + 1 } }
}
