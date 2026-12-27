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

/** Its pattern depends on how often it was asked, and not on the bar. */
const counting = (first: number): string => `import { Song, Kick } from '@score/dsl'
let count = ${String(first)}
const kick = Kick({ pattern: step => {
  count += step === 0 ? 1 : 0
  return step % (count % 5 + 1) === 0 ? 1 : 0
} })
export default Song({ bpm: 120, seed: 1, tracks: [kick] })
`

const remembering = (note: string): string => `bpm(120)
const last = { count: 0 }
synth('${note}*8').apply(steps => {
  last.count += 1
  return steps.filter((_, i) => i < last.count)
})
`

/** Its functions remember how often they ran, so one run too many is heard. */
const everySecondBar = (hits: string): string => `bpm(120)
const s = { n: 0 }
kick('${hits}').every(2, p => { s.n += 1; return p.vol((s.n % 7) / 10) })
hat('x*8').sometimes(p => { s.n += 1; return p.vol((s.n % 5) / 10) })
`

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
  { name: 'a song that counts its bars, edited twice', code: counting(1), steps: [
    { bar: 1 }, { bar: 2 }, { code: counting(2) }, { bar: 3 }, { bar: 4 }, { code: counting(3) }, { code: counting(1) }, { bar: 5 }, { bar: 6 },
  ] },
  { name: 'a live song that remembers its last bar, edited', code: remembering('a2'), steps: [
    { bar: 1 }, { bar: 2 }, { bar: 3 }, { code: remembering('c3') }, { bar: 4 }, { bar: 5 },
  ] },
  { name: 'a song that counts in .every() and .sometimes()', code: everySecondBar('x*4'), steps: [
    { bar: 1 }, { bar: 2 }, { bar: 3 }, { code: everySecondBar('x*3').replace('hat(', 'hatt(') }, { bar: 4 }, { bar: 5 },
    { code: everySecondBar('x*3') }, { bar: 6 }, { bar: 7 }, { bar: 8 },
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
