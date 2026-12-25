import { resolve } from 'node:path'
import { Kick, Sample, Song } from '@score/dsl'
import type { SongProps } from '@score/dsl'
import { startLive } from '@score/live'
import { describe, expect, it } from 'vitest'
import { withFilesFrom } from '../src/files.js'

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
