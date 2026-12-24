import { Bass303, Bus, HiHat, Kick, Kick909, lfo, Snare, Song, Synth } from '@score/dsl'
import type { ChainablePart, PartDescriptor, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { resolveBar, unheard } from '../src/index.js'

const songOf = (...tracks: ReadonlyArray<ChainablePart>) =>
  Song({ bpm: 120, seed: 3, tracks: tracks as unknown as SongProps['tracks'] })
/** The plan, with `kick` for `kick-1`. */
const planOf = (...tracks: ReadonlyArray<ChainablePart>) =>
  (JSON.parse(JSON.stringify(resolveBar(songOf(...tracks), 0)).replaceAll('-1"', '"')) as ReturnType<typeof resolveBar>).tracks
const track = (id: string, ...tracks: ReadonlyArray<ChainablePart>) => planOf(...tracks).find(plan => plan.id === id)
const ids = (...tracks: ReadonlyArray<ChainablePart>) => planOf(...tracks).map(({ id }) => id)

const kick = Kick(4).name('kick')
const snare = Snare(2).name('snare')
const hat = HiHat(8).name('hat')

describe('a bus', () => {
  it.each<[string, ChainablePart]>([
    ['names in one text',   Bus('kick, hat')],
    ['names in a list',     Bus(['kick', 'hat'])],
    ['the parts',           Bus([kick, hat])],
  ])('takes in its tracks, given as %s', (_name, drums) => {
    const plan = planOf(drums.name('drums'), kick, snare, hat)
    expect(plan.map(({ id, out }) => [id, out])).toEqual([['kick', 'drums'], ['snare', undefined], ['hat', 'drums'], ['drums', undefined]])
    expect(plan.at(-1)).toMatchObject({ instrument: 'bus', notes: [] })
  })

  it('takes in every track of a kind, but not itself', () => {
    expect(planOf(Kick(4), Kick(2), Bus('kick').name('all')).map(({ out }) => out)).toEqual(['all', 'all', undefined])
    expect(planOf(Kick(4), Bus('kick').name('kick')).map(({ out }) => out)).toEqual(['kick-2', undefined])
  })

  it('explains what it cannot take in', () => { expect(() => Bus([3] as never)).toThrow(/bus takes tracks/) })

  it('gets a track with .to(), which goes before the names of a bus', () => {
    const [a, b] = [Bus('kick').name('a'), Bus().name('b')]
    expect(track('kick', kick.to('b'), a, b)?.out).toBe('b')
    expect(track('kick', kick.to(b), a, b)?.out).toBe('b')
  })

  it('comes after everything that plays into it', () => {
    const chain = [Bus('mid').name('last'), Bus().name('mid').send('space'), kick.to('mid'), Bus().name('space')]
    const order = ids(...chain)
    expect(order[0]).toBe('kick')
    expect(order.indexOf('mid')).toBeLessThan(order.indexOf('last'))
    expect(order.indexOf('mid')).toBeLessThan(order.indexOf('space'))
  })

  it('keeps every bus once when they go in a circle', () => {
    expect([...ids(kick, Bus().name('a').to('b'), Bus().name('b').to('a'))].sort()).toEqual(['a', 'b', 'kick'])
  })

  it('stays on in sections and next to a solo, and its own solo is for all that goes through it', () => {
    const muted = (...tracks: ReadonlyArray<ChainablePart>) => planOf(...tracks).filter(plan => plan.muted).map(({ id }) => id)
    const drums = Bus('kick').name('drums')
    expect(muted(kick.solo(), snare, drums)).toEqual(['snare'])
    expect(muted(kick, snare, drums.solo())).toEqual(['snare'])
    expect(muted(kick, snare, drums.to('all'), Bus().name('all').solo())).toEqual(['snare'])
    expect(muted(kick.send('space'), snare, Bus().name('space').solo())).toEqual(['snare'])
    expect(muted(kick, drums.mute())).toEqual(['drums'])
    const arranged = Song({ bpm: 120, tracks: [kick, drums], arrangement: [{ _type: 'SectionDefinition', sectionType: 'drop', bars: 2, tracks: [kick] }] } as unknown as SongProps)
    expect(resolveBar(arranged, 0).tracks.map(plan => plan.muted ?? false)).toEqual([false, false])
  })
})

describe('sends', () => {
  it('go to a bus, by name or as it is', () => {
    const space = Bus().name('space').hall()
    expect(track('kick', kick.send('space', 0.3), space)?.sends).toEqual([{ to: 'space', amount: 0.3 }])
    expect(track('kick', kick.send(space, 0.3), space)?.sends).toEqual([{ to: 'space', amount: 0.3 }])
  })

  it.each(['room', 'hall', 'echo'])('can go to %s without a line for it', name => {
    const plan = planOf(kick.send(name, 0.3), snare.send(name, 0.2))
    expect(plan.map(({ id }) => id)).toEqual(['kick', 'snare', name])
    expect(plan.at(-1)?.effects?.[0]?.params).toMatchObject({ mix: 1 })
    expect(unheard(songOf(kick.send(name)))).toEqual([])
  })

  it('use the bus of the song when it has one of that name', () => {
    expect(planOf(kick.send('room'), Bus().name('room').crunch()).at(-1)?.effects?.map(({ effect }) => effect)).toEqual(['distortion'])
  })

  it('work when only some bars have them', () => {
    const song = songOf(kick.every(2, part => part.send('room', 0.5)))
    const sends = [0, 1].map(bar => resolveBar(song, bar).tracks[0]?.sends)
    expect(sends.filter(sent => sent !== undefined)).toEqual([[{ to: 'room-1', amount: 0.5 }]])
  })

  it('hear all of the room, but a group hears itself too', () => {
    const mix = (...tracks: ReadonlyArray<ChainablePart>) => track('x', ...tracks)?.effects?.[0]?.params?.['mix']
    expect(mix(kick.send('x'), Bus().name('x').hall())).toBe(1)
    expect(mix(kick.send('x'), Bus().name('x').hall(0.2))).toBe(0.2)
    expect(mix(kick, Bus('kick').name('x').hall())).toBeUndefined()
  })

  it('say which bus is not there, and which track', () => {
    expect(unheard(songOf(kick.send('verb').to('drums')))).toEqual(["kick-1: there is no bus called 'drums'", "kick-1: there is no bus called 'verb'"])
    expect(unheard(songOf(kick, snare.send('kick')))).toEqual(["snare-1: there is no bus called 'kick'"])
    expect(unheard(songOf(kick, Bus('kick snair').name('drums')))).toEqual(["drums-1: there is no 'snair' track to take in"])
  })
})

describe('a filter', () => {
  const first = (part: ChainablePart) => resolveBar(songOf(part), 0).tracks[0]?.effects?.[0]

  it('comes first of the effects for instruments without their own', () => {
    expect(first(Kick909(4).crunch().cut(900).res(3))).toEqual({ effect: 'filter', params: { frequency: 900, Q: 3, moves: true } })
    expect(first(Bus().cut(900))).toEqual({ effect: 'filter', params: { frequency: 900, moves: true } })
    expect(first(Synth('a3').cut(900))).toBeUndefined()
    expect(first(Bass303('a2').cut(900))).toBeUndefined()
  })

  it('is there when something moves it, also when only some bars do', () => {
    const half = { effect: 'filter', params: { frequency: 1000, moves: true } }
    expect(first(Kick909(4).modulate('filter', lfo(1)))).toEqual(half)
    expect(first(Kick909(4).every(4, part => part.modulate('filter', lfo(1))))).toEqual(half)
    expect(first(Kick909(4))).toBeUndefined()
  })
})

describe('words for a sound', () => {
  const effects = (part: PartDescriptor) => (part._effects ?? []).map(({ effectType, props }) => ({ effectType, ...props }) as Readonly<Record<string, unknown>>)

  it.each(['warm', 'thin', 'bright', 'punch', 'smooth', 'soft'] as const)('.%s() does more with a higher amount, and nothing odd', word => {
    const [none, some, all] = [0, 0.5, 1].map(amount => JSON.stringify(effects(kick[word](amount))))
    expect(new Set([none, some, all]).size).toBe(3)
    expect(JSON.stringify(effects(kick[word]()))).toBe(some)
    expect(() => kick[word](2)).toThrow(new RegExp(word))
  })

  it.each(['warm', 'thin', 'bright'] as const)('.%s(0) leaves the sound as it is', word => {
    expect(effects(kick[word](0)).every(({ gain }) => Math.abs(gain as number) === 0)).toBe(true)
  })

  it('warm and bright pull the highs in opposite directions', () => {
    const highs = (part: PartDescriptor) => effects(part).find(({ type }) => type === 'highshelf')?.['gain'] as number
    expect(highs(kick.warm())).toBeLessThan(0)
    expect(highs(kick.bright())).toBeGreaterThan(0)
  })
})
