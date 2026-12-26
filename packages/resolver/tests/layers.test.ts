import { Arp, Bass303, Bus, Clap909, Intro, Kick909, lfo, noteHz, Pad, Pluck, ramp, readKey, Song, Snare, SubSynth, SuperSaw, Synth, Theremin, Track } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar, startsAfter, unheard } from '../src/index.js'

type Extra = Partial<Omit<SongProps, 'tracks'>>

const songOf = (parts: ReadonlyArray<unknown>, extra: Extra = {}) => Song({ bpm: 120, seed: 7, tracks: parts as SongProps['tracks'], ...extra })
const planOf = (parts: ReadonlyArray<unknown>, bar = 0, extra: Extra = {}) => resolveBar(songOf(parts, extra), bar).tracks
const ids = (parts: ReadonlyArray<unknown>, bar = 0) => planOf(parts, bar).map(({ id }) => id)

const trackIn = (parts: ReadonlyArray<unknown>, id: string, bar = 0) => {
  const track = planOf(parts, bar).find(track => track.id === id)
  if (track === undefined) throw new Error(`no ${id} in ${ids(parts, bar).join(', ')}`)
  return track
}

const hz = (name: string): number => Number(noteHz(name).toPrecision(14))
const pitches = (part: ChainablePart, id: string, bar = 0) => trackIn([part], id, bar).notes.map(({ frequency }) => frequency)
const beats = (part: ChainablePart, id: string, bar = 0) => trackIn([part], id, bar).notes.map(({ beat }) => Math.round(beat * 1000) / 1000)

const LEAD = 'supersaw-1'
const SUB = 'supersaw-1/subsynth-1'
const lead = (text = 'a3 c4') => SuperSaw().pattern(text)

describe('a part with layers', () => {
  it('becomes a bus with one track for each sound', () => {
    const tracks = planOf([Kick909(4).layer(Snare(2), Snare(4)), Snare(1)])
    expect(tracks.map(({ id, instrument, out }) => [id, instrument, out])).toEqual([
      ['kick909-1', 'kick909', 'kick909-1/all'],
      ['kick909-1/snare-1', 'snare', 'kick909-1/all'],
      ['kick909-1/snare-2', 'snare', 'kick909-1/all'],
      ['snare-1', 'snare', undefined],
      ['kick909-1/all', 'bus', undefined],
    ])
    expect(tracks[1]?.notes).toHaveLength(2)
  })

  it('counts layers of its own kind after itself, and uses their names', () => {
    expect(ids([Kick909(4).layer(Kick909(2), Snare(2).name('snap'))])).toEqual(['kick909-1', 'kick909-1/kick909-2', 'kick909-1/snap-1', 'kick909-1/all'])
  })

  it('can have layers with layers', () => {
    const tracks = planOf([Kick909(4).layer(Snare(2).layer(Clap909(2)))])
    expect(tracks.map(({ id, out }) => [id, out])).toEqual([
      ['kick909-1', 'kick909-1/all'],
      ['kick909-1/snare-1', 'kick909-1/snare-1/all'],
      ['kick909-1/snare-1/clap909-1', 'kick909-1/snare-1/all'],
      ['kick909-1/snare-1/all', 'kick909-1/all'],
      ['kick909-1/all', undefined],
    ])
  })

  it('puts what is about the whole on the bus, wherever it is written', () => {
    const mixed = (part: ChainablePart) => part.volume(0.5).pan(0.2).reverb(0.3).send('room', 0.4).fadeIn(4).tremolo(4)
    const after = planOf([mixed(lead().layer(SubSynth()))], 1)
    expect(after).toEqual(planOf([mixed(lead()).layer(SubSynth())], 1))
    const whole = after.find(({ id }) => id === 'supersaw-1/all')
    expect(whole).toMatchObject({ gain: 2, pan: 0.2, fade: { from: 0.25, to: 0.5 }, sends: [{ to: 'room-1', amount: 0.4 }] })
    expect([whole?.effects.length, whole?.movement?.length]).toEqual([1, 1])
    after.filter(({ out }) => out === 'supersaw-1/all').forEach(({ effects, movement, sends, fade, pan }) => {
      expect([effects, movement, sends, fade, pan]).toEqual([[], undefined, undefined, undefined, undefined])
    })
  })

  it('has its level on the bus, on top of the one that every sound has', () => {
    const quiet = [lead().volume(0.5).layer(SubSynth(), Synth().volume(0.8))]
    expect([LEAD, SUB, 'supersaw-1/synth-1', 'supersaw-1/all'].map(id => trackIn(quiet, id).gain)).toEqual([undefined, undefined, 0.8, 2])
  })

  it('keeps what is about its own sound', () => {
    const track = trackIn([Bass303('a2').cut(500).attack(0.1).layer(Kick909(1)).chokeGroup('low')], 'bass-303-1')
    expect(track).toMatchObject({ chokeGroup: 'low', params: { cutoff: 500, envelope: { attack: 0.1 } } })
    expect(trackIn([Bass303('a2').cut(500).attack(0.1).layer(Kick909(1))], 'bass-303-1/all')).toMatchObject({ params: {}, effects: [], notes: [] })
  })

  it('works with Track()', () => {
    const wrapped = [Track(lead().layer(SubSynth()), { volume: 0.5, mute: true })]
    expect(trackIn(wrapped, 'supersaw-1/all')).toMatchObject({ gain: 2, muted: true })
    expect(trackIn(wrapped, SUB)).toMatchObject({ muted: true })
  })
})

