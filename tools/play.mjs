// Plays a song through the speakers. Save the file to hear your changes from the next bar.
// Usage: pnpm play <song.js> [bars] [--seed <number or new>]
import { spawn } from 'node:child_process'
import { existsSync, watch } from 'node:fs'
import { registerHooks } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const SAVE_SETTLE_MS = 50

const usage = () => {
  console.error('Usage: pnpm play <song.js> [bars] [--seed <number or new>]')
  process.exit(1)
}
const readArguments = () => {
  try {
    return parseArgs({ options: { seed: { type: 'string' } }, allowPositionals: true })
  } catch {
    return usage()
  }
}
const { values, positionals: [file, bars = 'Infinity'] } = readArguments()
const lastBar = Number(bars) - 1
const isSeed = text => /^\d{1,15}$/.test(text)
if (file === undefined || !(lastBar >= 0)) usage()
if (values.seed !== undefined && values.seed !== 'new' && !isSeed(values.seed)) usage()
const path = resolve(file)
if (!existsSync(path)) {
  console.error(`There is no song at ${path}`)
  process.exit(1)
}

// Songs can live anywhere, so their @score imports are looked up from here.
registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier, specifier.startsWith('@score/') ? { ...context, parentURL: import.meta.url } : context),
})
const { barStarted, seedChanged, songEdited, startLive } = await import('@score/live')
const { newSeed } = await import('@score/dsl')
const chooseSeed = text => text === 'new' ? newSeed() : Number(text)

const loadSong = async version => {
  const { default: song } = await import(`${pathToFileURL(path).href}?edit=${version}`)
  if (song?._type !== 'SongDefinition') throw new Error("the file needs 'export default Song(...)'")
  return song
}
const reason = error => error instanceof Error ? error.message : String(error)

const start = async () => {
  try {
    return startLive(await loadSong(0), values.seed === undefined ? undefined : chooseSeed(values.seed))
  } catch (error) {
    console.error(`Cannot play this song: ${reason(error)}`)
    process.exit(1)
  }
}
const first = await start()
const state = { session: first.session, edits: 0, problem: undefined, timer: undefined }

console.log('Starting the engine. The first time takes about a minute.')
const engine = spawn('cargo', ['run', '--quiet', '--release', '-p', 'score-device'], {
  cwd: resolve(import.meta.dirname, '..'),
  stdio: ['pipe', 'pipe', 'inherit'],
})
engine.on('exit', code => process.exit(code ?? 1))
engine.stdin.on('error', () => {}) // The engine says why it stopped.

const send = ({ session, plans }) => {
  state.session = session
  if (engine.stdin.writableEnded) return
  plans.filter(({ bar }) => bar <= lastBar).forEach(plan => { engine.stdin.write(`${JSON.stringify(plan)}\n`) })
}

/** Run a change, and keep the song that is playing when it fails. Each problem is shown once. */
const attempt = (change, message) => {
  try {
    send(change())
    state.problem = undefined
    return true
  } catch (error) {
    const problem = `${message}: ${reason(error)}`
    if (problem !== state.problem) console.error(problem)
    state.problem = problem
    return false
  }
}

send(first)
console.log(`Playing at ${first.session.song.bpm} BPM. Save the song to change it, Ctrl+C to stop.`)
console.log(`Seed ${first.session.song.seed}. Type new for another, or a number to go back to one.`)

createInterface({ input: process.stdin }).on('line', line => {
  const text = line.trim()
  if (text !== 'new' && !isSeed(text)) return
  const seed = chooseSeed(text)
  if (attempt(() => seedChanged(state.session, seed), 'Seed not changed')) {
    console.log(`Seed ${seed} plays from bar ${state.session.bar + 2}.`)
  }
})

createInterface({ input: engine.stdout }).on('line', line => {
  const { bar } = JSON.parse(line)
  attempt(() => barStarted(state.session, bar), 'The song failed, so the last bar repeats')
  // Bars can change until they start, so the end is only settled once the last one is playing.
  if (bar >= lastBar) engine.stdin.end()
})
if (lastBar === 0) engine.stdin.end()

const reload = async () => {
  state.edits += 1
  const edit = state.edits
  try {
    const song = await loadSong(edit)
    if (edit !== state.edits) return
    const { seed } = state.session.song
    if (attempt(() => songEdited(state.session, song), 'Edit not played')) {
      const now = state.session.song.seed
      console.log(`Edit plays from bar ${state.session.bar + 2}${now === seed ? '' : ` with seed ${now}`}.`)
    }
  } catch (error) {
    console.error(`Edit not played: ${reason(error)}`)
  }
}

// Editors may replace the file or write it in several steps, so watch the folder and let it settle.
watch(dirname(path), (_event, name) => {
  if (name !== basename(path)) return
  clearTimeout(state.timer)
  state.timer = setTimeout(() => { void reload() }, SAVE_SETTLE_MS)
})
