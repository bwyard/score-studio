import { Bass303, Bus, HiHat, Kick, Kick909, Song } from '@score/dsl'
import type { ChainablePart, SongDefinition, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { unheard } from '../src/index.js'

const songOf = (...tracks: ReadonlyArray<ChainablePart>): SongDefinition => Song({ bpm: 120, seed: 7, tracks: tracks as unknown as SongProps['tracks'] })

describe('a change in .chunk() that is heard', () => {
  it.each<readonly [string, (piece: ChainablePart) => ChainablePart]>([
    ['fast', piece => piece.fast(2)],
    ['degrade', piece => piece.degrade(0.5)],
    ['humanize', piece => piece.humanize(0.02)],
    ['swing', piece => piece.swing(0.4)],
    ['stutter', piece => piece.stutter(2)],
    ['mask', piece => piece.mask([1, 0])],
    ['push', piece => piece.push(20)],
    ['stepProb', piece => piece.stepProb([0.5])],
    ['stretch', piece => piece.stretch(2)],
    ['phase', piece => piece.phase(0.5)],
    ['notes', piece => piece.notes(['c3'])],
    ['mapNotes', piece => piece.mapNotes(notes => [...notes].reverse())],
    ['scale', piece => piece.scale('minor', 'a')],
    ['pitch', piece => piece.pitch(3)],
    ['octave', piece => piece.octave(1)],
    ['dur', piece => piece.dur(0.1)],
    ['volume', piece => piece.volume(0.2)],
    ['pan', piece => piece.pan(0.5)],
    ['mute', piece => piece.mute()],
    ['glide', piece => piece.glide(0.2)],
    ['attack', piece => piece.attack(0.1)],
    ['text for each bar', piece => piece.glide('<.1 .2>')],
    ['text for each note', piece => piece.vel('1 .5')],
    ['a setting for each note', piece => piece.glide('.1 .2')],
    ['color', piece => piece.color('#f0a')],
  ])('%s is not in the list', (_, change) => {
    expect(unheard(songOf(Bass303('a2*4').chunk(4, change)))).toEqual([])
  })
})

describe('a change in .chunk() that belongs to the whole bar', () => {
  it.each<readonly [string, (piece: ChainablePart) => ChainablePart]>([
    ['.fadeIn()', piece => piece.fadeIn(2)],
    ['.fadeOut()', piece => piece.untilBar(8).fadeOut(2)],
    ['.to()', piece => piece.to('drums')],
    ['.duck()', piece => piece.duck('kick')],
    ['another instrument', piece => piece.model('808')],
  ])('%s is in the list by that name', (what, change) => {
    const lines = unheard(songOf(Kick('x*4').chunk(4, change), Bus('drums')))
    expect(lines).toContain(`kick-1: ${what} in .chunk() does nothing, as it belongs to the whole bar`)
  })

  it('is not the tone of a drum', () => {
    expect(unheard(songOf(Kick909(4).chunk(4, piece => piece.tone(900))))).toEqual([])
  })
})

describe('a part that ducks for one that is not there', () => {
  const ducks = (source: Parameters<ChainablePart['duckWith']>[0]) => unheard(songOf(Bass303('a2').duckWith(source)))
  const line = (name: string) => [`bass-303-1: there is no '${name}' track to follow, so it does not duck`]

  it('calls it by its name, and by its instrument when it has none', () => {
    expect(ducks('boom')).toEqual(line('boom'))
    expect(ducks(Kick909(4).name('boom'))).toEqual(line('boom'))
    expect(ducks(Kick909(4))).toEqual(line('kick909'))
  })
})

describe('sections with tracks that are not there', () => {
  const live = (extra: Partial<SongDefinition>): SongDefinition => ({ ...songOf(HiHat(4)), ...extra })
  const section = (sectionType: string, rest: object) => ({ _type: 'SectionDefinition', sectionType, bars: 4, tracks: [], ...rest })
  const arrangement = (...sections: ReadonlyArray<object>) => live({ arrangement: sections as unknown as SongDefinition['arrangement'] })

  it('has a line for each name in each section', () => {
    expect(unheard(arrangement(section('intro', { missing: ['pad', 'pad', 'lead'] }), section('drop', { missing: ['pad'] }), section('outro', {})))).toEqual([
      'intro: there is no track called pad', 'intro: there is no track called lead', 'drop: there is no track called pad',
    ])
  })

  it('says which track a layer belongs to', () => {
    const sub = { name: 'sub', of: 'lead' }
    expect(unheard(arrangement(section('drop', { layers: [sub, sub] })))).toEqual(['drop: sub is a layer of lead, so only lead can be in a section'])
  })

  it('has a line for each name that is missing in the whole song', () => {
    expect(unheard(live({ missing: ['pad', 'pad', 'lead'] }))).toEqual(['there is no track called pad', 'there is no track called lead'])
  })
})
