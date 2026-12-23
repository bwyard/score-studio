import { Ajv } from 'ajv'
import { describe, expect, it } from 'vitest'
import schema from '../../../schema/bar-plan.schema.json'
import { resolveBar } from '../src/index.js'
import { loadRecording, loadSong, recordedSongs } from './songs.js'

/** `.halfTime()`, `.repeat()` and `.every()`, which the original played wrongly. `language.test.ts` has their beats. */
const REPAIRED: Readonly<Record<string, ReadonlyArray<number>>> = { 'drum-chain-methods': [3, 14, 16, 17] }

const validate = new Ajv().compile(schema)

describe.each(recordedSongs)('$name', ({ name, url }) => {
  it('places every note where the original sequencer did', async () => {
    const song = await loadSong(url)
    const recording = loadRecording(name)
    const plans = Array.from({ length: recording.bars }, (_, bar) => resolveBar(song, bar))

    recording.tracks.forEach(({ instrument, notes }, index) => {
      if (instrument === 'theremin') return
      const resolved = plans.flatMap(plan => (plan.tracks[index]?.notes ?? []).map(note => ({ bar: plan.bar, ...note })))
      const label = `track ${String(index)}, ${instrument}`
      if (REPAIRED[name]?.includes(index)) {
        expect(resolved.map(note => note.bar * 4 + note.beat), label).not.toEqual(notes.map(note => note.bar * 4 + note.beat))
        return
      }
      expect(resolved.length, label).toBe(notes.length)
      notes.forEach((expected, i) => {
        expect(resolved[i]?.bar, label).toBe(expected.bar)
        expect(resolved[i]?.beat, label).toBeCloseTo(Math.max(0, expected.beat), 9)
        if (expected.frequency !== undefined) expect(resolved[i]?.frequency, label).toBeCloseTo(expected.frequency, 9)
      })
    })
  })

  it('writes plans that match the schema and survive JSON', async () => {
    const song = await loadSong(url)
    const plan = resolveBar(song, 3)
    expect(validate(plan), JSON.stringify(validate.errors)).toBe(true)
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan)
  })

  it('gives the same plan every time', async () => {
    const song = await loadSong(url)
    const inOrder = Array.from({ length: 6 }, (_, bar) => resolveBar(song, bar))
    expect(resolveBar(song, 5)).toEqual(inOrder[5])
    expect(resolveBar(await loadSong(url), 5)).toEqual(inOrder[5])
  })
})
