// Plays a song through the speakers. Everything it does is in packages/play.
import { spawn } from 'node:child_process'
import { play } from '@score/play'
import { importSong, root } from './songs.mjs'

const ENGINE = ['cargo', 'run', '--quiet', '--release', '-p', 'score-host', '--bin', 'score-play', '--']
// The tests put a silent engine here.
const [command, ...args] = process.env.SCORE_ENGINE ? [process.execPath, process.env.SCORE_ENGINE] : ENGINE

process.exit(await play(process.argv.slice(2), {
  importSong,
  startEngine: options => {
    if (command === 'cargo') console.log('Starting the engine. The first time takes about a minute.')
    return spawn(command, [...args, ...options], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] })
  },
  input: process.stdin,
  say: message => { console.log(message) },
}))
