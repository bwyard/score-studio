import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { conduct, leftOut, newestOf, SILENT, statusOf } from '../src/index.js'
import type { Answer, Show, ShowEffect, ShowEvent } from '../src/index.js'

type Run = { readonly show: Show; readonly effects: ReadonlyArray<ShowEffect> }

const after = ({ show, effects }: Run, event: ShowEvent): Run => {
  const [next, more] = conduct(show, event)
  return { show: next, effects: [...effects, ...more] }
}
const play = (...events: ReadonlyArray<ShowEvent>): Run => events.reduce(after, { show: SILENT, effects: [] })
/** The same, with only the effects of the last event. */
const last = (...events: ReadonlyArray<ShowEvent>): Run => after({ ...play(...events.slice(0, -1)), effects: [] }, events.at(-1)!)

const run = (version: number): ShowEvent => ({ type: 'run', song: { code: `song ${String(version)}`, version } })
const score = (bar: number) => ({ bar, bpm: 120, beats: 4, tracks: [] })
const answer = (room: number, request: number, bars: ReadonlyArray<number>, more: Partial<Answer> = {}): ShowEvent => ({
  type: 'answered', room, answer: { type: 'answer', request, bars: bars.map(bar => ({ plan: `plan ${String(bar)}`, score: score(bar) })), unheard: [], now: `after ${String(request)}`, ...more },
})
const failed = (room: number, request: number, message: string, line?: number): ShowEvent =>
  ({ type: 'answered', room, answer: { type: 'answer', request, bars: [], unheard: [], problem: { message, ...(line === undefined ? {} : { line }) } } })
const bar = (number: number, take = 2): ShowEvent => ({ type: 'engine', take, event: { type: 'bar', bar: number } })
const heard = (number: number, line: number, repeated = false): ShowEvent => ({ type: 'engine', take: 2, event: { type: 'heard', bar: number, line, repeated } })
const said = (text: string): ShowEvent => ({ type: 'engine', take: 2, event: { type: 'said', text } })

/** Version 1 plays in room 0, with three bars sent. */
const PLAYING = [run(1), answer(0, 1, [0, 1, 2])]
/** Version 2 is being tried in room 3. */
const TRYING = [...PLAYING, run(2)]

const asks = ({ effects }: Run) => effects.flatMap(effect => effect.type === 'ask' ? [[effect.room, effect.asked.request, effect.asked.what] as const] : [])
const dismissed = ({ effects }: Run) => effects.flatMap(effect => effect.type === 'dismiss' ? [effect.room] : [])
const playing = ({ show: { stage } }: Run) => {
  if (stage.is !== 'playing') throw new Error(`it is ${stage.is}`)
  return stage
}

describe('playing a song', () => {
  it('reads it first, and starts the engine with its first bars', () => {
    const opening = last(run(1))
    expect(opening.show.stage.is).toBe('opening')
    expect(asks(opening)).toEqual([[0, 1, { type: 'start', song: { code: 'song 1', version: 1 } }]])
    const begun = last(...PLAYING)
    expect(begun.effects).toEqual([{ type: 'play', take: 2, lines: ['plan 0', 'plan 1', 'plan 2'] }])
    expect(playing(begun)).toMatchObject({ take: 2, count: 3 })
  })

  it('does not start with a mistake in it, and says where', () => {
    const refused = last(run(1), failed(0, 1, 'kik is not defined', 2))
    expect(refused.show).toMatchObject({ stage: { is: 'stopped' }, trouble: { from: 'edit', line: 2, message: 'kik is not defined', version: 1 } })
    expect(refused.effects).toEqual([{ type: 'dismiss', room: 0 }])
  })

  it('gives up on a song that never ends', () => {
    const { show, effects } = last(run(1), { type: 'lost', room: 0 })
    expect(show).toMatchObject({ stage: { is: 'stopped' }, trouble: { from: 'edit', message: expect.stringContaining('loop') as string } })
    expect(effects).toEqual([{ type: 'dismiss', room: 0 }])
  })

  it('opens the newest version when somebody asks again before it plays', () => {
    const again = last(run(1), run(2))
    expect(dismissed(again)).toEqual([0])
    expect(last(run(1), run(2), answer(0, 1, [0])).effects).toEqual([])
    expect(playing(play(run(1), run(2), answer(2, 3, [0]))).player.song.version).toBe(2)
  })

  it('asks for more bars as they start, and sends them', () => {
    const started = last(...PLAYING, bar(1))
    expect(asks(started)).toEqual([[0, 4, { type: 'bar', bar: 1 }]])
    const answeredBar = last(...PLAYING, bar(1), answer(0, 4, [3]))
    expect(answeredBar.effects).toEqual([{ type: 'send', take: 2, lines: ['plan 3'] }])
    expect(playing(answeredBar)).toMatchObject({ count: 4, player: { open: [], now: 'after 4' } })
  })

  it('knows what is heard, and forgets what cannot be heard again', () => {
    const stage = playing(play(...PLAYING, heard(0, 0), heard(1, 1), heard(2, 1, true)))
    expect(stage.heard).toMatchObject({ bar: 2, line: 1, repeated: true, version: 1, score: { bar: 1 } })
    expect(stage.sent.map(({ line }) => line)).toEqual([1, 2])
    expect(play(...PLAYING, heard(0, 77)).show).toEqual(play(...PLAYING).show)
  })
})