describe('a layer without a pattern', () => {
  const both = (part: ChainablePart, id = SUB, bar = 0) => {
    const own = trackIn([part], LEAD, bar).notes
    const its = trackIn([part], id, bar).notes
    return { own, its }
  }

  it.each<[string, ChainablePart]>([
    ['text',              lead('<[a3 c4 . e4] am>')],
    ['a melody',          SuperSaw().notes(['A3', 'C4', 'E4'])],
    ['notes and hits',    SuperSaw().notes(['A3', 'C4']).pattern([1, 0, 1, 1])],
    ['its own pattern',   SuperSaw('A3')],
    ['a function',        SuperSaw('A3').pattern((step, bar) => (step + bar) % 3 === 0 ? 1 : 0)],
    ['scale steps',       lead('0 2 4 7').scale('minor', 'A')],
    ['speed and turns',   lead('a3 c4 e4').fast(3).rev().phase(0.25).stutter(2)],
    ['changes',           lead('a3 c4 e4 g4').every(2, part => part.rev()).sometimes(part => part.fast(2))],
    ['chance',            lead('a3*16').degrade(0.5).humanize(0.02)],
    ['Math.random',       lead('a3*16').apply(steps => steps.map(step => Math.random() < 0.5 ? step : 0))],
    ['a mask and swing',  lead('a3*16').mask('x ~').swing(0.5)],
    ['notes by function', lead('a3 c4 e4').mapNotes(notes => [...notes].reverse())],
    ['pitch as text',     lead('a3*4').pitch('0 3 7 12')],
    ['early',             lead('a3*4').push(20)],
    ['chunks',            lead('a3 c4 e4 g4').chunk(4, part => part.fast(2))],
  ])('plays the same notes: %s', (_name, part) => {
    Array.from({ length: 6 }, (_, bar) => bar).forEach(bar => {
      const { own, its } = both(part.layer(SubSynth()), SUB, bar)
      expect(its.map(({ beat, frequency }) => [beat, frequency])).toEqual(own.map(({ beat, frequency }) => [beat, frequency]))
    })
    expect(both(part.layer(SubSynth())).own.length).toBeGreaterThan(0)
  })

  it('counts its octave and pitch from there', () => {
    const part = lead('a3').octave(1).pitch(2)
    expect(pitches(part.layer(SubSynth().octave(-1)), SUB)).toEqual([hz('B3')])
    expect(pitches(part.layer(SubSynth().pitch(-2)), SUB)).toEqual([hz('A4')])
    expect(pitches(lead('a3*2').pitch('0 3').layer(SubSynth().pitch(12)), SUB)).toEqual([hz('A4'), hz('C5')])
  })

  it('takes changes of its own from there', () => {
    const part = lead('a3 c4').octave(1).layer(SubSynth().every(2, layer => layer.rev().octave(-1)))
    expect(pitches(part, SUB, 0)).toEqual([hz('C4'), hz('A3')])
    expect(pitches(part, SUB, 1)).toEqual([hz('A4'), hz('C5')])
  })

  it('multiplies speeds, and adds what is early and late', () => {
    expect(beats(lead('a3 c4').layer(SubSynth().fast(2)), SUB)).toEqual([0, 1, 2, 3])
    const [own, late] = [LEAD, SUB].map(id => trackIn([lead('a3').lay(20).layer(SubSynth().lay(30))], id).notes[0]?.beat ?? 0)
    expect([own, late]).toEqual([0.04, 0.1])
  })

  it('waits for the earliest layer', () => {
    const tracks = [lead('a3').layer(SubSynth().push(50)), Kick909(1)]
    expect(['supersaw-1/subsynth-1', LEAD, 'kick909-1'].map(id => trackIn(tracks, id).notes[0]?.beat)).toEqual([0, 0.1, 0.1])
  })

  it('takes the level and place that text gives each note', () => {
    const notes = trackIn([lead('a3*2').vel('1 .5').pan('-1 1').layer(SubSynth().vel('.5 .5'))], SUB).notes
    expect(notes.map(({ level, pan }) => [level, pan])).toEqual([[0.5, -1], [0.25, 1]])
  })

  it('takes the filter and what moves it, unless it has its own', () => {
    const part = lead().cut(700).res(4).modulate('cut', lfo(1))
    expect(trackIn([part.layer(SubSynth())], SUB)).toMatchObject({ params: { filter: { frequency: 700, Q: 4 } }, movement: [{ setting: 'filter' }] })
    expect(trackIn([part.layer(SubSynth().cut(200))], SUB).params['filter']).toEqual({ frequency: 200, Q: 4 })
    const text = trackIn([lead('a3*2').cut('500 1000').layer(SubSynth(), Synth().cut(300))], SUB)
    expect(text.notes.map(({ filter = 0 }) => filter)).toEqual([0, 1])
    expect(trackIn([lead('a3*2').cut('500 1000').layer(Synth().cut(300))], 'supersaw-1/synth-1').notes.every(({ filter }) => filter === undefined)).toBe(true)
  })

  it('plays only the rhythm on a drum, one hit for a chord', () => {
    expect(beats(lead('am c g f').layer(Clap909()), 'supersaw-1/clap909-1')).toEqual([0, 1, 2, 3])
    expect(trackIn([lead('am c').layer(Clap909())], 'supersaw-1/clap909-1').notes[0]).toEqual({ beat: 0 })
    expect(beats(SuperSaw().notes(['A3', '-', 'C4', '-']).layer(Clap909()), 'supersaw-1/clap909-1')).toHaveLength(8)
  })

  it('plays its own notes in the rhythm when it has some', () => {
    expect(pitches(Kick909(4).layer(SubSynth().note('a1')), 'kick909-1/subsynth-1')).toEqual(Array.from({ length: 4 }, () => hz('A1')))
    expect(pitches(lead('am c').layer(SubSynth().notes(['a1', 'c2'])), SUB)).toEqual([hz('A1'), hz('C2')])
  })

  it('plays an arpeggio along, whatever the instrument', () => {
    const arp = Arp(['A3', 'C4', 'E4']).pattern('x*8')
    const bars = [0, 1, 2]
    const tune = (id: string) => bars.map(bar => pitches(arp.layer(Pluck(), SubSynth()), id, bar))
    expect(tune('arp-1/pluck-1')).toEqual(tune('arp-1'))
    expect(tune('arp-1/subsynth-1')).toEqual(tune('arp-1'))
    expect(trackIn([arp.layer(Clap909())], 'arp-1/clap909-1')).toMatchObject({ params: {} })
  })

  it('rests with an arpeggio, also when it only has the rhythm', () => {
    const make = (props: Record<string, unknown> = {}) => Arp({ notes: ['A3', '-', 'E4'], ...props })
    const layers = [Clap909(), SubSynth().notes(['a1']), Pluck()]
    const changes = [make(), make({ mode: 'pingpong' }), make({ mode: 'random', rate: 2 }), make().pattern('x*7'), make().degrade(0.3), Arp(['am', '-']), make().every(2, arp => arp.fast(2))]
    changes.forEach(arp => {
      const part = arp.layer(...layers)
      Array.from({ length: 4 }, (_, bar) => bar).forEach(bar => {
        const own = beats(part, 'arp-1', bar)
        ;['clap909-1', 'subsynth-1', 'pluck-1'].forEach(layer => { expect(beats(part, `arp-1/${layer}`, bar)).toEqual(own) })
      })
    })
    expect(beats(make().layer(Clap909()), 'arp-1/clap909-1').slice(0, 4)).toEqual([0, 0.5, 0.75, 1.25])
  })

  it('rests with an arpeggio inside a layer, and not when it has a rhythm of its own', () => {
    const arp = Arp(['A3', '-', 'E4'])
    const nested = arp.layer(Clap909().layer(Snare()))
    expect(beats(nested, 'arp-1/clap909-1/snare-1', 1)).toEqual(beats(nested, 'arp-1', 1))
    expect(beats(arp.layer(Clap909(4)), 'arp-1/clap909-1')).toEqual([0, 1, 2, 3])
  })

  it('plays a drum inside a layer that plays an arpeggio along', () => {
    const part = Arp(['A3', '-', 'E4']).layer(Pluck().layer(Clap909(), SubSynth().note('a1'), Pluck()))
    ;[0, 1].forEach(bar => {
      const own = beats(part, 'arp-1', bar)
      ;['clap909-1', 'subsynth-1', 'pluck-2'].forEach(layer => { expect(beats(part, `arp-1/pluck-1/${layer}`, bar)).toEqual(own) })
      expect(pitches(part, 'arp-1/pluck-1/pluck-2', bar)).toEqual(pitches(part, 'arp-1', bar))
    })
  })

  it('holds a note of its own through the rests of an arpeggio', () => {
    const part = Arp(['-', 'A3', 'E4']).layer(Theremin().note('a1'))
    expect([0, 1].map(bar => beats(part, 'arp-1/theremin-1', bar))).toEqual([[0], [0]])
  })

  it('keeps to the chord of an arpeggio, also with one voice', () => {
    const arp = Arp(['am', 'f']).pattern('x*8').layer(Bass303())
    expect(pitches(arp, 'arp-1')).toEqual(['A3', 'C4', 'E4', 'F3', 'A3', 'C4', 'A3', 'C4'].map(hz))
    expect(pitches(arp, 'arp-1/bass-303-1')).toEqual(['A2', 'A2', 'A2', 'F2', 'F2', 'F2', 'A2', 'A2'].map(hz))
  })

  it('holds its own number of notes in a chord', () => {
    expect(trackIn([lead('am').layer(Bass303())], 'supersaw-1/bass-303-1').notes.map(({ frequency }) => frequency)).toEqual([hz('A2')])
  })

  it('plays along with a held note', () => {
    expect(pitches(Theremin().note('a3').layer(SubSynth()), 'theremin-1/subsynth-1')).toEqual([hz('A3')])
    expect(pitches(Theremin().layer(SubSynth()), 'theremin-1/subsynth-1')).toEqual(pitches(Theremin(), 'theremin-1'))
  })
})

