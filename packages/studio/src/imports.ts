import { hasSwitches } from './switches.js'
import type { TextChange } from './switches.js'

const IMPORT = /^[ \t]*import\b[^'"]*(['"])([^'"\n]*)\1[ \t]*;?/gm
const TYPES = /^\s*import\s+type\s*\{/
const LIST = /\{([^}]*)\}/
const TEXTS_AND_COMMENTS = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[^])*`|\/\/.*|\/\*[^]*?\*\//g

/** The same text with spaces for its comments, so everything is still where it was. */
const withoutComments = (code: string): string =>
  code.replace(TEXTS_AND_COMMENTS, found => found.startsWith('/') ? found.replace(/[^\n]/g, ' ') : found)

const intoList = (statement: string, at: number, name: string): ReadonlyArray<TextChange> => {
  const list = LIST.exec(statement)
  const written = list?.[1] ?? ''
  if (written.split(',').some(one => one.trim() === name)) return []
  const end = at + (list?.index ?? 0) + 1 + written.trimEnd().length
  const before = written.trim() === '' || written.trimEnd().endsWith(',') ? ' ' : ', '
  return [{ from: end, to: end, insert: `${before}${name}` }]
}

/**
 * Import a name into a song that uses it now. A live song has every name already.
 *
 * @param code - The text of the song. It can have mistakes.
 * @param name - What to import.
 * @param from - The package that has it.
 * @returns What to change in the text. Nothing when it is not needed.
 *
 * @example
 * ```ts
 * withImport("import { Song } from '@score/dsl'\n", 'Kick', '@score/dsl') // → [{ from: 13, to: 13, insert: ', Kick' }]
 * ```
 */
export const withImport = (code: string, name: string, from: string): ReadonlyArray<TextChange> => {
  if (hasSwitches(code)) return []
  const imports = Array.from(withoutComments(code).matchAll(IMPORT))
  const same = imports.find(([statement, , path]) => path === from && LIST.test(statement) && !TYPES.test(statement))
  if (same !== undefined) return intoList(same[0], same.index, name)
  const statement = `import { ${name} } from '${from}'`
  const last = imports.at(-1)
  if (last === undefined) return [{ from: 0, to: 0, insert: `${statement}\n` }]
  const end = last.index + last[0].length
  return [{ from: end, to: end, insert: `\n${statement}` }]
}
