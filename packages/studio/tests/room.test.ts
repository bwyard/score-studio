import { describe, expect, it } from 'vitest'
import { readRoomMessage } from '../src/index.js'
import type { Answer, Place, SongCode } from '../src/index.js'
import { newRoom } from './rooms.js'
import { exampleSongs } from './songs.js'

const start = (code: string, folder?: string): Promise<Answer> =>
  newRoom().ask({ type: 'start', song: folder === undefined ? { code } : { code, folder } })

const scoreOf = async (code: string) => {
  const { bars, problem } = await start(code)
  expect(problem).toBeUndefined()
  return bars[0]!.score
}

const cut = (code: string, places: ReadonlyArray<Place> = []): ReadonlyArray<string> => places.map(({ from, to }) => code.slice(from, to))

/** What lights up for each note of a track. */
const lit = async (code: string, track = 0) => (await scoreOf(code)).tracks[track]!.notes.map(({ places }) => cut(code, places))

describe('what a bar shows', () => {
  it('has each track once, with when it plays', async () => {
    const score = await scoreOf("bpm(100)\nkick('x ~ x ~')\nkick('~ x')\nlead = synth('a4').layer(sine('a3')).room(.3)")
    expect(score).toMatchObject({ bar: 0, bpm: 100, beats: 4 })
    expect(score.tracks.map(({ name }) => name)).toEqual(['kick', 'kick 2', 'lead'])
    expect(score.tracks[0]!.notes.map(({ beat }) => beat)).toEqual([0, 2])
    expect(score.tracks[2]!.notes).toHaveLength(2)
  })

  it.each(["kick('x*4').mute()\nhat('x*8')", "kick('x*4')\nhat('x*8').solo()"])('shows a track that is not heard as silent, with its pattern and nothing to light up: %s', async code => {
    const { tracks } = await scoreOf(code)
    expect(tracks.map(({ silent, notes }) => [silent, notes.length])).toEqual([[true, 4], [false, 8]])
    expect(tracks[0]!.notes.filter(({ places }) => places !== undefined)).toEqual([])
    expect(tracks[1]!.notes[0]!.places).toHaveLength(1)
  })

  it('knows the sort of sound by the instrument, not by the name of the track', async () => {
    const { tracks } = await scoreOf(`snare = kick('x')
low = bass('a2')
wide = supersaw('a3').layer(pad('a4'))
out = bus('low')`)
    expect(tracks.map(({ name, family }) => [name, family])).toEqual([['snare', 'kick'], ['low', 'bass'], ['wide', 'lead']])
  })

  it('points at the words of a live song', async () => {
    expect(await lit("bass('a2 ~ [c3 e3]')")).toEqual([['a2'], ['c3'], ['e3']])
    expect(await lit("hat('x-x-')")).toEqual([['x'], ['x']])
  })

  it('points at the words of its own line when two lines say the same', async () => {
    const code = "kick('x ~')\nhat('x ~')\nsnare(beat)\nconst beat2 = 1\n".replace('snare(beat)\nconst beat2 = 1\n', '')
    const { tracks } = await scoreOf(code)
    expect(tracks.map(({ notes }) => notes[0]!.places)).toEqual([[{ from: 6, to: 7 }], [{ from: 17, to: 18 }]])
  })

  it('points at a text that is written somewhere else', async () => {
    const code = "const beat = 'x ~ x ~'\nkick(beat)"
    expect((await scoreOf(code)).tracks[0]!.notes[1]!.places).toEqual([{ from: 18, to: 19 }])
  })

  it('points at the steps of a list, in a song with imports', async () => {
    const code = "import { Song, Kick } from '@score/dsl'\nconst kick = Kick({ pattern: [1, 0, 0.5, 0] })\nexport default Song({ bpm: 120, tracks: [kick] })"
    expect((await lit(code)).slice(0, 2)).toEqual([['1'], ['0.5']])
  })

  it('points at nothing when the text in the code is not the text that plays', async () => {
    expect(await lit("kick('x' + ' ~')")).toEqual([[]])
    expect(await lit("kick('x\\u0020~')")).toEqual([[]])
  })

  it('finds the names of tracks, live and with imports', async () => {
    const live = "bpm(120)\nkick('x')\nif (true) { hat('x') }\nlead = synth('a4')\nkick('~ x')"
    expect((await scoreOf(live)).tracks.map(({ nameAt }) => cut(live, nameAt === undefined ? [] : [nameAt]))).toEqual([['kick'], ['hat'], ['lead'], ['kick']])
    const names = await Promise.all(exampleSongs.map(async ({ code }) => (await scoreOf(code)).tracks.map(({ nameAt }) => nameAt !== undefined)))
    expect(names.flat()).not.toContain(false)
  })
})