describe('a layer with a pattern', () => {
  it('goes its own way', () => {
    const part = Kick909(4).fast(2).cut(300).layer(SubSynth().pattern('a1 c2'))
    expect(beats(part, 'kick909-1/subsynth-1')).toEqual([0, 2])
    expect(trackIn([part], 'kick909-1/subsynth-1').params['filter']).toBeUndefined()
  })
})

describe('a copy', () => {
  it('is the part so far, changed by a function', () => {
    const part = lead('a3 c4').volume(0.5).reverb(0.3).layer(copy => copy.octave(1).pan(0.4))
    expect(pitches(part, 'supersaw-1/supersaw-2')).toEqual([hz('A4'), hz('C5')])
    expect(trackIn([part], 'supersaw-1/supersaw-2')).toMatchObject({ pan: 0.4, effects: [] })
    expect(trackIn([part], 'supersaw-1/supersaw-2').gain).toBeUndefined()
  })

  it('keeps the pattern an instrument has by itself', () => {
    const part = SuperSaw('A3').every(2, copy => copy.rev()).layer(copy => copy)
    expect([0, 1].map(bar => beats(part, 'supersaw-1/supersaw-2', bar))).toEqual([0, 1].map(bar => beats(part, LEAD, bar)))
  })

  it('leaves what a change does to the whole to the whole', () => {
    const part = lead('a3 c4').every(2, copy => copy.rev().volume(0.5).room()).chunk(2, copy => copy.fast(2)).layer(copy => copy.octave(1))
    const copy = trackIn([part], 'supersaw-1/supersaw-2')
    expect([copy.gain, copy.effects]).toEqual([undefined, []])
    expect(copy.notes.map(({ beat, frequency = 0 }) => [beat, frequency / 2])).toEqual(trackIn([part], LEAD).notes.map(({ beat, frequency }) => [beat, frequency]))
    expect(trackIn([part], 'supersaw-1/all')).toMatchObject({ gain: 2 })
  })
})

