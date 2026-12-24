// Compares the speed of the engine with that of another commit: `node tools/speed.mjs origin/main`.
//
// Both are built and measured in turns on the same computer, and the best of several runs counts, so it hardly matters
// how fast or how busy that computer is. Only one core is compared, because the number of cores differs.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const LOADS = ['Mixed', 'Basses', 'Buses', 'Chords', 'Edm']
const TRACKS = 32
const ROUNDS = 3
/** Slower than this is a mistake, or a cost that somebody has to agree to. */
const MOST = 1.25

const suffix = process.platform === 'win32' ? '.exe' : ''
const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

/** The files of a commit, without registering a worktree that an interrupted run would leave behind. */
const unpack = (commit, folder) => {
  mkdirSync(join(folder, 'base'))
  run('git', ['archive', '--format=tar', `--output=${join(folder, 'base.tar')}`, commit])
  run('tar', ['-xf', '../base.tar'], join(folder, 'base'))
  return join(folder, 'base')
}

/** Every commit has a target of its own, because cargo takes the files of one checkout for those of the other. */
const build = (source, name, folder) => {
  const target = join(folder, `target-${name}`)
  run('cargo', ['build', '--quiet', '--release', '--locked', '-p', 'score-engine', '--example', 'load', '--target-dir', target], source)
  const program = join(folder, `${name}${suffix}`)
  copyFileSync(join(target, 'release', 'examples', `load${suffix}`), program)
  return program
}

/** Share of real time one core needs, or `undefined` when that commit does not know the load. */
const measure = (program, load, tracks) => {
  const lines = run(program, [load, String(tracks), 'one-core']).trim().split(/\r?\n/)
  // An old one ignores what it is asked for, and measures everything.
  if (lines.length !== 2 || lines[0] !== load) return undefined
  const [, count, share] = /^\s*(\d+) tracks: one core\s+([\d.]+)%/.exec(lines[1]) ?? []
  return Number(count) === tracks ? Number(share) : undefined
}

const compare = (before, now) => LOADS.filter(load => measure(before, load, 3) !== undefined).map(load => {
  const rounds = Array.from({ length: ROUNDS }, () => [before, now].map(program => measure(program, load, TRACKS)))
  const [old, own] = [0, 1].map(place => Math.min(...rounds.map(round => round[place] ?? Infinity)))
  return { load, old, own, times: own / old }
})

const show = (results, base) => {
  console.log(`${TRACKS} tracks on one core, compared with ${base}`)
  results.forEach(({ load, old, own, times }) => {
    console.log(`${load.padEnd(8)} ${old.toFixed(1)}% -> ${own.toFixed(1)}%  ${times.toFixed(2)} times${times <= MOST ? '' : '  TOO SLOW'}`)
  })
}

const main = base => {
  const folder = mkdtempSync(join(tmpdir(), 'score-speed-'))
  try {
    const before = build(unpack(base, folder), 'before', folder)
    if (measure(before, 'Mixed', 3) === undefined) {
      console.log(`${base} cannot measure one load at a time yet, so there is nothing to compare with.`)
      return 0
    }
    const results = compare(before, build(process.cwd(), 'now', folder))
    show(results, base)
    return results.every(({ times }) => times <= MOST) ? 0 : 1
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

process.exitCode = main(process.argv[2] ?? 'origin/main')