describe('the room', () => {
  it('says only what the window can read', async () => {
    const answers = await Promise.all(exampleSongs.map(({ code }) => start(code)))
    answers.forEach(answer => { expect(readRoomMessage(structuredClone(answer))).toEqual(answer) })
  })

  it('finds sound files from the folder of the song', async () => {
    const code = "sample('sounds/clap.wav')"
    expect((await start(code, '/songs')).bars[0]!.plan).toContain('"/songs/sounds/clap.wav"')
    expect((await start(code)).bars[0]!.plan).toContain('"sounds/clap.wav"')
  })

  it('explains a mistake at its line', async () => {
    expect((await start("kick('x')\nkik('x')")).problem).toEqual({ line: 2, message: 'kik is not defined' })
    expect((await start("kick('x'\nhat('x')")).problem).toMatchObject({ line: 2 })
    expect((await start("import { Song } from '@score/dsl'\n\nexport default Song({ bpm: nope })")).problem).toEqual({ line: 3, message: 'nope is not defined' })
    expect((await start("import { Song } from 'fs'")).problem?.message).toContain("cannot import 'fs'")
  })

  it('goes on in the bar after one that fails, and finds the line', async () => {
    const code = "kick('x*4')\n\nsynth('a2').apply((steps, { bar }) => {\n  if (bar === 5) throw new Error('not this one')\n  return steps\n})"
    const room = newRoom()
    await room.ask({ type: 'start', song: { code } })
    await room.ask({ type: 'bar', bar: 1 })
    await room.ask({ type: 'bar', bar: 2 })
    const failed = await room.ask({ type: 'bar', bar: 3 })
    expect(failed).toMatchObject({ bars: [], problem: { line: 4, message: 'not this one' } })
    expect((await room.ask({ type: 'bar', bar: 4 })).bars).toEqual([])
    expect((await room.ask({ type: 'bar', bar: 5 })).bars).toEqual([])
    expect((await room.ask({ type: 'bar', bar: 6 })).bars.map(({ score }) => score.bar)).toEqual([6, 7, 8])
  })

  it('changes nothing when an edit is broken, and says from which bar a good one is heard', async () => {
    const room = newRoom()
    const song: SongCode = { code: "kick('x*4')" }
    const { now = '' } = await room.ask({ type: 'start', song })
    const from = { now, bar: 2 }
    const bad = await newRoom().ask({ type: 'change', from, song: { code: 'kick(' } })
    expect(bad.problem?.line).toBe(1)
    const good = await newRoom().ask({ type: 'change', from, song: { code: "kick('x*2')" } })
    expect(good).toMatchObject({ from: 3 })
    expect(good.bars.map(({ score }) => score.bar)).toEqual([3, 4])
  })

  it.each([
    ['throws', "throw new Error('not this one')"],
    ['never ends', 'while (true) {}'],
  ])('plays an edit of a song that %s in a bar that comes next', async (_, fails) => {
    const code = `kick('x*4').apply((steps, { bar }) => {\n  if (bar > 2) { ${fails} }\n  return steps\n})`
    const { now = '' } = await newRoom().ask({ type: 'start', song: { code } })
    const good = await newRoom().ask({ type: 'change', from: { now, bar: 2 }, song: { code: "kick('x*2')" } })
    expect(good.problem).toBeUndefined()
    expect(good.bars.map(({ score }) => score.bar)).toEqual([3, 4])
  })

  it('says no more of a song than the window reads', async () => {
    const long = await start(`throw new Error('${'long '.repeat(2_000)}')`)
    expect(readRoomMessage(structuredClone(long))).toEqual(long)
    const dense = await start(`${Array.from({ length: 40 }, () => "hat('x*64 x*64 x*64 x*64')").join('\n')}`)
    expect(dense.problem).toBeUndefined()
    expect(readRoomMessage(structuredClone(dense))).toEqual(dense)
    expect(dense.bars[0]!.score.tracks.flatMap(({ notes }) => notes).length).toBeLessThanOrEqual(4096)
    expect(dense.bars[0]!.plan.length).toBeGreaterThan(100_000)
  })

  it('shows honest songs of any size', async () => {
    const name = 'k'.repeat(250)
    const songs = [
      `${name} = kick('x*4')\n${name}2 = kick('x*2')`,
      `import { Song, Kick } from '@score/dsl'\nexport default Song({ bpm: 240, tracks: [Kick({ id: '${name}', pattern: 'x*4' })] })`,
      "bpm(300)\nkick('x*4').humanize(3000)",
      "bpm(120)\nkick('x*9000')",
      Array.from({ length: 20 }, () => "hat('x*64 x*64 x*64 x*64')").join('\n'),
    ]
    const answers = await Promise.all(songs.map(code => start(code)))
    answers.forEach(answer => { expect(readRoomMessage(structuredClone(answer))).toEqual(answer) })
    expect(answers[0]!.problem).toBeUndefined()
    const [first, second] = answers[0]!.bars[0]!.score.tracks
    expect(first!.notes).toHaveLength(4)
    expect(second!.notes).toHaveLength(2)
    expect(cut(songs[0]!, [first!.nameAt!])).toEqual([name])
  })

  it('refuses a bar that is too long for the engine, and says why', async () => {
    const crowded = Array.from({ length: 100 }, (_, i) => `synth('${'[a2 c3]*64 '.repeat(30)}').humanize(.01).vol(.${String(i + 1)}).pan(.1234)`).join('\n')
    const { bars, problem } = await start(crowded)
    expect(bars).toEqual([])
    expect(problem?.message).toMatch(/too much in one bar/)
  }, 60_000)

  it('says what nobody will hear', async () => {
    expect((await start("kick('x').send('nowhere', .5)\nmute('snare')")).unheard.join()).toContain('snare')
  })

  it('answers a request it cannot use', async () => {
    expect((await newRoom().ask({ type: 'resume', song: { code: "kick('x')" }, from: { now: 'not json', bar: 0 } })).problem).toBeDefined()
  })
})
