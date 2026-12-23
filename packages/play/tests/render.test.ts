import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import type { BarPlan } from '@score/bar-plan'
import { Kick, Sample, Song } from '@score/dsl'
import type { SongProps } from '@score/dsl'
import { resolveBar } from '@score/resolver'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../src/index.js'
import { RENDER_USAGE } from '../src/options.js'

const dir = { path: '' }
const songPath = () => join(dir.path, 'song.mjs')
beforeEach(() => {
  dir.path = mkdtempSync(join(tmpdir(), 'score-render-'))
  writeFileSync(songPath(), 'export {}')
})
afterEach(() => { rmSync(dir.path, { recursive: true, force: true }) })

const song = (...tracks: ReadonlyArray<unknown>) =>
  Song({ bpm: 120, seed: 9, tracks: (tracks.length > 0 ? tracks : [Kick(4)]) as SongProps['tracks'] })

/** Ends once it has read everything, as the renderer does. */
const setup = (args: ReadonlyArray<string>, importSong: () => Promise<unknown> = () => Promise.resolve(song())) => {
  const said: string[] = []
  const received: { text: string } = { text: '' }
  // A small buffer, so the command has to wait for the renderer.
  const renderer = Object.assign(new EventEmitter(), { stdin: new PassThrough({ highWaterMark: 64 }), stdout: new PassThrough() })
  renderer.stdin.on('data', (data: Buffer) => { received.text += data.toString() })
  renderer.stdin.on('end', () => { renderer.emit('exit', 0) })
  const startRenderer = vi.fn(() => renderer)
  const code = render(args, { importSong, startRenderer, say: message => { said.push(message) } })
  const plans = () => received.text.trim().split('\n').map(line => JSON.parse(line) as BarPlan)
  return { code, said, plans, renderer, startRenderer }
}

describe('render', () => {
  it.each([
    [[]], [['song.js']], [['song.js', 'out.wav']], [['song.js', 'out.wav', '0']], [['song.js', 'out.wav', 'Infinity']],
    [['song.js', 'out.wav', '4', 'more']], [['song.js', 'out.wav', '4', '--seed', 'x']],
  ])('explains itself when used as %j', async args => {
    const { code, said } = setup(args)
    expect(await code).toBe(1)
    expect(said).toEqual([RENDER_USAGE])
  })

  it('says when there is no such song', async () => {
    const { code, said } = setup([join(dir.path, 'none.js'), 'out.wav', '4'])
    expect(await code).toBe(1)
    expect(said[0]).toContain('There is no song at')
  })

  it('sends every bar in order, with the seed of the song, and names the file in full', async () => {
    const { code, said, plans, startRenderer } = setup([songPath(), 'out.wav', '50'])
    expect(await code).toBe(0)
    expect(plans()).toEqual(Array.from({ length: 50 }, (_, bar) => resolveBar(song(), bar)))
    expect(startRenderer).toHaveBeenCalledWith(resolve('out.wav'))
    expect(said).toEqual(['Rendering 50 bars at 120 BPM with seed 9.'])
  })

  it('plays another seed when asked, and finds sound files next to the song', async () => {
    const { code, plans } = setup([songPath(), 'out.wav', '1', '--seed', '5'], () => Promise.resolve(song(Sample('./clap.wav'))))
    expect(await code).toBe(0)
    expect(plans()[0]).toMatchObject({ seed: 5, tracks: [{ params: { path: join(dir.path, 'clap.wav') } }] })
  })

  it('does not start for a song that cannot be played', async () => {
    const { code, said, startRenderer } = setup([songPath(), 'out.wav', '4'], () => Promise.resolve(undefined))
    expect(await code).toBe(1)
    expect(said).toEqual(["Cannot render this song: the file needs 'export default Song(...)'"])
    expect(startRenderer).not.toHaveBeenCalled()
  })

  it('stops when the renderer does', async () => {
    const { code, renderer } = setup([songPath(), 'out.wav', '5000'])
    renderer.stdin.pause()
    await vi.waitFor(() => { expect(renderer.listenerCount('exit')).toBe(1) })
    renderer.emit('exit', 3)
    expect(await code).toBe(3)
  })

  it('says when the renderer does not start', async () => {
    const { code, said, renderer } = setup([songPath(), 'out.wav', '5000'])
    renderer.stdin.pause()
    await vi.waitFor(() => { expect(renderer.listenerCount('error')).toBe(1) })
    renderer.emit('error', new Error('no cargo'))
    expect(await code).toBe(1)
    expect(said.at(-1)).toBe('The engine did not start: no cargo')
  })
})
