import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Step } from './performed.js'
import { everySong, exampleSongs } from './songs.js'
import type { SongCase } from './songs.js'

/** A song and what happens to it while it plays. */
export type Case = SongCase & { readonly steps: ReadonlyArray<Step> }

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

/** Every performance to compare. */
export const cases: ReadonlyArray<Case> = [...everySong.map(song => ({ ...song, steps: NEXT_BARS })), ...edited]

const seedOf = (lines: ReadonlyArray<string>): number => (JSON.parse(lines[0] ?? '{"seed":1}') as { readonly seed: number }).seed

/**
 * Play every performance with the command line, in the folders that the app was told, with the seeds that the app drew.
 *
 * @param byApp - The lines the app sent for each.
 * @param folderOf - The folder of each song.
 * @returns The lines the command line sends for each.
 */
export const playedByCommandLine = (byApp: ReadonlyArray<ReadonlyArray<string>>, folderOf: (index: number) => string): ReadonlyArray<ReadonlyArray<string>> => {
  const files = mkdtempSync(join(tmpdir(), 'score-lines-'))
  const [input, output] = [join(files, 'in.json'), join(files, 'out.json')]
  try {
    cases.forEach((_, i) => { mkdirSync(folderOf(i), { recursive: true }) })
    writeFileSync(input, JSON.stringify(cases.map(({ code, steps }, i) => ({ path: join(folderOf(i), 'song.js'), code, seed: seedOf(byApp[i] ?? []), steps }))))
    execFileSync(process.execPath, [fileURLToPath(new URL('./command-line.mjs', import.meta.url)), input, output], { stdio: 'inherit' })
    return JSON.parse(readFileSync(output, 'utf8')) as ReadonlyArray<ReadonlyArray<string>>
  } finally {
    rmSync(files, { recursive: true, force: true })
  }
}
