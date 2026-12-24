import { Arp, Bass303, Bus, Clap909, HiHat, Kick909, Pad, Pluck, ramp, Song, SubSynth, SuperSaw, Synth, Theremin } from '@score/dsl'
import type { ChainablePart, SongProps } from '@score/dsl'
import type { NotePlan, TrackPlan } from '@score/bar-plan'
import { findInstrument } from '@score/instruments'
import { describe, expect, it } from 'vitest'
import { resolveBar, startsAfter, unheard } from '../src/index.js'
import type { Starts } from '../src/index.js'

const songOf = (...parts: ReadonlyArray<ChainablePart>) => Song({ bpm: 120, seed: 7, tracks: parts as unknown as SongProps['tracks'] })
const planOf = (part: ChainablePart, bar = 0, starts: Starts = {}) => resolveBar(songOf(part), bar, starts).tracks

const find = (tracks: ReadonlyArray<TrackPlan>, id: string): TrackPlan => {
  const track = tracks.find(one => one.id === id)
  if (track === undefined) throw new Error(`no ${id} in ${tracks.map(one => one.id).join(', ')}`)
  return track
}

const round = (value: number): number => Math.round(value * 1e6) / 1e6
const gainOf = ({ gain, instrument }: TrackPlan): number => gain ?? findInstrument(instrument)?.gain ?? 1

/** How loud a note is once it has gone through everything its track is in. */
const loudness = (tracks: ReadonlyArray<TrackPlan>, track: TrackPlan, { level = 1 }: NotePlan): number => {
  const through = (one: TrackPlan): number => one.muted ? 0 : gainOf(one) * (one.out === undefined ? 1 : through(find(tracks, one.out)))
  return round(level * through(track))
}
const levels = (part: ChainablePart, id: string, bar = 0): ReadonlyArray<number> => {
  const tracks = planOf(part, bar)
  const track = find(tracks, id)
  return track.notes.map(note => loudness(tracks, track, note))
}

const LEAD = 'supersaw-1'
const SUB = 'supersaw-1/subsynth-1'
const lead = () => SuperSaw('a3*4')
const pitches = (part: ChainablePart, id: string, bar = 0) => find(planOf(part, bar), id).notes.map(({ frequency }) => frequency)

describe('the level of a part with layers', () => {
  it.each<[string, (part: ChainablePart) => ChainablePart]>([
    ['no volume',       part => part],
    ['a number',        part => part.volume(0.6)],
    ['text',            part => part.volume('.2 .8')],
    ['text with rests', part => part.volume(0.5).volume('~ .8')],
    ['velocity',        part => part.volume(0.6).vel('1 .5')],
    ['chunk',           part => part.volume(0.6).chunk(4, piece => piece.volume(0.1))],
    ['chunk, unset',    part => part.chunk(4, piece => piece.volume(0.1))],
    ['from silence',    part => part.volume(0).chunk(4, piece => piece.volume(1))],
    ['every',           part => part.every(1, one => one.volume(0.3))],
  ])('is what it was without them, and moves them by as much: %s', (_name, change) => {
    const alone = levels(change(lead()), LEAD)
    const layered = change(lead()).layer(SubSynth(), copy => copy)
    expect(levels(layered, LEAD)).toEqual(alone)
    // All three have the same level of their own, so they stay as loud as each other.
    expect(levels(layered, SUB)).toEqual(alone)
    expect(levels(layered, 'supersaw-1/supersaw-2')).toEqual(alone)
  })

  it('is the same for all of them when text takes the place of a number', () => {
    const part = lead().volume(0.1).every(2, one => one.volume('.1 .1')).layer(SubSynth())
    const gains = [0, 1].map(bar => planOf(part, bar).map(({ id, gain }) => [id, gain]))
    expect(gains[0]).toEqual(gains[1])
  })

  it('reaches layers that have their own pattern', () => {
    expect(levels(lead().volume('.2 .8').layer(SubSynth('a1*2')), SUB)).toEqual([0.2, 0.8])
  })

  it('can be far above what the instrument has by itself', () => {
    expect(levels(HiHat('x*4').volume(0.1).chunk(4, piece => piece.volume(2)), 'hihat-1')).toEqual([2, 0.1, 0.1, 0.1])
  })
})

describe('the place of a piece', () => {
  it('is where it says, for the part and its layers', () => {
    const part = lead().pan(0.5).chunk(4, piece => piece.pan(-0.5)).layer(SubSynth())
    const tracks = planOf(part)
    expect(find(tracks, 'supersaw-1/all').pan).toBe(0)
    ;[LEAD, SUB].forEach(id => { expect(find(tracks, id).notes.map(({ pan }) => pan)).toEqual([-0.5, 0.5, 0.5, 0.5]) })
  })

  it('stays between the sides', () => {
    const part = lead().pan('.8 -.8').layer(SubSynth().pan('.8 -.8'))
    expect(find(planOf(part), SUB).notes.map(({ pan }) => pan)).toEqual([1, 1, -1, -1])
  })
})

