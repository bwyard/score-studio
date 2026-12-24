// Compares the speed of the engine with that of another commit: `node tools/speed.mjs origin/main`.
//
// Both are built and measured in turns on the same computer, and the best of several runs counts, so it hardly matters
// how fast or how busy that computer is. Commits are compared on one core. All cores are compared with one core of the
// same commit, to notice when the work is no longer shared.
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'

const LOADS = ['Mixed', 'Basses', 'Buses', 'Chords', 'Edm']
const TRACKS = 32
const ROUNDS = 3
/** Slower than this is a mistake, or a cost that somebody has to agree to. */
const MOST = 1.25
/** All cores may need this share of the time one needs. Two of them do much better. */
const MOST_SHARED = 0.8
const EXAMPLES = join('crates', 'score-engine', 'examples')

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

/**
 * The older commit, with the loads of this one, so that both do the same work. With its own when it cannot play these.
 */
const buildBase = (source, folder) => {
  const [examples, own] = [join(source, EXAMPLES), join(folder, 'own-examples')]
  renameSync(examples, own)
  cpSync(EXAMPLES, examples, { recursive: true })
  try {
    return build(source, 'before', folder)
  } catch {
    console.log('The older engine cannot play the loads of this commit, so it plays its own.')
    rmSync(examples, { recursive: true, force: true })
    renameSync(own, examples)
    return build(source, 'before', folder)
  }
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

/** Whether all cores together are faster than one. */
const isShared = program => {
  if (availableParallelism() < 4) {
    console.log('Too few cores to see whether the work is shared.')
    return true
  }
  const rounds = Array.from({ length: ROUNDS }, () => {
    const [, one, all] = /one core\s+([\d.]+)%.*all cores\s+([\d.]+)%/.exec(run(program, ['Mixed', '60'])) ?? []
    return [Number(one), Number(all)]
  })
  const [one, all] = [0, 1].map(place => Math.min(...rounds.map(round => round[place])))
  const good = all <= MOST_SHARED * one
  console.log(`60 tracks: one core ${one}%, all ${availableParallelism()} cores ${all}%${good ? '' : '  NOT SHARED'}`)
  return good
}

const show = (results, base) => {
  console.log(`${TRACKS} tracks on one core, compared with ${base}`)
  results.forEach(({ load, old, own, times }) => {
    console.log(`${load.padEnd(8)} ${old.toFixed(1)}% -> ${own.toFixed(1)}%  ${times.toFixed(2)} times${times <= MOST ? '' : '  TOO SLOW'}`)
  })
}

const main = base => {
  const folder = mkdtempSync(join(tmpdir(), 'score-speed-'))
  try {
    const now = build(process.cwd(), 'now', folder)
    const shared = isShared(now)
    const results = compare(buildBase(unpack(base, folder), folder), now)
    if (results.length === 0) console.log(`${base} cannot measure one load at a time yet, so there is nothing to compare with.`)
    else show(results, base)
    return shared && results.every(({ times }) => times <= MOST) ? 0 : 1
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

process.exitCode = main(process.argv[2] ?? 'origin/main')
