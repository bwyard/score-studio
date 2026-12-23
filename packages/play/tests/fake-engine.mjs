// Stands in for the engine: no sound, and a bar line every 100 ms.
import { createInterface } from 'node:readline'

const bars = new Map()
const state = { playing: 0, ended: false }
createInterface({ input: process.stdin })
  .on('line', line => { const plan = JSON.parse(line); bars.set(plan.bar, plan) })
  .on('close', () => { state.ended = true })

setInterval(() => {
  if (bars.size === 0) return
  if (state.ended && !bars.has(state.playing + 1)) process.exit(0)
  state.playing += 1
  console.error(`heard ${state.playing} ${bars.get(state.playing)?.bpm ?? 'nothing'}`)
  console.log(JSON.stringify({ bar: state.playing, repeated: !bars.has(state.playing) }))
}, 100)
