import type { BarPlan } from '@score/bar-plan'
import { Kick, Kick909, Song } from '@score/dsl'
import type { ChainablePart, SongDefinition, SongProps } from '@score/dsl'
import { describe, expect, it } from 'vitest'
import { readLiveSong } from '@score/play'
import { createLoader } from '../src/load.js'
import { inWords } from '../src/news.js'
import { perform, resume, takeOver } from '../src/performance.js'
import type { Stage } from '../src/performance.js'

type Read = () => unknown

const songOf = (parts: ReadonlyArray<ChainablePart>, rest: Partial<SongProps> = {}): SongDefinition =>
  Song({ bpm: 120, ...rest, tracks: parts as unknown as SongProps['tracks'] })

const fails = (message: string): Read => () => { throw new Error(message) }

/** A performance of a song file that a test can change. */
const setup = async (read: Read, { bars = Infinity, seed }: { bars?: number; seed?: number | 'new' } = {}) => {
  const file = { read }
  const plans: BarPlan[] = []
  const said: string[] = []
  const ends: number[] = []
  const performance = await perform({
    load: createLoader(() => Promise.resolve().then(() => file.read())),
    send: plan => { plans.push(plan) },
    finish: () => { ends.push(plans.length) },
    tell: news => { said.push(...inWords(news)) },
    bars,
  }, seed)
  /** Run something, and return the bars and messages it led to. */
  const after = async (act: () => unknown) => {
    const [sent, spoken] = [plans.length, said.length]
    await act()
    return { bars: plans.slice(sent), said: said.slice(spoken) }
  }
  const save = (next: Read) => after(() => { file.read = next; return performance.edited() })
  return { performance, plans, said, ends, after, save }
}

/** Picks its rhythm while the song is being read. */
const picked: Read = () => {
  const steps = Array.from({ length: 16 }, () => Math.random() < 0.5 ? 1 : 0)
  return songOf([Kick().pattern([1, ...steps])])
}
const notes = (plans: ReadonlyArray<BarPlan>) => plans.map(plan => plan.tracks.map(track => track.notes))

describe('playing', () => {
  it('sends the first bars, then one for each bar line', async () => {
    const { performance, plans, after } = await setup(() => songOf([Kick(4)]))
    expect(plans.map(({ bar }) => bar)).toEqual([0, 1, 2])
    expect((await after(() => { performance.bar(1) })).bars.map(({ bar }) => bar)).toEqual([3])
  })

  it('ends once the last bar is playing, so it can still change until then', async () => {
    const { performance, plans, ends } = await setup(() => songOf([Kick(4)]), { bars: 2 })
    expect(ends).toEqual([])
    performance.bar(1)
    performance.bar(2)
    expect(plans.map(({ bar }) => bar)).toEqual([0, 1])
    expect(ends).toHaveLength(1)
    expect((await setup(() => songOf([Kick(4)]), { bars: 1 })).ends).toEqual([1])
  })

  it('goes on when the song fails in a later bar, and says so once', async () => {
    const late = Kick(4).apply((pattern, { bar }) => {
      if (bar > 2 && bar < 5) throw new Error('oops')
      return pattern
    })
    const { performance, after } = await setup(() => songOf([late]))
    const failed = await after(() => { performance.bar(1); performance.bar(2) })
    expect(failed).toEqual({ bars: [], said: ['The song failed, so the last bar repeats: oops'] })
    performance.bar(3)
    performance.bar(4)
    expect((await after(() => { performance.bar(5) })).bars.map(({ bar }) => bar)).toEqual([5, 6, 7])
  })

  it('refuses a file that does not export a song', async () => {
    await expect(setup(() => ({ tempo: 3 }))).rejects.toThrow("the file needs 'export default Song(...)'")
  })
})

