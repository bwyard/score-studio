import { readFileSync, readdirSync } from 'node:fs'
import { basename } from 'node:path'
import type { SongDefinition } from '@score/dsl'

type RecordedNote = { readonly bar: number; readonly beat: number; readonly frequency?: number }

export type Recording = {
  readonly bpm: number
  readonly seed: number
  readonly bars: number
  readonly tracks: ReadonlyArray<{ readonly instrument: string; readonly notes: ReadonlyArray<RecordedNote> }>
}

const root = new URL('../../../', import.meta.url)

const songsIn = (folder: string): ReadonlyArray<{ name: string; url: URL }> =>
  readdirSync(new URL(folder, root))
    .filter(file => file.endsWith('.js'))
    .map(file => ({ name: basename(file, '.js'), url: new URL(`${folder}${file}`, root) }))

export const exampleSongs = songsIn('examples/')

export const recordedSongs = [...exampleSongs, ...songsIn('fixtures/songs/')]

export const loadSong = async (url: URL): Promise<SongDefinition> => {
  const { default: song } = await import(/* @vite-ignore */ url.pathname.replace(/^\/([A-Z]:)/i, '$1')) as { default: SongDefinition }
  return { ...song, seed: 42 }
}

export const loadRecording = (name: string): Recording =>
  JSON.parse(readFileSync(new URL(`fixtures/recorded/${name}.json`, root), 'utf8')) as Recording
