import { entryOf, search } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { MUSICIANS } from '../src/musicians.js'

const found = (text: string): ReadonlyArray<string> => search(text).map(({ id }) => id)

describe('search', () => {
  it.each([
    ['its name', 'kick', 'kick'],
    ['its name in capitals', 'KICK', 'kick'],
    ['the start of its name', 'pali', '.palindrome'],
    ['its name in two words', 'swell with', '.swellWith'],
    ['its name with a dot', '.cut', '.cut'],
    ['its name with brackets', 'cut()', '.cut'],
    ['what it does', 'backwards', '.rev'],
    ['words from its sentence', 'comb filter jet', '.flange'],
    ['what musicians call it', 'louder', '.vol'],
    ['two words of musicians', 'filter sweep', '.cut'],
    ['four words of musicians', 'four on the floor', 'kick'],
    ['words of musicians between others', 'how do i make a filter sweep', '.cut'],
    ['a machine', '909', 'kick909'],
    ['a word in another form', 'echoes', '.echo'],
    ['a missing letter', 'snre', 'snare'],
    ['a swapped letter', 'snaer', 'snare'],
    ['another letter', 'krash', 'crash'],
    ['a letter too many', 'reverbb', '.reverb'],
    ['two mistakes in a long word', 'compresor', '.compressor'],
    ['a mistake in what musicians say', 'portamneto', '.glide'],
    ['text notation', 'chance', '.stepProb'],
  ])('finds a word by %s', (_name, text, first) => { expect(found(text)[0]).toBe(first) })

  it.each(['louder', 'echo', 'filter sweep', 'kick', 'faster', 'side chain', 'pan'])('has the best for %s in the first three', text => {
    const best = { louder: '.vol', echo: '.echo', 'filter sweep': '.cut', kick: 'kick', faster: '.fast', 'side chain': '.duck', pan: '.pan' }[text]
    expect(found(text).slice(0, 3)).toContain(best)
  })

  it.each([['ohat09', 'ohat909'], ['kick99', 'kick909'], ['bas808', 'bass808']])('takes %s for the nearest word, %s', (text, first) => { expect(found(text)[0]).toBe(first) })

  it.each([['crash', 'Crash'], ['ride', 'Ride'], ['snare909', 'Snare909']])('puts %s of live songs before %s of songs with imports, which examples use more', (live, imported) => {
    expect(entryOf(imported)?.uses ?? 0).toBeGreaterThan(entryOf(live)?.uses ?? 0)
    expect(found(live).slice(0, 2)).toEqual([live, imported])
  })

  it.each(['', '   ', '?!', 'xqzwvk'])('finds nothing for %j', text => { expect(search(text)).toEqual([]) })

  it('counts every word of a question', () => {
    // Each of the two is the best for one of the words, and a pad is good for both.
    expect(found('slow')[0]).not.toBe('pad')
    expect(found('chords')[0]).not.toBe('pad')
    expect(found('slow chords')[0]).toBe('pad')
    expect(found('slow chords')).toEqual(expect.arrayContaining(['.slow', 'chord']))
  })

  it.each([
    ['high pass filter', '.lowcut'], ['low pass filter', '.cut'], ['sidechain the bass to the kick', '.duck'], ['slowly open the filter', '.cut'], ['load a sound file', 'sample'], ['how do i change the tempo', 'bpm'], ['every 4 bars', '.every'], ['octave down', '.oct'], ['change key', 'key'],
    ['filter sweep and reverb', '.cut'], ['make the kick louder', '.vol'], ['echo on the snare', '.echo'], ['mute the bass', '.mute'], ['snare roll', '.stutter'],
  ])('answers %s with %s', (question, first) => { expect(found(question)[0]).toBe(first) })

  it.each([
    ['snair', 'snare'], ['arpegio', 'arp'], ['compresion', '.compressor'], ['distorsion', '.distortion'], ['tremelo', '.tremolo'], ['polyrythm', 'polyrhythm'], ['symbal', 'cymbal'], ['krash', 'crash'],
  ])('reads %s as a mistake for %s', (word, first) => { expect(found(word)[0]).toBe(first) })

  it.each([['glitch', '.pitch'], ['save', '.wave'], ['midi', '.eq'], ['choir', 'chord'], ['pass', 'bass'], ['laid', 'pad'], ['vocal', '.tone']])('does not read %s as a mistake', (word, wrong) => { expect(found(word)).not.toContain(wrong) })
  it('finds nothing for what the language does not have', () => { expect([...found('save'), ...found('vocal')]).toEqual([]) })

  it('takes a common word for what it is when there is no other', () => {
    expect(found('open')[0]).toBe('.open')
    expect(found('bars').length).toBeGreaterThan(0)
  })

  it('finds each entry once', () => {
    const ids = found('the pattern')
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('finds small words when there is nothing else', () => { expect(found('to')[0]).toBe('.to') })

  it.each([...MUSICIANS])('knows %s', (words, ids) => {
    expect(ids.filter(id => entryOf(id) === undefined)).toEqual([])
    expect(found(words)).toEqual(expect.arrayContaining([...ids]))
  })
})
