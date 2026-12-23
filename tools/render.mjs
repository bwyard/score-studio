// Writes a song to a WAV file. Everything it does is in packages/play.
import { spawn } from 'node:child_process'
import { render } from '@score/play'
import { importSong, root } from './songs.mjs'

const ENGINE = ['cargo', 'run', '--quiet', '--release', '-p', 'score-device', '--bin', 'score-render', '--']
// The tests put a silent engine here.
const [command, ...args] = process.env.SCORE_ENGINE ? [process.execPath, process.env.SCORE_ENGINE] : ENGINE

process.exit(await render(process.argv.slice(2), {
  importSong,
  startRenderer: output => spawn(command, [...args, output], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] }),
  say: message => { console.log(message) },
}))