describe('editing while it plays', () => {
  it('tries the edit in another room, from where the song is', () => {
    const trying = last(...PLAYING, bar(1), run(2))
    expect(asks(trying)).toEqual([[5, 6, {
      type: 'change', from: { now: 'after 1', bar: 1 }, song: { code: 'song 2', version: 2 },
    }]])
    expect(dismissed(trying)).toEqual([])
  })

  it('lets a good edit take over, and waits until it is heard', () => {
    const taken = last(...TRYING, answer(3, 4, [1, 2], { from: 1 }))
    expect(taken.effects).toEqual([{ type: 'dismiss', room: 0 }, { type: 'send', take: 2, lines: ['plan 1', 'plan 2'] }])
    expect(playing(taken)).toMatchObject({ waiting: { line: 3, bar: 1, version: 2 }, player: { room: 3, song: { version: 2 } } })
    expect(playing(play(...TRYING, answer(3, 4, [1, 2], { from: 1 }), heard(1, 1))).waiting).toBeDefined()
    const here = playing(play(...TRYING, answer(3, 4, [1, 2], { from: 1 }), heard(1, 3)))
    expect(here.waiting).toBeUndefined()
    expect(here.heard?.version).toBe(2)
  })

  it('waits for the bar of the edit, not for one that was worked out before it', () => {
    const taken = playing(play(...PLAYING, bar(1), run(2), answer(5, 6, [3, 2, 3], { from: 2 })))
    expect(taken.waiting).toMatchObject({ line: 4, bar: 2 })
    expect(playing(play(...PLAYING, bar(1), run(2), answer(5, 6, [3, 2, 3], { from: 3 }))).waiting).toMatchObject({ line: 5 })
  })

  it('leaves the music alone when the edit has a mistake', () => {
    const refused = last(...TRYING, failed(3, 4, 'no', 7))
    expect(refused.effects).toEqual([{ type: 'dismiss', room: 3 }])
    expect(playing(refused).player).toEqual(playing(play(...PLAYING)).player)
    expect(refused.show.trouble).toEqual({ from: 'edit', message: 'no', line: 7, version: 2 })
  })

  it('leaves the music alone when the edit never ends', () => {
    const { show, effects } = last(...TRYING, { type: 'lost', room: 3 })
    expect(effects).toEqual([{ type: 'dismiss', room: 3 }])
    expect(show).toMatchObject({ stage: { is: 'playing' }, trouble: { from: 'edit', version: 2 } })
  })

  it('tries only the newest of many fast edits', () => {
    const many = play(...PLAYING, run(2), run(3), run(4))
    expect(dismissed(many)).toEqual([3, 5])
    expect(playing(many).candidate).toMatchObject({ room: 7, song: { version: 4 } })
    expect(last(...PLAYING, run(2), run(3), answer(3, 4, [1])).effects).toEqual([])
  })

  it('tells both versions about a bar that starts while the edit is tried', () => {
    const both = last(...TRYING, bar(1))
    expect(asks(both)).toEqual([[0, 6, { type: 'bar', bar: 1 }], [3, 7, { type: 'bar', bar: 1 }]])
    const taken = play(...TRYING, bar(1), answer(3, 4, [1, 2], { from: 1 }))
    expect(playing(taken).player.open).toEqual([{ request: 7 }])
    expect(last(...TRYING, bar(1), answer(3, 4, [1, 2], { from: 1 }), answer(3, 7, [3])).effects).toEqual([{ type: 'send', take: 2, lines: ['plan 3'] }])
  })

  it('forgets a problem once an edit works', () => {
    expect(play(...TRYING, failed(3, 4, 'no'), run(3), answer(5, 6, [1], { from: 1 })).show.trouble).toBeUndefined()
  })
})

