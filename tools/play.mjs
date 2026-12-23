// Plays a song through the speakers. Everything it does is in packages/play.
import { spawn } from 'node:child_process'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { play } from '@score/play'

// Songs can live anywhere, so their @score imports are looked up from here.
registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier, specifier.startsWith('@score/') ? { ...context, parentURL: import.meta.url } : context),
})

const ENGINE = ['cargo', 'run', '--quiet', '--release', '-p', 'score-device']
// The tests put a silent engine here.
const [command, ...args] = process.env.SCORE_ENGINE ? [process.execPath, process.env.SCORE_ENGINE] : ENGINE

process.exit(await play(process.argv.slice(2), {
  importSong: async (path, version) => (await import(`${pathToFileURL(path).href}?edit=${version}`)).default,
  startEngine: () => {
    if (command === 'cargo') console.log('Starting the engine. The first time takes about a minute.')
    return spawn(command, args, { cwd: resolve(import.meta.dirname, '..'), stdio: ['pipe', 'pipe', 'inherit'] })
  },
  input: process.stdin,
  say: message => { console.log(message) },
}))
