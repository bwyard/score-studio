import type { ImportDeclaration, ImportSpecifier, Literal, ModuleDeclaration, Program, Statement } from 'acorn'
import { lineAt, readCode } from './code.js'

/** A song with imports, ready to be loaded from somewhere without files. */
export type ModuleScript = {
  /** The packages it imports, each once. */
  readonly packages: ReadonlyArray<string>
  /**
   * Put the places where the packages can be loaded from into the code. Every line keeps its number.
   *
   * @param urlOf - Gives the address of a package.
   * @returns The code of the module.
   */
  readonly link: (urlOf: (name: string) => string) => string
}

type Line = Statement | ModuleDeclaration
type Source = Literal & { readonly value: string }

const sourceOf = (line: Line): Source | undefined =>
  'source' in line && line.source ? line.source as Source : undefined

const sourcesIn = ({ body }: Program): ReadonlyArray<Source> => body.flatMap(line => sourceOf(line) ?? [])

const nameOf = ({ imported }: ImportSpecifier): string => imported.type === 'Identifier' ? imported.name : String(imported.value)

type Wanted = { readonly name: string; readonly start: number }

const wantedBy = ({ specifiers }: ImportDeclaration): ReadonlyArray<Wanted> => specifiers.flatMap((specifier): ReadonlyArray<Wanted> => {
  if (specifier.type === 'ImportNamespaceSpecifier') return []
  return [{ name: specifier.type === 'ImportSpecifier' ? nameOf(specifier) : 'default', start: specifier.start }]
})

/** What a song can import, and the names each package gives. */
type Shelf = Readonly<Record<string, ReadonlyArray<string>>>

const refuse = (code: string, position: number, problem: string): never => {
  throw new Error(`line ${String(lineAt(code, position))}: ${problem}`)
}

const checkPackage = (code: string, shelf: Shelf, { value, start }: Source): void => {
  if (Object.hasOwn(shelf, value)) return
  refuse(code, start, `a song here cannot import '${value}'. It can import ${Object.keys(shelf).join(', ')}`)
}

const checkNames = (code: string, shelf: Shelf, line: Line): void => {
  if (line.type !== 'ImportDeclaration') return
  const from = String(line.source.value)
  const missing = wantedBy(line).find(({ name }) => !shelf[from]?.includes(name))
  if (missing !== undefined) refuse(code, missing.start, `'${from}' has nothing called '${missing.name}'`)
}

/**
 * Read a song with imports, for a place where packages cannot be found by their name.
 *
 * It does not run anything. The song stays a module, so it means the same as when it is imported from a file.
 *
 * @param code - The text of the song.
 * @param shelf - What a song can import, and the names each package gives.
 * @returns The script to load.
 * @throws An error that starts with the line it is about, when something is imported that is not there.
 */
export const moduleScript = (code: string, shelf: Shelf): ModuleScript => {
  const program = readCode(code)
  const sources = sourcesIn(program)
  sources.forEach(source => { checkPackage(code, shelf, source) })
  program.body.forEach(line => { checkNames(code, shelf, line) })
  return {
    packages: [...new Set(sources.map(({ value }) => value))],
    link: urlOf => sources.reduceRight(
      (js, { value, start, end }) => js.slice(0, start) + JSON.stringify(urlOf(value)) + js.slice(end), code),
  }
}
