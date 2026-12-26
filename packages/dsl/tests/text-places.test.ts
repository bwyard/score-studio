import { describe, expect, it } from 'vitest'
import { onlyHits, placeInText, readPhrase, shiftedPhrase } from '../src/notation.js'
import type { Phrase } from '../src/notation.js'
import { mirroredPhrase, reversedPhrase } from '../src/notation.js'

/** What is written at the place of each event, in the order they sound. */
const written = ({ events }: Phrase): ReadonlyArray<string | undefined> => events.map(event => {
  const place = placeInText(event)
  return place?.text.slice(place.from, place.to)
})

describe('finding what was written for an event', () => {
  it('finds each word', () => {
    expect(written(readPhrase('a2 ~ c3 [a2 e3]'))).toEqual(['a2', 'c3', 'a2', 'e3'])
    expect(placeInText(readPhrase(' x ~ a2').events[1]!)).toEqual({ text: ' x ~ a2', from: 5, to: 7 })
  })

  it('finds each mark in a row', () => {
    const places = readPhrase('x--x').events.map(placeInText)
    expect(places.map(place => place?.from)).toEqual([0, 3])
    expect(readPhrase('<x-x ~>').events.map(event => placeInText(event)?.from)).toEqual([1, 3])
  })

  it('finds the one word that plays many times', () => {
    expect(written(readPhrase('x*4'))).toEqual(['x', 'x', 'x', 'x'])
    expect(written(readPhrase('a2(3,8)'))).toEqual(['a2', 'a2', 'a2'])
    expect(written(readPhrase('x?0.3 ~'))).toEqual(['x'])
  })

  it('still finds it when the phrase was turned round, moved or made into hits', () => {
    const phrase = readPhrase('a2 c3 e3 ~')
    expect(written(reversedPhrase(phrase))).toEqual(['e3', 'c3', 'a2'])
    expect(written(mirroredPhrase(phrase))).toEqual(['a2', 'c3', 'e3', 'e3', 'c3', 'a2'])
    expect(written(shiftedPhrase(phrase, 4))).toEqual(['a2', 'c3', 'e3'])
    expect(written(onlyHits(phrase))).toEqual(['a2', 'c3', 'e3'])
  })

  it('knows nothing about an event that was not written', () => {
    expect(placeInText({ at: 0, length: 1, value: 1 })).toBeUndefined()
  })
})
