import { readCode } from '@score/perform'
import type { Expression, Node, Program } from 'acorn'
import type { Place } from '../generated/song-room.js'

/** A list that is written out in full, with the place of each step. */
type WrittenList = { readonly values: string; readonly steps: ReadonlyArray<Place> }

/** Where the parts of a song are in its code. */
export type CodePlaces = {
  /**
   * Find a text.
   *
   * @param text - What is between the quotes.
   * @param track - The track that plays it. When its own line has the text, only that one counts.
   * @returns The first character of each place that has it.
   */
  readonly textAt: (text: string, track: string) => ReadonlyArray<number>
  /** Find a step of a list. More than one place when the same list is written more than once. */
  readonly stepAt: (list: ReadonlyArray<unknown>, step: number, track: string) => ReadonlyArray<Place>
  /** Find the name of a track. */
  readonly nameAt: (track: string) => Place | undefined
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as { readonly type?: unknown }).type === 'string'

const childrenOf = (node: Node): ReadonlyArray<Node> => Object.values(node).flat().filter(isNode)

const everyNode = (node: Node): ReadonlyArray<Node> => [node, ...childrenOf(node).flatMap(everyNode)]

const placeOf = ({ start, end }: Node): Place => ({ from: start, to: end })

const isWithin = (outer: Place | undefined, { from, to }: Place): boolean => outer !== undefined && from >= outer.from && to <= outer.to

type WrittenText = { readonly text: string; readonly place: Place }

/** The characters between the quotes. With an escape in it they are not those of the text, so then nothing can be pointed at. */
const textsIn = (code: string, nodes: ReadonlyArray<Node>): ReadonlyArray<WrittenText> => nodes.flatMap(node => {
  const isText = (node.type === 'Literal' && typeof (node as Node & { readonly value?: unknown }).value === 'string') || node.type === 'TemplateLiteral'
  const text = code.slice(node.start + 1, node.end - 1)
  return isText && !/\\|\$\{/.test(text) ? [{ text, place: { from: node.start + 1, to: node.end - 1 } }] : []
})

const literalOf = (node: Node): unknown => (node as Node & { readonly value?: unknown }).value

const listsIn = (nodes: ReadonlyArray<Node>): ReadonlyArray<WrittenList> => nodes.flatMap(node => {
  if (node.type !== 'ArrayExpression') return []
  const elements = childrenOf(node)
  return elements.length > 0 && elements.every(({ type }) => type === 'Literal')
    ? [{ values: JSON.stringify(elements.map(literalOf)), steps: elements.map(placeOf) }]
    : []
})

// ── The names of tracks ───────────────────────────────────────────────────────

/** A name in the code, and the whole line it belongs to. */
type Named = { readonly name: string; readonly place: Place; readonly line: Place }

/** What a chain of commands starts with, as `kick` in `kick('x*4').vol(.5)`. */
const startOf = (node: Node): Node => {
  const { type, callee, object } = node as Node & { readonly callee?: Node; readonly object?: Node }
  if (type === 'CallExpression' && callee) return startOf(callee)
  return type === 'MemberExpression' && object ? startOf(object) : node
}

const nameOf = (code: string, node: Node): string => node.type === 'Identifier' ? code.slice(node.start, node.end) : ''

const CONTAINERS = new Set(['BlockStatement', 'IfStatement', 'ForStatement', 'ForOfStatement', 'ForInStatement', 'WhileStatement', 'TryStatement', 'CatchClause'])
const statementsIn = (node: Node): ReadonlyArray<Node> =>
  childrenOf(node).flatMap(child => CONTAINERS.has(child.type) ? statementsIn(child) : [child])

/** Every line of a live song that can be a track: `lead = synth(…)`, `const lead = …` or just `kick(…)`. */
const liveNames = (code: string, program: Program): ReadonlyArray<Named> => statementsIn(program).flatMap(statement => {
  const line = placeOf(statement)
  const named = (node: Node): Named => ({ name: nameOf(code, node), place: placeOf(node), line })
  if (statement.type === 'VariableDeclaration') return childrenOf(statement).map(({ id }: Node & { readonly id?: Node }) => named(id ?? statement))
  const { expression } = statement as Node & { readonly expression?: Node & { readonly left?: Node } }
  if (expression === undefined) return []
  return [named(expression.type === 'AssignmentExpression' && expression.left ? expression.left : startOf(expression))]
})

/** In a live song a track has the name on its line, and a number when there are more. */
const placesOfLive = (code: string, program: Program): ((track: string) => Named | undefined) => {
  const names = liveNames(code, program)
  return track => {
    const [, label = '', number = '1'] = /^(.*)-(\d+)$/.exec(track) ?? []
    const same = names.filter(({ name }) => name === label)
    return same[Number(number) - 1] ?? same.at(-1)
  }
}

/** The list of tracks that `Song()` gets, by `tracks:` or as its second value. */
const listOfTracks = (nodes: ReadonlyArray<Node>): ReadonlyArray<Node> => {
  const isTracks = (node: Node): boolean => node.type === 'Property' && 'name' in (node as unknown as { readonly key: object }).key
    && (node as unknown as { readonly key: { readonly name: string } }).key.name === 'tracks'
  const property = nodes.find(isTracks) as (Node & { readonly value: Expression }) | undefined
  return property === undefined ? [] : childrenOf(property.value)
}

const declarationsIn = (code: string, nodes: ReadonlyArray<Node>): ReadonlyMap<string, Named> => new Map(nodes.flatMap(node => {
  const { id } = node as Node & { readonly id?: Node }
  return node.type === 'VariableDeclarator' && id ? [[nameOf(code, id), { name: nameOf(code, id), place: placeOf(id), line: placeOf(node) }] as const] : []
}))

/** A song with imports lists its tracks, so the first track is the first in that list. */
const placesOfModule = (code: string, nodes: ReadonlyArray<Node>, order: ReadonlyArray<string>): ((track: string) => Named | undefined) => {
  const declarations = declarationsIn(code, nodes)
  const tracks = listOfTracks(nodes).map((node): Named =>
    declarations.get(nameOf(code, node)) ?? { name: '', place: placeOf(startOf(node)), line: placeOf(node) })
  return track => tracks[order.indexOf(track)]
}

/**
 * Find where everything is in the code of a song, to show what sounds.
 *
 * @param code - The text of the song.
 * @param isModule - Whether it imports what it uses.
 * @param order - The tracks of the song, in the order it lists them.
 * @returns The places.
 */
export const findPlaces = (code: string, isModule: boolean, order: ReadonlyArray<string>): CodePlaces => {
  const program = readCode(code, isModule ? {} : { allowAwaitOutsideFunction: false })
  const nodes = everyNode(program)
  const [texts, lists] = [textsIn(code, nodes), listsIn(nodes)]
  const named = isModule ? placesOfModule(code, nodes, order) : placesOfLive(code, program)
  const own = <T>(track: string, all: ReadonlyArray<T>, placeIn: (one: T) => Place | undefined): ReadonlyArray<T> => {
    const line = named(track)?.line
    const inLine = all.filter(one => { const place = placeIn(one); return place !== undefined && isWithin(line, place) })
    return inLine.length > 0 ? inLine : all
  }
  return {
    textAt: (text, track) => own(track, texts.filter(one => one.text === text), ({ place }) => place).map(({ place }) => place.from),
    stepAt: (list, step, track) => {
      const values = JSON.stringify(list)
      return own(track, lists.filter(one => one.values === values), ({ steps }) => steps[0]).flatMap(({ steps }) => steps[step] ?? [])
    },
    nameAt: track => named(track)?.place,
  }
}