describe('layers that come and go', () => {
  const part = Kick909(4).every(2, kick => kick.layer(Clap909(2)))
  it('keep their track, so that they ring out', () => {
    expect(ids([part], 0)).toEqual(ids([part], 1))
    expect([0, 1].map(bar => trackIn([part], 'kick909-1/clap909-1', bar).notes.length)).toEqual([2, 0])
  })

  it('keep silent when they only hold a note', () => {
    const held = Kick909(4).every(2, kick => kick.layer(Theremin().note('a3')))
    expect([0, 1].map(bar => trackIn([held], 'kick909-1/theremin-1', bar).notes.length)).toEqual([4, 0].map(count => Math.min(count, 1)))
  })
})

describe('the rest of the song', () => {
  const stack = lead().name('lead').layer(SubSynth(), Clap909().name('snap'))
  const muted = (parts: ReadonlyArray<unknown>, extra: Extra = {}) =>
    Object.fromEntries(planOf(parts, 0, extra).map(({ id, muted }) => [id, muted]))

  it('ducks under every sound of it, or under one', () => {
    const sources = (source: string | ChainablePart) => trackIn([stack, Pad('a3').duckWith(source)], 'pad-1').duck?.sources
    expect(sources('lead')).toEqual(['lead-1', 'lead-1/subsynth-1', 'lead-1/snap-1'])
    expect(sources(stack)).toEqual(sources('lead'))
    expect(sources('snap')).toEqual(['lead-1/snap-1'])
    expect(sources('supersaw')).toEqual(sources('lead'))
  })

  it('goes through buses as one', () => {
    expect(trackIn([stack, Bus('lead').name('all')], 'lead-1/all').out).toBe('all-1')
    expect(trackIn([stack, Bus('lead').name('all')], 'lead-1/snap-1').out).toBe('lead-1/all')
    expect(trackIn([stack.to('all'), Bus().name('all')], 'lead-1/all').out).toBe('all-1')
    expect(unheard(songOf([Kick909(4).to('lead'), stack]))).toEqual(["kick909-1: there is no bus called 'lead'"])
  })

  it('is silent and alone as one', () => {
    expect(muted([stack.mute()])['lead-1/all']).toBe(true)
    expect(muted([stack.solo(), Kick909(4)])).toMatchObject({ 'lead-1/snap-1': false, 'lead-1': false, 'lead-1/all': false, 'kick909-1': true })
    expect(muted([stack, Kick909(4).solo()])).toMatchObject({ 'lead-1/snap-1': true, 'lead-1': true })
  })

  it('comes in with its section', () => {
    const kick = Kick909(4)
    const sections = (tracks: ReadonlyArray<unknown>) => ({ arrangement: [Intro(4, tracks as Parameters<typeof Intro>[1])] })
    expect(muted([stack, kick], sections([kick]))).toMatchObject({ 'lead-1/snap-1': true, 'lead-1': true, 'kick909-1': false })
    expect(muted([stack, kick], sections([stack]))).toMatchObject({ 'lead-1/snap-1': false, 'lead-1': false, 'kick909-1': true })
  })

  it('goes on with a swell and a sweep when a layer is added', () => {
    const rising = lead().swell(8).modulate('cut', ramp(8))
    const starts = startsAfter({ song: songOf([Kick909(4)]), starts: {} }, songOf([rising]), 4)
    expect(startsAfter({ song: songOf([rising]), starts }, songOf([rising.layer(SubSynth())]), 6)).toEqual(starts)
  })

  it('plays numbers in the key of the song', () => {
    expect(readKey('a minor')).toBeDefined()
    const notes = planOf([lead('0 2').layer(Bass303())], 0, { key: 'a minor' }).map(({ notes }) => notes[0]?.frequency)
    expect(notes.slice(0, 2)).toEqual([hz('A3'), hz('A2')])
  })

  it('says when a layer asks for a bus of its own', () => {
    expect(unheard(songOf([lead().layer(SubSynth().to('room'))]))).toEqual([`${SUB}: .to() does nothing on a layer, which goes where the whole goes`])
  })

  it('changes nothing for a song without layers', () => {
    expect(ids([lead(), Kick909(4)])).toEqual(['supersaw-1', 'kick909-1'])
  })
})

describe('mistakes', () => {
  it.each<[string, unknown, RegExp]>([
    ['no part',                  4,                /not a part/],
    ['nothing',                  undefined,        /not a part/],
    ['a function without part',  () => 4,          /not a part/],
    ['a bus',                    Bus('kick'),      /bus cannot be a layer/],
  ])('explains %s', (_name, given, message) => { expect(() => lead().layer(given as never)).toThrow(message) })
})
