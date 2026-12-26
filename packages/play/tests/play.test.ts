import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { Kick, Song } from '@score/dsl'
import type { SongProps } from '@score/dsl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { play } from '../src/index.js'
import { USAGE } from '../src/options.js'

const dir = { path: '' }
const songPath = () => join(dir.path, 'song.mjs')
beforeEach(() => { dir.path = mkdtempSync(join(tmpdir(), 'score-play-')) })
afterEach(() => { rmSync(dir.path, { recursive: true, force: true }) })

const setup = (args: ReadonlyArray<string>, importSong: () => Promise<unknown> = () => Promise.resolve(song())) => {
  const said: string[] = []
  const sent: string[] = []
  const input = new PassThrough()
  const engine = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
  engine.stdin.on('data', (data: Buffer) => { sent.push(...data.toString().trim().split('\n')) })
  const startEngine = vi.fn(() => engine)
  const code = play(args, { importSong, startEngine, input, say: message => { said.push(message) } })
  return { code, said, sent, input, engine, startEngine }
}
const song = (bpm = 120) => Song({ bpm, seed: 1, tracks: [Kick(4)] as unknown as SongProps['tracks'] })

describe('play', () => {
  it('explains itself', async () => {
    const { code, said } = setup([])
    expect(await code).toBe(1)
    expect(said).toEqual([USAGE])
  })

  it('says when there is no such song', async () => {
    const { code, said } = setup([songPath()])
    expect(await code).toBe(1)
    expect(said[0]).toContain('There is no song at')
  })

  it('does not start the engine for a song that cannot be played', async () => {
    writeFileSync(songPath(), 'export {}')
    const { code, said, startEngine } = setup([songPath()], () => Promise.resolve(undefined))
    expect(await code).toBe(1)
    expect(said).toEqual(["Cannot play this song: the file needs 'export default Song(...)'"])
    expect(startEngine).not.toHaveBeenCalled()
  })

  it('tells the engine how far to work ahead, if somebody chose that', async () => {
    writeFileSync(songPath(), 'export {}')
    const usual = setup([songPath()])
    const quick = setup([songPath(), '--ahead', '40'])
    await vi.waitFor(() => { expect(quick.sent).toHaveLength(3) })
    await vi.waitFor(() => { expect(usual.sent).toHaveLength(3) })
    expect(usual.startEngine).toHaveBeenCalledWith([])
    expect(quick.startEngine).toHaveBeenCalledWith(['--ahead', '40'])
    usual.engine.emit('exit', 0)
    quick.engine.emit('exit', 0)
    expect(await Promise.all([usual.code, quick.code])).toEqual([0, 0])
  })

  it('sends bars, follows bar lines and the keyboard, and ends with the engine', async () => {
    writeFileSync(songPath(), 'export {}')
    const { code, said, sent, input, engine } = setup([songPath()])
    await vi.waitFor(() => { expect(sent).toHaveLength(3) })
    engine.stdout.write('{"bar":1,"repeated":false}\n')
    await vi.waitFor(() => { expect(sent).toHaveLength(4) })
    input.write('42\n')
    await vi.waitFor(() => { expect(said.at(-1)).toBe('Seed 42 plays from bar 3.') })
    input.write('\n')
    input.write('hello\n')
    await vi.waitFor(() => { expect(said.at(-1)).toBe('Type new for another seed, or a whole number to go back to one.') })
    engine.emit('exit', 3)
    expect(await code).toBe(3)
  })

  it('says when the engine does not start', async () => {
    writeFileSync(songPath(), 'export {}')
    const { code, said, sent, engine } = setup([songPath()])
    await vi.waitFor(() => { expect(sent).toHaveLength(3) })
    engine.emit('error', new Error('no cargo'))
    expect(await code).toBe(1)
    expect(said.at(-1)).toBe('The engine did not start: no cargo')
  })
})

it('works as a command: edits are heard, a broken one is explained, and it stops by itself', async () => {
  const save = (bpm: string) => {
    writeFileSync(songPath(), `import { Kick, Song } from '@score/dsl'\nexport default Song({ bpm: ${bpm}, tracks: [Kick(4)] })`)
  }
  save('120')
  const root = fileURLToPath(new URL('../../..', import.meta.url))
  const command = spawn(process.execPath, ['tools/play.mjs', songPath(), '40', '--seed', '5'], {
    cwd: root,
    env: { ...process.env, SCORE_ENGINE: fileURLToPath(new URL('./fake-engine.mjs', import.meta.url)) },
  })
  const output = { text: '' }
  const collect = (data: Buffer) => { output.text += data.toString() }
  command.stdout.on('data', collect)
  command.stderr.on('data', collect)
  const exit = new Promise(done => { command.on('exit', done) })
  const sees = (text: string | RegExp) => vi.waitFor(() => { expect(output.text).toMatch(text) }, { timeout: 5000 })

  await sees('Seed 5.')
  await sees('heard 1 120')
  save("'fast'")
  await sees('Edit not played: The engine cannot play this bpm')
  save('130')
  await sees(/Edit plays from bar \d+\./)
  await sees(/heard \d+ 130/)
  command.stdin.write('new\n')
  await sees(/Seed \d+ plays from bar/)
  expect(await exit).toBe(0)
  expect(output.text).not.toContain('nothing')
}, 20_000)
