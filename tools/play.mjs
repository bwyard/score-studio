// Plays a song through the speakers. Run `pnpm build` first.
// Usage: pnpm play <song.js> [bars]
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [file, bars = '16'] = process.argv.slice(2)
if (file === undefined || !(Number(bars) >= 1)) {
  console.error('Usage: pnpm play <song.js> [bars]')
  process.exit(1)
}

// Songs can live anywhere, so their @score imports are looked up from here.
registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier, specifier.startsWith('@score/') ? { ...context, parentURL: import.meta.url } : context),
})
const { resolveBar } = await import('@score/resolver')
const { default: song } = await import(pathToFileURL(resolve(file)).href)

const engine = spawn('cargo', ['run', '--quiet', '--release', '-p', 'score-device'], {
  cwd: resolve(import.meta.dirname, '..'),
  stdio: ['pipe', 'inherit', 'inherit'],
})
engine.on('exit', code => process.exit(code ?? 1))
engine.stdin.on('error', () => {}) // The engine reports why it stopped.
for (const bar of Array(Math.floor(Number(bars))).keys()) {
  if (!engine.stdin.write(`${JSON.stringify(resolveBar(song, bar))}\n`)) await once(engine.stdin, 'drain')
}
engine.stdin.end()