describe('saving', () => {
  it('sends the waiting bars again', async () => {
    const { save } = await setup(() => songOf([Kick(4)]))
    const { bars, said } = await save(() => songOf([Kick(8)]))
    expect(bars.map(({ bar }) => bar)).toEqual([1, 2])
    expect(said).toEqual(['Edit plays from bar 2.'])
  })

  it.each([
    ['a crash', fails('oops'), 'oops'],
    ['text for a tempo', () => songOf([Kick(4)], { bpm: '120' as unknown as number }), "Song bpm cannot be '120'"],
    ['a tempo out of range', () => songOf([Kick(4)], { bpm: 5000 }), 'Song bpm cannot be 5000'],
    ['a planned instrument', () => songOf([{ ...Kick(4), instrumentType: 'kazoo' }]), "There is no 'kazoo' instrument yet"],
  ])('explains %s once, sends nothing and never claims that it plays', async (_name, edit, problem) => {
    const { performance, save, after } = await setup(() => songOf([Kick(4)]))
    const { bars, said } = await save(edit)
    expect([bars, said.length]).toEqual([[], 1])
    expect(said[0]?.startsWith(`Edit not played: ${problem}`)).toBe(true)
    expect(await save(edit)).toEqual({ bars: [], said: [] })
    expect((await after(() => { performance.bar(1) })).bars[0]?.bpm).toBe(120)
  })

  it('leaves the music as it is when an arp in a live line has no notes', async () => {
    const lines = (...more: ReadonlyArray<string>): Read => () => readLiveSong(["kick('x*4')", ...more].join('\n'))
    const { performance, plans, save, after } = await setup(lines(), { seed: 5 })
    const { bars, said } = await save(lines('arp([]).layer(clap())'))
    expect(bars).toEqual([])
    expect(said).toEqual([expect.stringMatching(/^Edit not played: line 2: arp — it has no notes\..*arp\('c4 e4 g4'\)/)])
    expect(notes((await after(() => { performance.bar(1) })).bars)).toEqual(notes(plans.slice(0, 1)))
  })

  it('plays only the last of several quick saves', async () => {
    const { performance, said, save } = await setup(() => songOf([Kick(4)]))
    const older = performance.edited()
    const { said: spoken } = await save(() => songOf([Kick(8)]))
    await older
    expect(spoken).toEqual(['Edit plays from bar 2.'])
    expect(said.filter(line => line.startsWith('Edit'))).toHaveLength(1)
  })

  it('names what does nothing, once', async () => {
    const { said, save } = await setup(() => songOf([Kick909(4).to('drums')]))
    expect(said.at(-1)).toBe("kick909-1: there is no bus called 'drums'")
    expect((await save(() => songOf([Kick909(3).to('drums').send('verb')]))).said)
      .toEqual(['Edit plays from bar 2.', "kick909-1: there is no bus called 'verb'"])
  })
})

describe('the seed', () => {
  const seedOf = (said: ReadonlyArray<string>) => Number(/^Seed (\d+)/.exec(said[1] ?? '')?.[1])

  it('is shown, and gives the same song again, with everything that Math.random picked', async () => {
    const first = await setup(picked)
    const again = await setup(picked, { seed: seedOf(first.said) })
    expect(notes(again.plans)).toEqual(notes(first.plans))
  })

  it('comes from the song when it has one', async () => {
    const written: Read = () => ({ ...(picked() as SongDefinition), seed: 7, autoSeed: undefined })
    const [a, b] = [await setup(written), await setup(written)]
    expect(seedOf(a.said)).toBe(7)
    expect(notes(a.plans)).toEqual(notes(b.plans))
    expect(notes((await setup(picked, { seed: 7 })).plans)).toEqual(notes(a.plans))
  })

  it('differs when a new one is asked for', async () => {
    const written: Read = () => songOf([Kick(4)], { seed: 7 })
    const seeds = await Promise.all([1, 2, 3].map(async () => seedOf((await setup(written, { seed: 'new' })).said)))
    expect(seeds.some(seed => seed !== 7)).toBe(true)
  })

  it('stays the same when the song is saved', async () => {
    const { plans, save } = await setup(picked, { seed: 5 })
    const { bars, said } = await save(picked)
    expect(notes(bars)).toEqual(notes(plans.slice(1, 3)))
    expect(said).toEqual(['Edit plays from bar 2.'])
  })

  it('follows a different one written in an edit, and shows it', async () => {
    const { save } = await setup(picked, { seed: 5 })
    const { bars, said } = await save(() => ({ ...(picked() as SongDefinition), seed: 11, autoSeed: undefined }))
    expect(said).toEqual(['Edit plays from bar 2 with seed 11.'])
    expect(notes(bars)).toEqual(notes((await setup(picked, { seed: 11 })).plans.slice(1, 3)))
  })

  it.each([['a song that picks while it is read', picked], ['any other song', () => songOf([Kick(8).degrade(0.5)])]])(
    'can be typed while playing, for %s', async (_name, read) => {
      const { performance, plans, after } = await setup(read, { seed: 5 })
      const changed = await after(() => performance.reseeded(6))
      expect(changed.said).toEqual(['Seed 6 plays from bar 2.'])
      expect(notes(changed.bars)).toEqual(notes((await setup(read, { seed: 6 })).plans.slice(1, 3)))
      expect(notes((await after(() => performance.reseeded(5))).bars)).toEqual(notes(plans.slice(1, 3)))
      expect((await after(() => performance.reseeded('new'))).said[0]).toMatch(/^Seed \d+ plays from bar 2\.$/)
    })

})

