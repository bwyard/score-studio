import { readdirSync, readFileSync } from 'node:fs'
import { completionsAt, helpAt, REFERENCE } from '@score/reference'
import type { Completion, Help } from '@score/reference'

/** Where `|` stands in the code, and the code without it. */
export const cut = (marked: string): { readonly code: string; readonly position: number } => {
  const position = marked.indexOf('|')
  if (position === -1) throw new Error(`no cursor in ${marked}`)
  return { code: marked.slice(0, position) + marked.slice(position + 1), position }
}

export const completions = (marked: string): ReadonlyArray<Completion> => {
  const { code, position } = cut(marked)
  return completionsAt(code, position)
}

export const labels = (marked: string): ReadonlyArray<string> => completions(marked).map(({ label }) => label)

export const help = (marked: string): Help | undefined => {
  const { code, position } = cut(marked)
  return helpAt(code, position)
}

/** The code after choosing a completion, with the cursor in it. */
export const choose = (marked: string, wanted: string): string => {
  const { code } = cut(marked)
  const chosen = completions(marked).find(({ label }) => label === wanted)
  if (chosen === undefined) throw new Error(`${wanted} is not offered at ${marked}`)
  const { insert, cursor, from, to } = chosen
  return `${code.slice(0, from)}${insert.slice(0, cursor)}|${insert.slice(cursor)}${code.slice(to)}`
}

const named = REFERENCE.flatMap(({ name, from }) => from === undefined ? [] : [{ name, from }])

/** The examples of functions leave their imports out. */
const withImports = (code: string): string => {
  if (/^import /m.test(code)) return code
  const words = new Set(code.match(/\w+/g))
  const lines = [...new Set(named.map(({ from }) => from))].flatMap(from => {
    const used = named.filter(one => one.from === from && words.has(one.name)).map(({ name }) => name)
    return used.length === 0 ? [] : [`import { ${[...new Set(used)].join(', ')} } from '${from}'\n`]
  })
  return lines.join('') + code
}

const folder = new URL('../../../examples/', import.meta.url)

/** The songs in the examples folder. */
export const songs: ReadonlyArray<string> = readdirSync(folder).filter(file => file.endsWith('.js'))
  .map(file => readFileSync(new URL(file, folder), 'utf8').replaceAll('\r\n', '\n'))

/** Every example of the reference as a whole song, and the songs in the examples folder. */
export const examples: ReadonlyArray<string> = [...new Set([
  ...REFERENCE.flatMap(entry => entry.examples.map(code => entry.songs.includes('live') && !/\b[A-Z]\w+\(/.test(code) ? code : withImports(code))), ...songs,
])]
