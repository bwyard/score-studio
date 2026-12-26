// What the examples use: how often each name, and which values.
import { readdirSync, readFileSync } from 'node:fs'
import ts from 'typescript'
import { inRepo } from '../generate-docs.mjs'

const codeIn = page => [...readFileSync(inRepo(page), 'utf8').matchAll(/```js\n([\s\S]*?)```/g)].map(([, code]) => code)

const literalIn = node => {
  if (ts.isStringLiteral(node) && node.text.length <= 32) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  return ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand) ? -Number(node.operand.text) : undefined
}

const nodesIn = node => [node, ...node.getChildren().flatMap(nodesIn)]

export const countOf = all => all.reduce((counts, one) => counts.set(one, (counts.get(one) ?? 0) + 1), new Map())
const MOST_SEEN = 6

const isLiveCode = code => !/^import |\b[A-Z]\w+\(/m.test(code)

/** A name that is called or given, so no option, no declaration and no parameter. */
const isUsed = ({ parent, ...node }, name) => {
  if (ts.isCallExpression(parent)) return true
  if (ts.isPropertyAccessExpression(parent)) return parent.expression.getText() === name
  return ts.isImportSpecifier(parent) || (ts.isPropertyAssignment(parent) && parent.initializer.pos === node.pos) || ts.isArrayLiteralExpression(parent)
}

const isInFunction = node => node !== undefined && (ts.isArrowFunction(node) ? ts.isCallExpression(node.parent) : isInFunction(node.parent))

/** What a name in the examples counts for: `.fast` for a command after a dot, `free fast` for one without in a live song, and `fast` for a word. */
const usedAs = isLive => node => {
  const { text, parent } = node
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return ts.isCallExpression(parent.parent) && parent.parent.expression === parent ? [`.${text}`, ...(isInFunction(parent) ? [`change ${text}`] : [])] : []
  if (!isUsed(node, text)) return []
  return isLive ? [text, `free ${text}`, `change ${text}`] : [text]
}

/** How often the examples have every name, and which plain values stand between brackets. */
export const readUses = () => {
  const songs = readdirSync(inRepo('examples')).map(file => readFileSync(inRepo(`examples/${file}`), 'utf8'))
  const pages = [...codeIn('docs/commands.md').map(code => ({ code, isLive: isLiveCode(code) })), ...[...codeIn('docs/functions.md'), ...songs].map(code => ({ code, isLive: false }))]
    .map(({ code, isLive }) => ({ isLive, nodes: nodesIn(ts.createSourceFile('example.js', code, ts.ScriptTarget.ESNext, true)) }))
  const nodes = pages.flatMap(page => page.nodes)
  const uses = countOf(pages.flatMap(page => page.nodes.filter(ts.isIdentifier).flatMap(usedAs(page.isLive))))
  const values = nodes.filter(ts.isCallExpression).flatMap(({ expression, arguments: given }) => {
    const name = ts.isPropertyAccessExpression(expression) ? `.${expression.name.text}` : expression.getText()
    return given.map((node, place) => ({ key: `${name} ${place}`, value: literalIn(node) })).filter(({ value }) => value !== undefined)
  })
  const byKey = Map.groupBy(values, ({ key }) => key)
  const seen = (id, place) => [...countOf((byKey.get(`${id.replace(/^\w+\./, '.')} ${place}`) ?? []).map(({ value }) => value))]
    .sort(([, a], [, b]) => b - a).slice(0, MOST_SEEN).map(([value]) => value)
  return { uses: name => uses.get(name) ?? 0, seen }
}
