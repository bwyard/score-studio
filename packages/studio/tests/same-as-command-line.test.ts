import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { importsOf, performed } from './performed.js'
import type { Step } from './performed.js'
import { everySong, exampleSongs } from './songs.js'
import type { SongCase } from './songs.js'
import { SHELF } from '../src/room/index.js'

type Case = SongCase & { readonly steps: ReadonlyArray<Step> }

const NEXT_BARS: ReadonlyArray<Step> = [{ bar: 1 }, { bar: 2 }, { bar: 3 }]
const [minimal, , , , , , , , , newSong] = exampleSongs
const edit = (from: SongCase | undefined, change: (code: string) => string): Step => ({ code: change(from?.code ?? '') })

/** Songs that change while they play. */
const edited: ReadonlyArray<Case> = [
  { ...newSong!, name: 'a live song, edited twice', steps: [
    { bar: 1 }, edit(newSong, code => code.replace("kick('x*4')", "kick('x*3 x*2')")), { bar: 2 }, { bar: 3 },
    edit(newSong, code => `${code}\npad('am').swell(4)\n`), { bar: 4 }, { bar: 5 },
  ] },
  { ...minimal!, name: 'a song with imports, edited', steps: [{ bar: 1 }, edit(minimal, code => code.replace('125', '140')), { bar: 2 }, { bar: 3 }] },
  { ...newSong!, name: 'an edit with a mistake, and one without', steps: [
    { bar: 1 }, edit(newSong, code => code.replace('kick(', 'kik(')), { bar: 2 }, edit(newSong, code => code.replace('128', '99')), { bar: 3 },
  ] },
]

const cases: ReadonlyArray<Case> = [...everySong.map(song => ({ ...song, steps: NEXT_BARS })), ...edited]

const state: { folder: string; app: ReadonlyArray<ReadonlyArray<string>>; command: ReadonlyArray<ReadonlyArray<string>> } = { folder: '', app: [], command: [] }

const seedOf = (lines: ReadonlyArray<string>): number => (JSON.parse(lines[0] ?? '{"seed":1}') as { readonly seed: number }).seed

beforeAll(async () => {
  state.folder = mkdtempSync(join(tmpdir(), 'score-studio-'))
  const folderOf = (i: number): string => join(state.folder, String(i))
  state.app = await cases.reduce<Promise<ReadonlyArray<ReadonlyArray<string>>>>(
    async (before, { code, steps }, i) => [...await before, await performed({ code, folder: folderOf(i) }, steps)], Promise.resolve([]))
  const { mkdirSync } = await import('node:fs')
  cases.forEach((_, i) => { mkdirSync(folderOf(i)) })
  const [input, output] = [join(state.folder, 'in.json'), join(state.folder, 'out.json')]
  writeFileSync(input, JSON.stringify(cases.map(({ code, steps }, i) => ({ path: join(folderOf(i), 'song.js'), code, seed: seedOf(state.app[i] ?? []), steps }))))
  execFileSync(process.execPath, [fileURLToPath(new URL('./command-line.mjs', import.meta.url)), input, output], { stdio: 'inherit' })
  state.command = JSON.parse(readFileSync(output, 'utf8')) as ReadonlyArray<ReadonlyArray<string>>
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
