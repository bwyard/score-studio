import type { NotePlan } from '@score/bar-plan'
import { resolveBar } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/index.js'

const trackOf = (song: string, bar = 0) => {
  const [track] = resolveBar(readLiveSong(song), bar).tracks
  if (track === undefined) throw new Error('no track')
  return track
}
const notesOf = (song: string): ReadonlyArray<NotePlan> => trackOf(song).notes

describe('fm6', () => {
  it('changes one operator by its number, by the command of an option, or in a list', () => {
    const wanted = { op2: { ratio: 14, level: 0.5 } }
    expect(trackOf("fm6('a2').op(2, { ratio: 14, level: .5 })").params).toEqual(wanted)
    expect(trackOf("fm6('a2').op2Ratio(14).op2Level(.5)").params).toEqual(wanted)
    expect(trackOf("fm6('a2', { op2: { ratio: 14, level: .5 } })").params).toEqual(wanted)
  })

  it('keeps what an operator had, and the command stays there after others', () => {
    expect(trackOf("fm6('a2').vol(.5).op(1, { ratio: 2 }).res(3).op(1, { wave: 'half' }).op(6, { fixed: 50 })").params)
      .toMatchObject({ op1: { ratio: 2, wave: 'half' }, op6: { fixed: 50 } })
  })

  it('takes the command as part of a sound', () => {
    expect(trackOf("glass = op(2, { ratio: 7 }).algorithm(3)\nfm6('a2').use(glass)").params).toEqual({ op2: { ratio: 7 }, algorithm: 3 })
  })

  it('says what is wrong with an operator', () => {
    expect(() => trackOf("fm6('a2').op(7, { ratio: 2 })")).toThrow('from 1 to 6')
    expect(() => trackOf("fm6('a2').op(1.5, { ratio: 2 })")).toThrow('from 1 to 6')
    expect(() => trackOf("fm6('a2').op(2, { ratio: 99 })")).toThrow('from 0 to 32')
    expect(() => trackOf("fm6('a2').op(2, { speed: 1 })")).toThrow('op2.speed')
    expect(() => trackOf("fm6('a2').sound('tuba')")).toThrow("'epiano', 'bell', 'bass', 'organ', 'brass', 'pluck'")
  })

  it('gives every note or bar an operator of its own', () => {
    expect(notesOf("fm6('a2*2').op2Level('.2 .8')").map(({ params }) => params)).toEqual([undefined, { op2: { level: 0.8 } }])
    expect([0, 1].map(bar => trackOf("fm6('a2').sound('<bell bass>')", bar).params)).toEqual([{ sound: 'bell' }, { sound: 'bass' }])
  })

  it('moves how bright it is and how far it is detuned', () => {
    expect(trackOf("fm6('a2').modIndex(lfo(1)).modulate('detune', lfo(2))").movement?.map(({ setting }) => setting)).toEqual(['index', 'detune'])
  })
})

describe('how hard a note is played', () => {
  it('reaches the FM synths, next to how loud the note is', () => {
    for (const name of ['fm', 'lead', 'fm6']) {
      expect(notesOf(`${name}('a2*2').vel('.5 1')`).map(({ velocity, level }) => [velocity, level]), name).toEqual([[0.5, 0.5], [undefined, undefined]])
    }
  })

  it('is only how loud it is on the others', () => {
    expect(notesOf("synth('a2*2').vel('.5 1')").map(({ velocity, level }) => [velocity, level])).toEqual([[undefined, 0.5], [undefined, undefined]])
  })

  it('does not change with the volume', () => {
    expect(notesOf("fm('a2*2').vol('.5 1')").map(({ velocity }) => velocity)).toEqual([undefined, undefined])
  })

  it('reaches an FM synth in a layer', () => {
    const layer = resolveBar(readLiveSong("synth('a2').vel('.5').layer(fm())"), 0).tracks.find(({ instrument }) => instrument === 'fmsynth')
    expect(layer?.notes[0]).toMatchObject({ velocity: 0.5, level: 0.5 })
  })
})
