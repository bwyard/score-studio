import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cases, playedByCommandLine } from './performances.js'
import { importsOf, performedIn } from './performed.js'
import { newRoom } from './rooms.js'
import { exampleSongs } from './songs.js'
import { SHELF } from '../src/room/index.js'

const state: { folder: string; app: ReadonlyArray<ReadonlyArray<string>>; command: ReadonlyArray<ReadonlyArray<string>> } = { folder: '', app: [], command: [] }

beforeAll(async () => {
  state.folder = mkdtempSync(join(tmpdir(), 'score-studio-'))
  const folderOf = (i: number): string => join(state.folder, String(i))
  state.app = await cases.reduce<Promise<ReadonlyArray<ReadonlyArray<string>>>>(
    async (before, { code, steps }, i) => [...await before, await performedIn(newRoom)({ code, folder: folderOf(i) }, steps)], Promise.resolve([]))
  state.command = playedByCommandLine(state.app, folderOf)
}, 120_000)

afterAll(() => { rmSync(state.folder, { recursive: true, force: true }) })

describe('the app plays what the command line plays', () => {
  it.each(cases.map(({ name }, i) => [name, i] as const))('%s', (_name, i) => {
    expect(state.app[i]?.length).toBeGreaterThanOrEqual(6)
    expect(state.app[i]).toEqual(state.command[i])
  })

  it('has a song for every example and every package', () => {
    expect(exampleSongs).toHaveLength(10)
    expect(new Set(cases.flatMap(({ code }) => importsOf(code)))).toEqual(new Set(Object.keys(SHELF)))
  })
})