describe('what a layer sends', () => {
  const sending = (change: (part: ChainablePart) => ChainablePart) => change(lead().layer(SubSynth().send('room', 0.5)))
  const sent = (part: ChainablePart, bar = 0) => find(planOf(part, bar), SUB)
  const amount = (part: ChainablePart, bar = 0) => sent(part, bar).sends?.[0]?.amount

  it('goes down with the whole', () => {
    expect(amount(sending(part => part))).toBe(0.5)
    expect(amount(sending(part => part.volume(0.125)))).toBe(0.25)
    expect(amount(sending(part => part.fadeIn(4)), 1)).toBeCloseTo(0.5 * 0.375)
  })

  it('stops when the whole is silent', () => {
    expect(sent(sending(part => part.mute())).muted).toBe(true)
    expect(sent(sending(part => part.fromBar(4))).muted).toBe(true)
    expect(sent(sending(part => part.fromBar(4)), 4).muted).toBe(false)
    expect(sent(sending(part => part.untilBar(4)), 4).muted).toBe(true)
  })
})

describe('a layer in a silent part', () => {
  it('is muted however deep it is, so that nothing ducks under it', () => {
    const part = lead().layer(SubSynth().layer(Kick909(4)))
    const { tracks } = resolveBar(songOf(part.mute(), Pad('a3').duckWith('supersaw')), 0)
    expect(tracks.filter(({ id }) => id.startsWith('supersaw-1')).every(({ muted }) => muted)).toBe(true)
  })

  it('plays no notes when the layer around it is away', () => {
    const part = lead().every(2, one => one.layer(SubSynth().layer(Clap909(4))))
    const id = 'supersaw-1/subsynth-1/clap909-1'
    expect([0, 1].map(bar => find(planOf(part, bar), id).notes.length)).toEqual([4, 0])
  })
})

describe('pitch', () => {
  it('adds up, also when both are text', () => {
    const part = lead().pitch('0 12').layer(SubSynth().pitch('0 12 0 12'))
    expect(pitches(part, SUB)).toEqual([220, 440, 440, 880])
  })

  it('goes through every layer', () => {
    expect(pitches(lead().octave(1).layer(SubSynth().pitch(12).layer(Synth().octave(1))), `${SUB}/synth-1`)[0]).toBe(1760)
  })
})

describe('changes in changes', () => {
  const beats = (part: ChainablePart, bar: number) => planOf(part, bar)[0]?.notes.map(({ beat }) => beat)
  const hats = HiHat('x*2')

  it('work for every() in every()', () => {
    const part = hats.every(2, one => one.every(4, two => two.fast(2)))
    expect([0, 1, 2, 4].map(bar => beats(part, bar)?.length)).toEqual([4, 2, 2, 4])
  })

  it('work for every() in chunk()', () => {
    const part = hats.chunk(2, piece => piece.every(4, one => one.fast(2)))
    expect([0, 2, 4].map(bar => beats(part, bar))).toEqual([[0, 1, 2], [0, 2], [0, 1, 2]])
  })

  it('cannot go on for ever, and say so once', () => {
    const again = (part: ChainablePart): ChainablePart => part.every(1, again)
    expect(() => hats.every(1, again)).toThrow(/^(?!.*does not work.*does not work).*does not work/)
  })

  it('are named when they do nothing', () => {
    const problems = (part: ChainablePart) => unheard(songOf(part))
    expect(problems(hats.chunk(2, piece => piece.chunk(2, one => one.fast(2))))).toEqual(['hihat-1: .chunk() in .chunk() does nothing, as it belongs to the whole bar'])
    expect(problems(hats.chunk(2, piece => piece.name('other')))).toEqual(['hihat-1: .name() in .chunk() does nothing, as it belongs to the whole bar'])
    expect(problems(hats.chunk(2, piece => piece.every(2, one => one.room())))).toEqual(['hihat-1: an effect in .chunk() does nothing, as it belongs to the whole bar'])
  })
})

describe('which layer is which', () => {
  it('stays the same when several changes add one of the same kind', () => {
    const part = Kick909(4).every(2, one => one.layer(Clap909(1))).every(3, one => one.layer(Clap909(2)))
    const notes = (bar: number) => ['clap909-1', 'clap909-2'].map(name => find(planOf(part, bar), `kick909-1/${name}`).notes.length)
    expect([0, 1, 2, 3].map(notes)).toEqual([[1, 2], [0, 0], [1, 0], [0, 2]])
  })
})

describe('chances', () => {
  it.each<[string, ChainablePart]>([
    ['every note', SuperSaw('a3*16').degrade(0.5)],
    ['some bars',  lead().sometimes(one => one.fast(2))],
  ])('are the same for a copy: %s', (_name, part) => {
    const layered = part.layer(copy => copy.octave(1))
    Array.from({ length: 12 }, (_, bar) => bar).forEach(bar => {
      const tracks = planOf(layered, bar)
      const [own, copy] = [LEAD, 'supersaw-1/supersaw-2'].map(id => find(tracks, id).notes.map(({ beat }) => beat))
      expect(copy).toEqual(own)
    })
  })

  it('are its own for a layer with a seed', () => {
    const beats = (sub: ChainablePart) => find(planOf(SuperSaw('a3*16').layer(sub.degrade(0.5))), SUB).notes.map(({ beat }) => beat)
    expect(beats(SubSynth().seed(3))).not.toEqual(beats(SubSynth().seed(4)))
  })
})

