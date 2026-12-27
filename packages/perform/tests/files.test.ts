import { posix, resolve, win32 } from 'node:path'
import * as fc from 'fast-check'
import { Kick, Sample, Song } from '@score/dsl'
import type { SongProps } from '@score/dsl'
import { startLive } from '@score/live'
import { describe, expect, it } from 'vitest'
import { pathFrom, withFilesFrom } from '../src/files.js'

const firstBar = (...tracks: ReadonlyArray<unknown>) => {
  const { plans } = startLive(Song({ bpm: 120, tracks: tracks as SongProps['tracks'] }), 1)
  const [plan] = plans
  if (plan === undefined) throw new Error('no bar')
  return plan
}

describe('withFilesFrom', () => {
  it('finds sound files next to the song', () => {
    const plan = withFilesFrom(resolve('/songs'))(firstBar(Sample('./samples/clap.wav').hits(4, 12), Sample({ path: '../hat.wav', rate: 2 })))
    expect(plan.tracks.map(track => track.params)).toMatchObject([
      { path: resolve('/songs/samples/clap.wav') },
      { path: resolve('/hat.wav'), rate: 2 },
    ])
    expect(plan.tracks[0]?.notes.map(({ beat }) => beat)).toEqual([1, 3])
  })

  it('finds the file of a single note', () => {
    const plan = withFilesFrom(resolve('/songs'))(firstBar(Sample('a.wav').hits(0, 4, 8, 12).chunk(2, () => Sample('b.wav').hits(0, 4, 8, 12))))
    expect(plan.tracks[0]?.params['path']).toBe(resolve('/songs/a.wav'))
    expect(plan.tracks[0]?.notes.map(({ params }) => params?.['path'])).toEqual([resolve('/songs/b.wav'), resolve('/songs/b.wav'), undefined, undefined])
  })

  it('leaves full paths and other instruments alone', () => {
    const full = resolve('/anywhere/clap.wav')
    const plan = firstBar(Sample(full), Kick(4))
    expect(withFilesFrom(resolve('/songs'))(plan)).toEqual(plan)
  })
})

describe('pathFrom', () => {
  const name = fc.constantFrom('songs', 'a b', '..', '.', 'clap.wav', 'ü')
  const names = fc.array(name, { minLength: 1, maxLength: 6 })

  it('finds what Node finds on Windows', async () => {
    const between = fc.constantFrom('/', '\\', '\\\\')
    const root = fc.constantFrom('C:\\', 'd:/', '\\\\server\\share\\')
    const start = fc.constantFrom('', '\\', '/', './', 'E:\\', '\\\\other\\share\\')
    await fc.assert(fc.property(root, names, start, names, between, (drive, folder, from, path, separator) => {
      const [here, there] = [drive + folder.join(separator), from + path.join(separator)]
      // Node keeps a separator at the end of a shared folder that is nothing else.
      expect(pathFrom(here, there).replace(/\\$/, '')).toBe(win32.resolve(here, there).replace(/\\$/, ''))
    }), { numRuns: 1000 })
  })

  it('finds what Node finds elsewhere', async () => {
    await fc.assert(fc.property(names, fc.constantFrom('', '/', './', '//'), names, (folder, from, path) => {
      const [here, there] = [`/${folder.join('/')}`, from + path.join('/')]
      expect(pathFrom(here, there)).toBe(posix.resolve(here, there))
    }), { numRuns: 1000 })
  })
})
