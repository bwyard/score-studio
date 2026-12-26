import { isModule, liveScript, moduleScript, problemOf, readCode } from '@score/perform'
import type { Problem, Run } from '@score/perform'

/** The packages a song can import, each with everything in it. */
export type Shelf = Readonly<Record<string, Readonly<Record<string, unknown>>>>

/** How a place without files loads code: as modules with an address of their own. */
export type Modules = {
  readonly urlFor: (js: string) => string
  readonly load: (url: string) => Promise<Readonly<Record<string, unknown>>>
}

/** Runs songs, and knows where in them an error comes from. */
export type SongReader = {
  readonly read: (code: string) => Promise<unknown>
  readonly explain: (error: unknown) => Problem
}

/** Where modules find the packages, because they can only import from an address. */
const SHELF = 'score/shelf'

/** The names of a song become the parameters of a function on its first line, so every line keeps its number. */
const asModule = (js: string, names: ReadonlyArray<string>): string => `export default function(${names.join(',')}){${js}\n}`

/** A module that hands on what is in a package. */
const doorTo = (name: string, given: ReadonlyArray<string>): string =>
  `const it=globalThis[Symbol.for(${JSON.stringify(SHELF)})][${JSON.stringify(name)}];${given.map(one => `export const ${one}=it.${one};`).join('')}`

/** The line in one of these modules where an error was thrown. */
const lineIn = (error: unknown, urls: ReadonlyArray<string>): number | undefined => {
  const stack = error instanceof Error ? error.stack ?? '' : ''
  const lines = urls.flatMap(url => {
    const [, after] = stack.split(url)
    const line = /^:(\d+)/.exec(after ?? '')?.[1]
    return line === undefined ? [] : [Number(line)]
  })
  return lines[0]
}

/**
 * Make a reader for a place where there are no files and no Node, only modules.
 *
 * BOUNDARY — it runs the song's code, and leaves the packages where that can find them.
 *
 * @param shelf - What songs can import.
 * @param modules - How to load code here.
 * @returns The reader.
 */
export const songReader = (shelf: Shelf, { urlFor, load }: Modules): SongReader => {
  const names = Object.fromEntries(Object.entries(shelf).map(([name, given]) => [name, Object.keys(given)]))
  const state: { doors: Readonly<Record<string, string>>; songs: ReadonlyArray<string> } = { doors: {}, songs: [] }
  Object.defineProperty(globalThis, Symbol.for(SHELF), { value: shelf, configurable: true })

  const doorOf = (name: string): string => {
    const door = state.doors[name] ?? urlFor(doorTo(name, names[name] ?? []))
    state.doors = { ...state.doors, [name]: door }
    return door
  }

  const loadSong = async (js: string): Promise<unknown> => {
    const url = urlFor(js)
    state.songs = [url, ...state.songs]
    return (await load(url))['default']
  }

  return {
    read: async code => {
      if (isModule(readCode(code))) return loadSong(moduleScript(code, names).link(doorOf))
      const script = liveScript(code)
      return script.play(await loadSong(asModule(script.js, script.names)) as Run)
    },
    explain: error => {
      const problem = problemOf(error)
      const line = problem.line ?? lineIn(error, state.songs)
      return line === undefined ? problem : { ...problem, line }
    },
  }
}
