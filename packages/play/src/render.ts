import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { SongDefinition } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { withFilesFrom } from './files.js'
import type { EngineProcess, Surroundings } from './index.js'
import { createLoader } from './load.js'
import { readRenderOptions, RENDER_USAGE } from './options.js'
import { openSong } from './performance.js'
import { reason } from './reason.js'
import { readSongFile } from './song-file.js'

/** What the render command needs from the program that runs it. */
export type RenderSurroundings = Pick<Surroundings, 'importSong' | 'say'> & {
  /** Start the program that turns bars into a WAV file at `output`. */
  readonly startRenderer: (output: string) => EngineProcess
}

/** Every bar as a line of JSON, worked out before the first one is sent, so a mistake leaves no file. */
const linesOf = (song: SongDefinition, bars: number, folder: string): ReadonlyArray<string> => {
  const withFiles = withFilesFrom(folder)
  return Array.from({ length: bars }, (_, bar) => `${JSON.stringify(withFiles(resolveBar(song, bar)))}\n`)
}

/**
 * Write a song to a WAV file. It is the sound `play` makes with the same seed.
 *
 * @param args - The command's arguments, see {@link RENDER_USAGE}.
 * @param surroundings - The renderer and the screen.
 * @returns The exit code, once the file is written.
 */
export const render = async (args: ReadonlyArray<string>, surroundings: RenderSurroundings): Promise<number> => {
  const { importSong, startRenderer, say } = surroundings
  const options = readRenderOptions(args)
  if (options === undefined) {
    say(RENDER_USAGE)
    return 1
  }
  const path = resolve(options.file)
  if (!existsSync(path)) {
    say(`There is no song at ${path}`)
    return 1
  }
  const ready = await openSong(createLoader(version => readSongFile(path, () => importSong(path, version))), options.seed)
    .then(({ song: read, seed }) => {
      const song = { ...read, seed }
      return { song, lines: linesOf(song, options.bars, dirname(path)) }
    })
    .catch((error: unknown) => {
      say(`Cannot render this song: ${reason(error)}`)
      return undefined
    })
  if (ready === undefined) return 1

  say(`Rendering ${String(options.bars)} bars at ${String(ready.song.bpm)} BPM with seed ${String(ready.song.seed)}.`)
  unheard(ready.song).forEach(say)
  const renderer = startRenderer(resolve(options.output))
  const finished = new Promise<number>(done => {
    renderer.on('exit', code => { done(code ?? 1) })
    renderer.on('error', error => {
      say(`The engine did not start: ${error.message}`)
      done(1)
    })
  })
  // The engine says itself why it stopped.
  renderer.stdin.on('error', () => undefined)
  renderer.stdout.on('data', (text: Buffer) => { say(text.toString().trimEnd()) })
  const stopped = finished.then(() => 'stopped' as const)
  await ready.lines.reduce(async (sent, line) => {
    if (await sent === 'stopped' || renderer.stdin.write(line)) return sent
    return Promise.race([stopped, once(renderer.stdin, 'drain').then(() => 'going' as const, () => 'stopped' as const)])
  }, Promise.resolve<'going' | 'stopped'>('going'))
  renderer.stdin.end()
  return finished
}
