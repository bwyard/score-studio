import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import type { SongDefinition } from '@score/dsl'
import { isModule, liveScript, readCode, reason } from '@score/perform'
import type { LiveScript, Run } from '@score/perform'

const compile = ({ js, names }: LiveScript, path: string): Run => {
  try {
    return compileFunction(js, [...names], { filename: path }) as Run
  } catch (error) {
    const line = /:(\d+)\n/.exec((error as Error).stack ?? '')?.[1]
    throw new Error(`${line === undefined ? '' : `line ${line}: `}${reason(error)}`, { cause: error })
  }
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
export const readLiveSong = (code: string, path = 'song.js'): SongDefinition => {
  const script = liveScript(code)
  return script.play(compile(script, path))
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
  // TypeScript only comes with imports, and the parser does not know it.
  if (/\.[cm]?ts$/.test(path)) return importSong()
  const code = readFileSync(path, 'utf8')
  return isModule(readCode(code)) ? importSong() : readLiveSong(code, path)
}