describe('a song that fails later', () => {
  it('says so once, and again nothing when it plays on', () => {
    const problem = { message: 'not this bar', line: 3 }
    const stuck = play(...PLAYING, bar(1), answer(0, 4, [], { problem }))
    expect(stuck.show.trouble).toEqual({ ...problem, from: 'song', version: 1 })
    expect(play(...PLAYING, bar(1), answer(0, 4, [], { problem }), bar(2), answer(0, 6, [])).show.trouble).toBeDefined()
    expect(play(...PLAYING, bar(1), answer(0, 4, [], { problem }), bar(2), answer(0, 6, [3, 4])).show.trouble).toBeUndefined()
  })

  it('gets a new room when it hangs, at the next bar', () => {
    const hung = last(...PLAYING, bar(1), { type: 'lost', room: 0 })
    expect(hung.effects).toEqual([{ type: 'dismiss', room: 0 }])
    expect(hung.show.trouble).toMatchObject({ from: 'song' })
    const next = last(...PLAYING, bar(1), { type: 'lost', room: 0 }, bar(2))
    expect(asks(next)).toEqual([[5, 6, { type: 'resume', from: { now: 'after 1', bar: 2 }, song: { code: 'song 1', version: 1 } }]])
    expect(play(...PLAYING, bar(1), { type: 'lost', room: 0 }, bar(2), answer(5, 6, [3, 4])).show.trouble).toBeUndefined()
  })

  it('is edited from the bar that plays, however long it has hung', () => {
    const [edited] = asks(last(...PLAYING, bar(1), bar(2), { type: 'lost', room: 0 }, run(2)))
    expect(edited?.[2]).toMatchObject({ type: 'change', from: { now: 'after 1', bar: 2 } })
  })

  it('says why when it sent something that nobody asked for', () => {
    const { show, effects } = last(...PLAYING, { type: 'lost', room: 0, why: 'broken' })
    expect(show.trouble).toMatchObject({ from: 'song', message: expect.stringContaining('cannot use') as string })
    expect(effects).toEqual([{ type: 'dismiss', room: 0 }])
    // It would do it again, so it stays away until it is edited, from the bar that plays then.
    const later = [...PLAYING, { type: 'lost', room: 0, why: 'broken' } as const, bar(3)]
    expect(last(...later).effects).toEqual([])
    expect(last(...later).show.trouble).toBeDefined()
    const [edited] = asks(last(...later, run(2)))
    expect(edited?.[2]).toMatchObject({ type: 'change', from: { bar: 3 } })
    expect(asks(last(...later, run(2), answer(edited![0], edited![1], [4], { from: 4 }), bar(4)))).toHaveLength(1)
    expect(last(...TRYING, { type: 'lost', room: 3, why: 'broken' }).show.trouble).toMatchObject({ from: 'edit', message: expect.stringContaining('cannot use') as string })
  })

  it('can still be edited while it has no room, and the edit hears of every bar', () => {
    const events = [...PLAYING, bar(1), { type: 'lost', room: 0 } as const, run(2), bar(2)]
    expect(asks(last(...events)).map(([room, , what]) => [room, what.type])).toEqual([[7, 'resume'], [5, 'bar']])
  })
})

