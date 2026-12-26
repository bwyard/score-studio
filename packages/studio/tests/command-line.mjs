// Plays songs as `pnpm play` does, with an engine that only listens. Reads a list of performances, and writes the lines
// that each one sends.
import { EventEmitter } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { PassThrough } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { play } from '@score/play'
import { importSong } from '../../../tools/songs.mjs'

const until = async (isSo, what) => {
  const end = Date.now() + 10_000
  while (!isSo()) {
    if (Date.now() > end) throw new Error(`waited too long for ${what()}`)
    await wait(5)
  }
}

const perform = async ({ path, code, seed, steps }) => {
  writeFileSync(path, code)
  const [lines, said] = [[], []]
  const engine = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
  engine.stdin.on('data', data => { lines.push(...data.toString().trimEnd().split('\n')) })
  const done = play([path, '--seed', String(seed)], {
    importSong, startEngine: () => engine, input: new PassThrough(), say: message => { said.push(message) },
  })
  await until(() => lines.length >= 3 || said.length > 0, () => `the start of ${path}`)
  for (const step of steps) {
    const before = [lines.length, said.length]
    if (step.bar !== undefined) {
      engine.stdout.write(`{"bar":${step.bar},"repeated":false}\n`)
      await until(() => lines.length > before[0], () => `bar ${step.bar} of ${path}`)
    } else {
      writeFileSync(path, step.code)
      await until(() => said.length > before[1], () => `the edit of ${path}`)
      // What is said about an edit comes after its lines were written, but those are read a moment later.
      await wait(20)
    }
  }
  engine.emit('exit', 0)
  await done
  return lines
}

const [, , input, output] = process.argv
const results = []
for (const one of JSON.parse(readFileSync(input, 'utf8'))) results.push(await perform(one))
writeFileSync(output, JSON.stringify(results))
process.exit(0)