describe('going on somewhere else', () => {
  const swelling: Read = () => songOf([Kick(8).degrade(0.5)])
  const louder: Read = () => songOf([Kick(8).degrade(0.5).swell(8)])

  /** Play some bars and edits in one performance, and in one that moves after each of them. */
  const played = async (read: Read, moves: boolean) => {
    const file = { read }
    const plans: BarPlan[] = []
    const stage: Stage = {
      load: createLoader(() => Promise.resolve().then(() => file.read())), send: plan => { plans.push(plan) },
      finish: () => undefined, tell: () => undefined, bars: Infinity,
    }
    const at = { performance: await perform(stage, 5) }
    const move = async () => { if (moves) at.performance = await resume(stage, JSON.parse(JSON.stringify(at.performance.now())) as ReturnType<typeof at.performance.now>) }
    await move()
    at.performance.bar(1)
    await move()
    file.read = louder
    await at.performance.edited()
    await move()
    at.performance.bar(2)
    file.read = picked
    await at.performance.edited()
    await move()
    await at.performance.reseeded(9)
    await move()
    at.performance.bar(3)
    return plans
  }

  it('sends exactly what it would have sent if it had never moved', async () => {
    expect(await played(swelling, true)).toEqual(await played(swelling, false))
  })

  it('still knows the seed the song wrote, so that an edit with the same one changes no chances', async () => {
    const stage: Stage = {
      load: createLoader(() => Promise.resolve(songOf([Kick(4)], { seed: 7 }))),
      send: () => undefined, finish: () => undefined, tell: () => undefined, bars: Infinity,
    }
    const moved = await resume(stage, JSON.parse(JSON.stringify((await perform(stage, 5)).now())) as ReturnType<Awaited<ReturnType<typeof perform>>['now']>)
    await moved.edited()
    expect(moved.now().seed).toBe(5)
  })

  it('takes a new version that sends the same, without reading the one before it', async () => {
    const versions = [() => songOf([Kick(4)], { seed: 3 }), () => songOf([Kick(4).swell(8)], { seed: 3 }), () => songOf([Kick(4).swell(8), Kick(3).swell(2)], { seed: 8 })] as const
    const stayed = await setup(versions[0], { seed: 5 })
    const from = { now: stayed.performance.now() }
    for (const [i, read] of versions.slice(1).entries()) {
      const bar = i * 3 + 1
      stayed.performance.bar(bar)
      const { bars } = await stayed.save(read)
      const moved: BarPlan[] = []
      const performance = await takeOver({
        load: createLoader(() => Promise.resolve(read())), send: plan => { moved.push(plan) }, finish: () => undefined, tell: () => undefined, bars: Infinity,
      }, { ...JSON.parse(JSON.stringify(from.now)) as typeof from.now, bar })
      expect(moved).toEqual(bars)
      expect(moved).toHaveLength(2)
      expect(performance.now()).toEqual(stayed.performance.now())
      from.now = performance.now()
    }
  })

  it('sends nothing by itself', async () => {
    const plans: BarPlan[] = []
    const stage: Stage = { load: () => Promise.resolve({ song: songOf([Kick(4)]), usedChance: false }), send: plan => { plans.push(plan) }, finish: () => undefined, tell: () => undefined, bars: Infinity }
    await resume(stage, { seed: 1, starts: {}, rises: [], bar: 4, nextUnsent: 7, usedChance: false })
    expect(plans).toEqual([])
  })
})

it('puts Math.random back, also when songs overlap or fail', async () => {
  const original = Math.random
  const load = createLoader(version => version === 2 ? Promise.reject(new Error('oops')) : Promise.resolve(songOf([Kick(4)])))
  await Promise.allSettled([load(1), load(2), load(3)])
  expect(Math.random).toBe(original)
})
