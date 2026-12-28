import { Claves808, Clap808, Conga808, Cymbal808, Maracas808, Rimshot808, Snare, Snare808, Tom808 } from '@score/dsl'
import { resolveBar } from '@score/resolver'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '../src/index.js'

const trackOf = (song: string) => {
  const [track] = resolveBar(readLiveSong(song), 0).tracks
  if (track === undefined) throw new Error('no track')
  return track
}

describe('the drums of a TR-808', () => {
  it.each([
    ["snare808('x').decay(.3).brightness(.8).snappy(.2)", 'snare808', { decay: 0.3, brightness: 0.8, snappy: 0.2 }],
    ["clap808('x').decay(.4).tone(2000)", 'clap808', { decay: 0.4, tone: 2000 }],
    ["tom808('x').sound('low').decay(.3).pitchFrom(7).pitchFall(.1)", 'tom808', { sound: 'low', decay: 0.3, pitchFrom: 7, pitchFall: 0.1 }],
    ["conga808('x').sound('high').decay(.3).pitchFrom(7).pitchFall(.2)", 'conga808', { sound: 'high', decay: 0.3, pitchFrom: 7, pitchFall: 0.2 }],
    ["rim808('x').decay(.03)", 'rimshot808', { decay: 0.03 }],
    ["claves('x').decay(.06)", 'claves808', { decay: 0.06 }],
    ["maracas('x').decay(.05)", 'maracas808', { decay: 0.05 }],
    ["cymbal('x').decay(1).brightness(.9)", 'cymbal808', { decay: 1, brightness: 0.9 }],
  ])('have a command for every setting: %s', (song, instrument, params) => {
    expect([trackOf(song).instrument, trackOf(song).params]).toEqual([instrument, params])
  })

  it.each([
    [Snare808, 'snare808'], [Clap808, 'clap808'], [Tom808, 'tom808'], [Conga808, 'conga808'], [Rimshot808, 'rimshot808'],
    [Claves808, 'claves808'], [Maracas808, 'maracas808'], [Cymbal808, 'cymbal808'],
  ])('take their options in a song with imports: %o', (make, instrument) => {
    expect(make({ decay: 0.3 })).toMatchObject({ instrumentType: instrument, props: { decay: 0.3 } })
  })

  it('are a model of the snare too', () => {
    expect(Snare(2).model('808').instrumentType).toBe('snare808')
  })

  it('play low, middle and high toms in one line', () => {
    expect(trackOf("tom808('x*3').sound('high mid low')").notes.map(({ params }) => params)).toEqual([undefined, { sound: 'mid' }, { sound: 'low' }])
  })

  it.each([
    ["snare808('x').snappy(2)", 'from 0 to 1'],
    ["tom808('x').sound('floor')", "'low', 'mid', 'high'"],
    ["cymbal('x').brightness(lfo(1))", 'cannot move by itself'],
  ])('say what is wrong: %s', (song, help) => {
    expect(() => trackOf(song)).toThrow(help)
  })
})
