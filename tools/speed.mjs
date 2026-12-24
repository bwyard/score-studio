// Compares the speed of the engine with that of another commit: `node tools/speed.mjs origin/main`.
//
// Both are built and measured in turns on the same computer, and the best of several runs counts, so it hardly matters
// how fast or how busy that computer is. Only one core is compared, because the number of cores differs.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const LOADS = ['Mixed', 'Basses', 'Buses', 'Chords', 'Edm']
const ROUNDS = 5
/** Slower than this is a mistake, or a cost that somebody has to agree to. */
const MOST = 1.25

const [base = 'origin/main'] = process.argv.slice(2)
const folder = mkdtempSync(join(tmpdir(), 'score-speed-'))
const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
const suffix = process.platform === 'win32' ? '.exe' : ''

/** Every commit has a folder of its own, because cargo takes the files of one checkout for those of the other. */
const build = (source, name) => {
  const target = join(folder, `target-${name}`)
  run('cargo', ['build', '--quiet', '--release', '--locked', '-p', 'score-engine', '--example', 'load', '--target-dir', target], source)
  const program = join(folder, `${name}${suffix}`)
  copyFileSync(join(target, 'release', 'examples', `load${suffix}`), program)
  return program
}

/** Share of real time one core needs, or `undefined` for a load that commit does not know. */
const measure = (program, load) => {
  const found = /([\d.]+)%/.exec(run(program, [load, '32']))
  return found === null ? undefined : Number(found[1])
}

const other = join(folder, 'base')
run('git', ['worktree', 'add', '--quiet', '--detach', other, base])
const buildBoth = () => {
  try {
    return [build(other, 'before'), build(process.cwd(), 'now')]
  } finally {
    run('git', ['worktree', 'remove', '--force', other])
  }
}
const programs = buildBoth()

const results = LOADS.map(load => {
  const rounds = Array.from({ length: ROUNDS }, () => programs.map(program => measure(program, load)))
  const [before, now] = [0, 1].map(place => Math.min(...rounds.map(round => round[place] ?? Infinity)))
  return { load, before, now, times: now / before }
}).filter(({ before }) => Number.isFinite(before))

console.log(`32 tracks on one core, compared with ${base}`)
results.forEach(({ load, before, now, times }) => {
  console.log(`${load.padEnd(8)} ${before.toFixed(1)}% -> ${now.toFixed(1)}%  ${times.toFixed(2)} times${times > MOST ? '  TOO SLOW' : ''}`)
})
process.exit(results.some(({ times }) => times > MOST) ? 1 : 0)