describe('stopping', () => {
  it('fades out and lets every room go', () => {
    const { show, effects } = last(...TRYING, { type: 'stop' })
    expect(show.stage).toEqual({ is: 'stopped' })
    expect(effects).toEqual([{ type: 'dismiss', room: 0 }, { type: 'dismiss', room: 3 }, { type: 'fade' }])
    expect(last({ type: 'stop' }).effects).toEqual([])
    expect(last(run(1), { type: 'stop' }).effects).toEqual([{ type: 'dismiss', room: 0 }])
  })

  it('makes silence whatever it thinks is playing', () => {
    expect(last({ type: 'panic' }).effects).toEqual([{ type: 'silence' }])
    expect(last(...PLAYING, { type: 'panic' }).effects).toEqual([{ type: 'dismiss', room: 0 }, { type: 'silence' }])
  })

  it('says why the sound ended by itself', () => {
    const { show, effects } = last(...PLAYING, { type: 'engine', take: 2, event: { type: 'ended', reason: 'the device is gone' } })
    expect(show).toMatchObject({ stage: { is: 'stopped' }, trouble: { from: 'sound', message: 'the device is gone' } })
    expect(effects).toEqual([{ type: 'dismiss', room: 0 }])
  })

  it('does not listen to an engine that was stopped before', () => {
    expect(last(...PLAYING, { type: 'stop' }, bar(1)).effects).toEqual([])
    expect(last(...PLAYING, bar(1, 1)).effects).toEqual([])
  })
})

describe('what is left out', () => {
  const plan = '{"tracks":[{"id":"kick-1","params":{"tone":3}}]}'
  const withPlan = answer(0, 1, [], { bars: [{ plan, score: score(0) }], unheard: ['nobody hears this'] })

  it('lists what the song and the engine say, each once', () => {
    const line = "kick-1: 'tone' does nothing on this instrument yet"
    expect(leftOut(play(run(1), withPlan, said(line), said(line)).show)).toEqual(['nobody hears this', line])
    expect(leftOut(SILENT)).toEqual([])
  })

  it('drops what is not in the song any more', () => {
    expect(leftOut(play(run(1), withPlan, said("kick-1: 'glide' does nothing on this instrument yet"), said("hat-1: 'tone' does nothing on this instrument yet")).show))
      .toEqual(['nobody hears this'])
  })

  it('keeps a gap in the sound until the next edit', () => {
    const events = [run(1), withPlan, said('there was a gap in the sound')]
    expect(leftOut(play(...events).show)).toContain('there was a gap in the sound')
    expect(leftOut(play(...events, run(2), answer(3, 4, [1], { from: 1 })).show)).toEqual([])
  })
})

describe('whatever happens', () => {
  // Rooms and requests that exist, and some that do not.
  const small = fc.integer({ min: 0, max: 24 })
  const anyEvent: fc.Arbitrary<ShowEvent> = fc.oneof(
    { weight: 3, arbitrary: small.map(run) },
    { weight: 1, arbitrary: fc.constantFrom<ShowEvent>({ type: 'stop' }, { type: 'panic' }) },
    { weight: 6, arbitrary: fc.tuple(small, small, fc.array(small, { maxLength: 3 }), fc.boolean()).map(([room, request, bars, works]) => works ? answer(room, request, bars, { from: bars[0] ?? 0 }) : failed(room, request, 'no')) },
    { weight: 1, arbitrary: small.map((room): ShowEvent => ({ type: 'lost', room })) },
    { weight: 4, arbitrary: fc.tuple(small, small).map(([number, take]) => bar(number, take)) },
  )

  /** Answers that fit what was asked, mixed with ones that do not. */
  const scenario = fc.array(fc.tuple(anyEvent, fc.boolean()), { maxLength: 40 })

  const follow = (steps: ReadonlyArray<readonly [ShowEvent, boolean]>): ReadonlyArray<Run> => steps.reduce<ReadonlyArray<Run>>((runs, [event, fits]) => {
    const before = runs.at(-1) ?? { show: SILENT, effects: [] }
    const open = before.effects.filter(effect => effect.type === 'ask').at(-1)
    const real = event.type === 'answered' && fits && open?.type === 'ask' ? { ...event, room: open.room, answer: { ...event.answer, request: open.asked.request } } : event
    const [show, effects] = conduct(before.show, real)
    return [...runs, { show, effects: [...before.effects, ...effects] }]
  }, [])

  it('never forgets a room that runs, and never asks one that is gone', async () => {
    await fc.assert(fc.property(scenario, steps => {
      follow(steps).forEach(({ show: { stage }, effects }) => {
        const gone = dismissed({ show: SILENT, effects })
        const used = new Set(asks({ show: SILENT, effects }).map(([room]) => room))
        const alive = [...used].filter(room => !gone.includes(room)).sort((a, b) => a - b)
        const known = stage.is === 'opening' ? [stage.room] : stage.is === 'playing' ? [stage.player.room, stage.candidate?.room].filter(room => room !== undefined) : []
        expect([...known].sort((a, b) => a - b)).toEqual(alive)
        expect(new Set(gone).size).toBe(gone.length)
        effects.forEach((effect, i) => {
          if (effect.type === 'ask') expect(effects.slice(0, i).some(before => before.type === 'dismiss' && before.room === effect.room)).toBe(false)
        })
      })
    }), { numRuns: 300 })
  })

  it('counts every line that goes to the engine', async () => {
    await fc.assert(fc.property(scenario, steps => {
      follow(steps).forEach(({ show: { stage }, effects }) => {
        if (stage.is !== 'playing') return
        const lines = effects.flatMap(effect => (effect.type === 'play' || effect.type === 'send') && effect.take === stage.take ? effect.lines : [])
        expect(stage.count).toBe(lines.length)
        expect(stage.sent.every(({ line }) => line < stage.count)).toBe(true)
      })
    }), { numRuns: 300 })
  })
})