describe('movement', () => {
  const ends = (track: TrackPlan) => track.movement?.map(({ source }) => 'points' in source ? [source.points[0], source.points.at(-1)] : [])

  it('of the filter is one for the part and its layers, from the bar where the part comes in', () => {
    const tracks = planOf(lead().modulate('cut', ramp(8)).fromBar(8).layer(SubSynth(), copy => copy), 10)
    ;[LEAD, SUB, 'supersaw-1/supersaw-2'].forEach(id => { expect(ends(find(tracks, id))).toEqual([[0.25, 0.375]]) })
  })

  it('that a layer adds counts from when it was added', () => {
    const before = songOf(lead().swell(8))
    const after = lead().swell(8).layer(SubSynth().swell(8).fadeIn(4))
    const starts = startsAfter({ song: before, starts: {} }, songOf(after), 4)
    expect(starts).toEqual({ [`${SUB}/volume/0`]: 4, [`${SUB}/fadeIn`]: 4 })
    const tracks = planOf(after, 5, starts)
    expect(ends(find(tracks, SUB))).toEqual([[0.125, 0.25]])
    expect(find(tracks, SUB).fade).toEqual({ from: 0.25, to: 0.5 })
    expect(ends(find(tracks, 'supersaw-1/all'))).toEqual([[0.625, 0.75]])
  })

  it('of the whole keeps the numbers of what a layer adds', () => {
    const rises = (part: ChainablePart) => Object.keys(startsAfter({ song: songOf(HiHat(4)), starts: {} }, songOf(part), 4))
    const own = SubSynth().modulate('cut', ramp(8))
    expect(rises(lead().layer(own))).toEqual([`${SUB}/filter/0`])
    expect(rises(lead().modulate('cut', ramp(4)).layer(own))).toEqual([`${LEAD}/filter/0`, `${SUB}/filter/0`])
  })
})

describe('the filter of a layer', () => {
  it('keeps what it does not change', () => {
    const part = lead().cut(700).res(4)
    expect(find(planOf(part.layer(SubSynth().res(9))), SUB).params['filter']).toEqual({ frequency: 700, Q: 9 })
  })

  it('stays where it was for text without a value', () => {
    const bass = planOf(Bass303('a2*2').cut(500).cut('~ 1000'))[0]
    expect(bass).toMatchObject({ params: { cutoff: 500 } })
    expect(bass?.notes.map(({ filter = 0 }) => filter)).toEqual([0, 1])
  })
})

describe('an arpeggio', () => {
  const order = (part: ChainablePart, id: string, bar: number) => pitches(part, id, bar)
  const slow = (part: ChainablePart) => part.every(1000, one => one)

  it.each<[string, ChainablePart]>([
    ['text',    Arp(['A3', 'C4', 'E4']).pattern('x*5')],
    ['turns',   Arp(['A3', 'C4', 'E4']).pattern('<x*3 [x x]>')],
    ['a list',  Arp(['A3', 'C4', 'E4']).pattern([1, 0, 1, 1, 0])],
    ['speed',   Arp(['A3', 'C4', 'E4']).pattern('x*5').fast(1.5)],
    ['stretch', Arp(['A3', 'C4', 'E4']).pattern([1, 0, 1]).stretch(2).phase(0.4)],
    ['chance',  Arp(['A3', 'C4', 'E4']).pattern('x*8').degrade(0.4)],
  ])('is where it would be if every bar were counted: %s', (_name, part) => {
    ;[0, 1, 2, 7, 33].forEach(bar => { expect(order(part, 'arp-1', bar)).toEqual(order(slow(part), 'arp-1', bar)) })
  })

  it('does not depend on which bars came before', () => {
    const make = () => Arp(['A3', 'C4', 'E4']).pattern('x*7').degrade(0.3).layer(Pluck())
    const jumping = make()
    ;[40, 3, 41, 0].forEach(bar => { expect(order(jumping, 'arp-1/pluck-1', bar)).toEqual(order(make(), 'arp-1/pluck-1', bar)) })
  })

  it('is played along by a held note, and in its own way by a slower one', () => {
    const arp = Arp({ notes: ['A3', 'C4', 'E4'], rate: 2 }).pattern('x*8')
    ;[0, 1, 2].forEach(bar => {
      const part = arp.layer(Theremin(), Pluck())
      expect(order(part, 'arp-1/theremin-1', bar)).toEqual(order(arp, 'arp-1', bar))
      expect(order(part, 'arp-1/pluck-1', bar)).toEqual(order(arp, 'arp-1', bar))
    })
  })
})

describe('limits', () => {
  it('explains what takes the tracks', () => {
    const many = lead().layer(...Array.from({ length: 200 }, () => SubSynth()))
    expect(() => planOf(many)).toThrow(/202 tracks.*at most \d+/)
  })

  it('has no layers on a bus', () => {
    expect(() => Bus('kick').layer(SubSynth())).toThrow(/bus plays nothing/)
  })
})
