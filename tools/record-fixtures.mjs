// Records what the original Score sequencer schedules for songs, as JSON.
// Usage: node tools/record-fixtures.mjs <built bwyard/score checkout> <songs dir> <output dir>
//
// Two faults in the original are stepped around, so the recording is what the songs say:
// - its drum factories stopped accepting props objects, which silences every example's drums
// - its engine ignores function patterns on melodic instruments
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const BARS = 8
const SEED = 42
const TICKS_PER_BAR = 16

const [scoreDir, songsDir, outDir] = process.argv.slice(2).map(path => resolve(path))
const load = path => import(pathToFileURL(path).href)

const distUrl = (name, file = 'index') => pathToFileURL(join(scoreDir, `packages/${name}/dist/${file}.js`)).href
const DRUMS = ['Kick', 'Snare', 'HiHat', 'Kick808', 'Kick909', 'Hihat808', 'Snare909']
const songDsl = `
  export * from '${distUrl('dsl')}'
  import * as chain from '${distUrl('dsl')}'
  import * as props from '${distUrl('dsl', 'instruments')}'
  const either = name => arg => (typeof arg === 'object' ? props : chain)[name](arg)
  ${DRUMS.map(name => `export const ${name} = either('${name}')`).join(';')}
`
registerHooks({
  resolve: (specifier, context, next) => {
    const fromSong = context.parentURL?.startsWith(pathToFileURL(songsDir).href)
    if (!fromSong || !specifier.startsWith('@score/')) return next(specifier, context)
    const name = specifier.slice('@score/'.length)
    const url = name === 'dsl' ? `data:text/javascript,${encodeURIComponent(songDsl)}` : distUrl(name)
    return { url, shortCircuit: true }
  },
})

const { createStepSequencer } = await load(join(scoreDir, 'packages/sequencer/dist/index.js'))
const { resolveFreq } = await load(join(scoreDir, 'packages/dsl/dist/index.js'))
const instruments = await load(join(scoreDir, 'packages/instruments/dist/index.js'))
const engine = await load(join(scoreDir, 'packages/cli/dist/engine.js'))

const DEFAULT_SYNTH_PATTERN = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0]
const isDrum = type => instruments.PERCUSSION_INSTRUMENT_TYPES.has(type)

const describe = (track, song) =>
  engine.isInstrumentDescriptor(track) ? track
  : engine.isPartDescriptor(track) ? engine.partToInstrumentDescriptor(track, song)
  : track.component

const patternOf = ({ instrumentType, props }) => {
  if (isDrum(instrumentType)) return props.pattern ?? instruments.INSTRUMENT_REGISTRY[instrumentType].defaultPattern
  return props.pattern ?? props.notes ?? DEFAULT_SYNTH_PATTERN
}

const recordTrack = (descriptor, song) => {
  const { props, instrumentType } = descriptor
  if (instrumentType === 'theremin') return { instrument: instrumentType, notes: [] }
  const listeners = []
  const notes = []
  const transport = { bpm: song.bpm, onTick: listener => { listeners.push(listener) } }
  const secondsPerTick = 60 / song.bpm / 4
  const pick = name => props[name] === undefined ? {} : { [name]: props[name] }
  createStepSequencer(transport, {
    pattern: patternOf(descriptor),
    seed: song.seed,
    ...pick('swing'), ...pick('humanize'), ...pick('degrade'), ...pick('mask'),
    ...pick('stepProb'), ...pick('every'), ...pick('stretch'), ...pick('stutter'),
  }, (value, _step, position) => {
    const note = { bar: position.bar, beat: (position.time - position.bar * TICKS_PER_BAR * secondsPerTick) * song.bpm / 60 }
    if (isDrum(instrumentType)) { if (value) notes.push(note); return }
    const frequency = resolveFreq(value)
    if (frequency > 0) notes.push({ ...note, frequency })
  })
  Array.from({ length: BARS * TICKS_PER_BAR }, (_, index) => {
    const position = { index, bar: Math.floor(index / TICKS_PER_BAR), beat: Math.floor(index / 4) % 4, tick: index % 4, time: index * secondsPerTick }
    listeners.forEach(listener => { listener(position) })
  })
  return { instrument: instrumentType, notes }
}

const record = song => ({
  bpm: song.bpm,
  seed: song.seed,
  bars: BARS,
  tracks: song.tracks.map(track => recordTrack(describe(track, song), song)),
})

mkdirSync(outDir, { recursive: true })
for (const file of readdirSync(songsDir).filter(name => name.endsWith('.js'))) {
  const { default: song } = await load(join(songsDir, file))
  const recording = record({ ...song, seed: SEED })
  writeFileSync(join(outDir, `${basename(file, '.js')}.json`), `${JSON.stringify(recording)}
`)
  console.log(file, recording.tracks.map(({ instrument, notes }) => `${instrument}:${notes.length}`).join(' '))
}
