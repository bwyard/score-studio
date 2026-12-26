import { existsSync, watch } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { createLoader, inWords, perform, readSeed, reason, withFilesFrom } from '@score/perform'
import { readOptions, USAGE } from './options.js'
import { readSongFile } from './song-file.js'

export { render } from './render.js'
export type { RenderSurroundings } from './render.js'
export { readLiveSong, readSongFile } from './song-file.js'

const SAVE_SETTLE_MS = 50
const SEED_HELP = 'Type new for another seed, or a whole number to go back to one.'

/** The program that turns bars into sound: bars go in, bar lines come out. */
export type EngineProcess = {
  readonly stdin: Writable
  readonly stdout: Readable
  readonly on: {
    (event: 'exit', listener: (code: number | null) => void): unknown
    (event: 'error', listener: (error: Error) => void): unknown
  }
}

/** What the play command needs from the program that runs it. */
export type Surroundings = {
  /** Import a song file. `version` differs each time, so an edit is not taken from a cache. */
  readonly importSong: (path: string, version: number) => Promise<unknown>
  /** `args` are for the engine. */
  readonly startEngine: (args: ReadonlyArray<string>) => EngineProcess
  readonly input: Readable
  readonly say: (message: string) => void
}

/**
 * Play a song through the engine, and follow every save of its file.
 *
 * @param args - The command's arguments, see {@link USAGE}.
 * @param surroundings - The engine, the keyboard and the screen.
 * @returns The exit code, once the engine has stopped.
 */
export const play = async (args: ReadonlyArray<string>, surroundings: Surroundings): Promise<number> => {
  const { importSong, startEngine, input, say } = surroundings
  const options = readOptions(args)
  if (options === undefined) {
    say(USAGE)
    return 1
  }
  const path = resolve(options.file)
  if (!existsSync(path)) {
    say(`There is no song at ${path}`)
    return 1
  }

  // The engine starts with the first bar, so a song that cannot be played never starts one.
  const running: { engine?: EngineProcess } = {}
  const engine = (): EngineProcess => running.engine ??= startEngine(options.ahead === undefined ? [] : ['--ahead', String(options.ahead)])
  const withFiles = withFilesFrom(dirname(path))
  const performance = await perform({
    load: createLoader(version => readSongFile(path, () => importSong(path, version))),
    send: plan => { engine().stdin.write(`${JSON.stringify(withFiles(plan))}\n`) },
    finish: () => { engine().stdin.end() },
    tell: news => { inWords(news).forEach(say) },
    bars: options.bars,
  }, options.seed).catch((error: unknown) => {
    say(`Cannot play this song: ${reason(error)}`)
    return undefined
  })
  if (performance === undefined) return 1

  // The engine says itself why it stopped.
  engine().stdin.on('error', () => undefined)
  createInterface({ input: engine().stdout }).on('line', line => {
    performance.bar((JSON.parse(line) as { readonly bar: number }).bar)
  })
  const keyboard = createInterface({ input }).on('line', line => {
    const text = line.trim()
    const seed = readSeed(text)
    if (seed !== undefined) void performance.reseeded(seed)
    else if (text !== '') say(SEED_HELP)
  })

  // Editors may replace the file or write it in several steps, so watch the folder and let it settle.
  const saves: { timer?: ReturnType<typeof setTimeout> } = {}
  const watcher = watch(dirname(path), (_event, name) => {
    if (name !== basename(path)) return
    clearTimeout(saves.timer)
    saves.timer = setTimeout(() => { void performance.edited() }, SAVE_SETTLE_MS)
  })

  return new Promise(done => {
    const close = (code: number): void => {
      clearTimeout(saves.timer)
      watcher.close()
      keyboard.close()
      done(code)
    }
    engine().on('exit', code => { close(code ?? 1) })
    engine().on('error', error => {
      say(`The engine did not start: ${error.message}`)
      close(1)
    })
  })
}
