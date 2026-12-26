import { HiHat, Kick, lfo, ramp, Song, SubSynth, SuperSaw, Synth } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { startsAfter } from '../src/index.js'
import type { Starts } from '../src/index.js'

const songOf = (...parts: ReadonlyArray<ChainablePart>) => Song({ bpm: 120, seed: 7, tracks: parts as unknown as SongProps['tracks'] })
const hats = HiHat(4)
/** The starts after some parts take the place of a hi-hat in bar 4. */
const added = (...parts: ReadonlyArray<ChainablePart>): Starts => startsAfter({ song: songOf(hats), starts: {} }, songOf(...parts), 4)

const LEAD = 'supersaw-1'
const SUB = 'supersaw-1/subsynth-1'
const lead = () => SuperSaw('a3')

describe('what counts from the bar where it was added', () => {
  it('is only what rises once', () => {
    expect(added(lead().modulate('volume', ramp(8)))).toEqual({ [`${LEAD}/volume/0`]: 4 })
    expect(added(lead().modulate('volume', ramp(8, true)))).toStrictEqual({})
    expect(added(lead().modulate('volume', lfo(1)))).toStrictEqual({})
  })

  it('is nothing for a track without a rise next to one that has it', () => {
    const kick = Kick(4).fadeIn(8)
    expect(startsAfter({ song: songOf(kick), starts: {} }, songOf(kick, hats), 4)).toStrictEqual({})
  })

  it('is each of several rises of the same setting', () => {
    expect(added(lead().modulate('cut', ramp(4)).tremolo(4).modulate('cut', ramp(8)))).toEqual({ [`${LEAD}/filter/0`]: 4, [`${LEAD}/filter/1`]: 4 })
  })

  it('stays out of what the song had from the start', () => {
    const rising = lead().swell(8)
    expect(startsAfter({ song: songOf(rising), starts: {} }, songOf(rising, hats), 4)).toStrictEqual({})
  })
})

describe('the rise of a layer', () => {
  it('is its own when it does not play along with the part', () => {
    const own = SubSynth('a1*2').modulate('cut', ramp(8))
    expect(added(lead().modulate('cut', ramp(4)).layer(own))).toEqual({ [`${LEAD}/filter/0`]: 4, [`${SUB}/filter/0`]: 4 })
    expect(added(lead().layer(own.modulate('cut', ramp(2))))).toEqual({ [`${SUB}/filter/0`]: 4, [`${SUB}/filter/1`]: 4 })
  })

  it.each(['volume', 'pan'] as const)('is its own for its %s, next to a filter that it has from the part', setting => {
    const layer = SubSynth().modulate(setting, ramp(8)).layer(Synth())
    expect(added(lead().modulate('cut', ramp(4)).layer(layer))).toEqual({ [`${LEAD}/filter/0`]: 4, [`${SUB}/${setting}/0`]: 4 })
  })
})