describe('time and words', () => {
  const times = ({ effects }: Run) => effects.flatMap(effect => effect.type === 'ask' ? [effect.within] : [])

  it('gives a song longer to be read than to work out one bar', () => {
    expect(times(last(run(1)))).toEqual([4_000])
    expect(times(last(...PLAYING, run(2)))).toEqual([4_000])
    expect(times(last(...PLAYING, bar(1)))).toEqual([2_000])
  })

  it('has what the engine said once, the newest last, and not without an end', () => {
    expect(playing(play(...PLAYING, said('a'), said('b'), said('a'))).said).toEqual(['b', 'a'])
    const many = playing(play(...PLAYING, ...Array.from({ length: 60 }, (_, i) => said(String(i))))).said
    expect(many).toHaveLength(50)
    expect(many.at(-1)).toBe('59')
  })

  it('waits for the other bars when one of two is answered', () => {
    const two = play(...PLAYING, bar(1), bar(2), answer(0, 4, [3]))
    expect(playing(two).player.open).toEqual([{ request: 6 }])
  })

  it('leaves a mistake in an edit on the screen while the song before it goes on', () => {
    const refused = [...TRYING, failed(3, 4, 'no', 7)]
    const [asked] = asks(last(...refused, bar(1)))
    expect(last(...refused, bar(1), answer(0, asked![1], [3])).show.trouble).toMatchObject({ from: 'edit', message: 'no' })
  })
})

describe('what the window says about it', () => {
  it('has one state at a time', () => {
    const words = (...events: ReadonlyArray<ShowEvent>) => statusOf(play(...events).show)
    expect(words()).toEqual({ is: 'stopped', text: 'Stopped' })
    expect(words(run(1)).is).toBe('opening')
    expect(words(...PLAYING)).toEqual({ is: 'playing', text: 'Playing' })
    expect(words(...TRYING).is).toBe('trying')
    const edited = [...TRYING, answer(3, 4, [2, 3], { from: 2 })]
    expect(words(...edited)).toEqual({ is: 'waiting', text: 'Edit plays from bar 3' })
    expect(words(...edited, heard(2, 3)).is).toBe('playing')
  })

  it('knows the newest version that was not refused', () => {
    const newest = (...events: ReadonlyArray<ShowEvent>) => newestOf(play(...events).show)?.version
    expect(newest()).toBeUndefined()
    expect(newest(run(1))).toBe(1)
    expect(newest(...TRYING)).toBe(2)
    expect(newest(...TRYING, failed(3, 4, 'no'))).toBe(1)
  })
})
