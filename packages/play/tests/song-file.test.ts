import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BarPlan } from '@score/bar-plan'
import { Bass303, LIVE_INSTRUMENTS } from '@score/dsl'
import { resolveBar, unheard } from '@score/resolver'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readLiveSong, readSongFile } from '../src/song-file.js'

const planOf = (code: string, bar = 0): BarPlan => resolveBar(readLiveSong(code), bar)
const ids = (code: string): ReadonlyArray<string> => planOf(code).tracks.map(({ id }) => id)
const beats = (code: string, bar = 0) => planOf(code, bar).tracks.map(({ notes }) => notes.map(({ beat }) => beat))
/** Tracks that can be heard, bar by bar. */
const heard = (code: string, bars: number) => Array.from({ length: bars }, (_, bar) =>
  planOf(code, bar).tracks.filter(({ muted }) => !muted).map(({ id }) => id.replace(/-1$/, '')).join(' '))

describe('a live song', () => {
  it('plays every line that makes an instrument', () => {
    const song = `
      bpm(128)
      kick('x*4').vol(.8)
      hat('x*8')
      // bass('a2*8')
    `
    expect(planOf(song).bpm).toBe(128)
    expect(ids(song)).toEqual(['kick-1', 'hat-1'])
    expect(beats(song)).toEqual([[0, 1, 2, 3], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]])
    expect(planOf(song).tracks[0]?.gain).toBe(0.8)
  })

  it.each(Object.keys(LIVE_INSTRUMENTS).filter(name => name !== 'bus'))('has an instrument called %s that can be planned', name => {
    const code = name === 'sample' ? "sample('a.wav', 'x*2')" : `${name}('a4 c5')`
    expect(planOf(code).tracks[0]?.notes.length).toBeGreaterThan(0)
  })

  it('never gives an instrument the name of a command', () => {
    const part = Bass303() as unknown as Readonly<Record<string, unknown>>
    expect(Object.keys(LIVE_INSTRUMENTS).filter(name => typeof part[name] === 'function')).toEqual([])
    expect(planOf("deep = wobble(8)\nbass('a2*8').use(deep)").tracks[0]?.movement?.[0]?.setting).toBe('filter')
    expect(ids("wub = wobble(8)\nbass('a2*8').every(4, wub)")).toEqual(['bass-1'])
  })

  it.each(['every', 'fill'])('names a command without its brackets in .%s()', method => {
    expect(() => ids(`kick('x*4').${method}(4, fast)`)).toThrow(/fast needs brackets/)
  })

  it('is silent, not broken, when every line is commented out', () => { expect(ids("// kick('x*4')")).toEqual([]) })

  it('keeps its seed', () => { expect(readLiveSong("seed(7)\nkick('x')").seed).toBe(7) })

  it.each([
    ['a name',              "lead = synth('a4')\nkick('x')",                     ['lead-1', 'kick-1']],
    ['const',               "const lead = synth('a4')",                           ['lead-1']],
    ['the instrument name', "kick = kick('x*4')",                                 ['kick-1']],
    ['two without a name',  "kick('x*4')\nkick('~ x')",                          ['kick-1', 'kick-2']],
    ['a copy',              "a = bass('a2')\nb = a.fast(2)",                      ['a-1', 'b-1']],
    ['a changed track',     "lead = synth('a4')\nlead.vol(.5)",                  ['lead-1']],
    ['the same name twice', "lead = synth('a4')\nlead = lead.fast(2)",           ['lead-1']],
    ['several lines',       "bass('a2')\n  .vol(.5)\n  .fast(2)",                ['bass-1']],
  ])('names tracks: %s', (_name, code, expected) => { expect(ids(code)).toEqual(expected) })

  it('changes a named track with another line', () => {
    expect(planOf("lead = synth('a4')\nlead.vol(.5)").tracks[0]?.gain).toBe(0.5)
  })

  it('keeps a sound for several tracks', () => {
    const { tracks } = planOf("dark = cut(400).res(5)\nsynth('a2').use(dark)\nbass('a2').use(dark.vol(.5))")
    expect(tracks.map(({ params }) => params)).toMatchObject([{ filter: { frequency: 400, Q: 5 } }, { cutoff: 400, resonance: 5 }])
    expect(tracks[1]?.gain).toBe(0.5)
  })

  it('takes commands without an instrument in every()', () => {
    expect([0, 1].map(bar => beats("kick('x ~').every(2, fast(2))", bar))).toEqual([[[0, 2]], [[0]]])
    expect([0, 1].map(bar => beats("kick('x ~ ~ x').every(2, rev)", bar))).toEqual([[[0, 3]], [[0, 3]]])
    expect([0, 1].map(bar => beats("kick('x x ~ ~').every(2, rev())", bar))).toEqual([[[2, 3]], [[0, 1]]])
  })

  it('takes numbers, lists and functions too', () => {
    expect(beats("kick(4)\nhat([1, 0, 0, 0])\nsnare((step, bar) => step === 4 + bar ? 1 : 0)")).toEqual([[0, 1, 2, 3], [0, 1, 2, 3], [1]])
  })

  it('follows a track by its instrument or its name', () => {
    const sources = readLiveSong("kick('x*4')\nbass('a2').duck(kick)\npad('a3').duck('kick', .5)").tracks
      .map(track => (track as unknown as { _sidechain?: { source: unknown } })._sidechain?.source)
    expect(sources).toEqual([undefined, 'kick', 'kick'])
  })

  it('finds tracks in loops and conditions, but not in functions', () => {
    expect(ids("for (const note of ['a2', 'c3']) synth(note)\nif (1 > 0) { kick('x') } else hat('x')")).toEqual(['synth-1', 'synth-2', 'kick-1'])
    expect(ids("function line(note) { bass(note); return synth(note) }\nline('a2')")).toEqual(['synth-1'])
  })

  it('changes the settings of an instrument in every()', () => {
    const cutoffs = [0, 1].map(bar => planOf("bass('a2').cut(400).every(2, cutoff(900))", bar).tracks[0]?.params['cutoff'])
    expect(cutoffs).toEqual([900, 400])
  })

  it('can use chance while it is read', () => { expect(ids("if (Math.random() < 2) bpm(90)\nkick('x')")).toEqual(['kick-1']) })
})

describe('lines that go on with a track', () => {
  const first = (code: string, bar = 0) => planOf(code, bar).tracks[0]

  it('add up', () => {
    expect(beats("a = kick('x*4')\na.fast(2)\na.vol(.5)")).toEqual([[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]])
    expect(first("a = kick('x*4')\na.fast(2)\na.vol(.5)")?.gain).toBe(0.5)
    expect(first("a = bass('a2')\na.cut(400)\na.res(5)")?.params).toMatchObject({ cutoff: 400, resonance: 5 })
  })

  it('do not change a copy made before them', () => {
    expect(planOf("a = bass('a2')\nb = a.vol(.5)\na.vol(.2)").tracks.map(({ gain }) => gain)).toEqual([0.2, 0.5])
  })
})

describe('movement', () => {
  it('takes every source by its name', () => {
    const code = ['lfo(2)', 'ramp(4)', 'lorenz()', 'ou()', 'logistic()'].map(source => `bass('a2').modulate('cut', ${source})`).join('\n')
    expect(planOf(code).tracks.map(({ movement }) => movement?.length)).toEqual([1, 1, 1, 1, 1])
  })
})

describe('ducking', () => {
  const sources = (code: string) => planOf(code).tracks.map(({ duck }) => duck?.sources).filter(found => found !== undefined)

  it.each([
    ['its instrument',        "kick('x*4')\nbass('a2').duck(kick)",                                  ['kick-1']],
    ['its instrument family', "boom = kick909('x*4')\nbass('a2').duck(kick)",                        ['boom-1']],
    ['its name',              "boom = kick('x*4')\nbass('a2').duck(boom)",                           ['boom-1']],
    ['its name in quotes',    "boom = kick('x*4')\nbass('a2').duck('boom')",                         ['boom-1']],
    ['a track that is changed later', "boom = kick('x*4')\nbass('a2').duck(boom)\nboom.vol(.5)",    ['boom-1']],
    ['a track that is written again later', "boom = kick('x*4')\nbass('a2').duck(boom)\nboom = kick('x*2')", ['boom-1']],
  ])('follows a track by %s', (_name, code, expected) => { expect(sources(code)).toEqual([expected]) })

  it('says so when the track is commented out', () => {
    expect(unheard(readLiveSong("// kick('x*4')\nbass('a2').duck(kick)"))).toEqual(["bass-1: there is no 'kick' track to follow, so it does not duck"])
  })
})

describe('buses', () => {
  const kit = "kick('x*4')\nk = kick909('x')\nhat('x*8')\n"

  it.each([
    ['names',                       "bus('kick hat')",   ['kick-1', 'hat-1']],
    ['instruments',                 'bus(kick, hat)',    ['kick-1', 'hat-1']],
    ['a track of your own',         'bus(k)',            ['k-1']],
    ['a list, with names as well',  "bus([k, 'hat'])",   ['k-1', 'hat-1']],
  ])('take in %s', (_name, bus, expected) => {
    expect(planOf(`${kit}drums = ${bus}`).tracks.filter(({ out }) => out === 'drums-1').map(({ id }) => id)).toEqual(expected)
  })

  it('are found by .send() and .to() with and without quotes', () => {
    const sends = (code: string) => planOf(code).tracks[0]?.sends
    for (const name of ['room', 'hall', 'echo']) {
      expect(sends(`kick('x').send(${name}, .3)`)).toEqual([{ to: `${name}-1`, amount: 0.3 }])
      expect(sends(`kick('x').send('${name}', .3)`)).toEqual([{ to: `${name}-1`, amount: 0.3 }])
    }
    expect(planOf("drums = bus()\nkick('x').to(drums)").tracks[0]?.out).toBe('drums-1')
  })
})

describe('where a track can be written', () => {
  it.each([
    ['a list',              "[kick('x'), hat('x')]",                                              ['kick-1', 'hat-1']],
    ['a comma line',        "kick('x'), hat('x')",                                                ['kick-1', 'hat-1']],
    ['try and finally',     "try { kick('x') } catch { hat('x') } finally { snare('x') }",        ['kick-1', 'snare-1']],
    ['switch',              "switch (2) { case 1: kick('x'); break; case 2: hat('x') }",          ['hat-1']],
    ['do',                  "do { kick('x') } while (false)",                                     ['kick-1']],
    ['a label',             "here: { kick('x') }",                                                ['kick-1']],
    ['const in a loop',     "for (const n of ['a2', 'c3']) { const lead = synth(n) }",            ['synth-1', 'synth-2']],
    ['const like an instrument', "const hat = hat808('x')\nhat.vol(.5)",                           ['hat-1']],
    ['an instrument, then its name', "kick('x')\nkick = kick('~ x')",                             ['kick-1', 'kick-2']],
    ['a name taken from an object', "const { ou, kick: boom } = { ou: 'a2', kick }\nboom('x')\nbass(ou)", ['kick-1', 'bass-1']],
    ['a file that can run by itself', "#!/usr/bin/env score\nkick('x')",                         ['kick-1']],
  ])('%s', (_name, code, expected) => { expect(ids(code)).toEqual(expected) })

  it('sets the tempo and the seed with = too', () => {
    expect(readLiveSong("bpm = 140\nseed = 1\nkick('x')")).toMatchObject({ bpm: 140, seed: 1 })
  })
})

describe('sections', () => {
  const tracks = "kick('x*4')\nhat('x*8')\nbass('a2')\n"

  it('play the tracks they name, then start again', () => {
    expect(heard(`${tracks}intro(1, 'hat')\nbuild(2, 'hat, bass')\ndrop(1)`, 5))
      .toEqual(['hat', 'hat bass', 'hat bass', 'kick hat bass', 'hat'])
  })

  it('take tracks as well as names', () => { expect(heard(`${tracks}lead = synth('a4')\ndrop(1, kick, lead)`, 1)).toEqual(['kick lead']) })

  it('go on without a track that is commented out, and say so', () => {
    const song = readLiveSong("kick('x')\n// hat('x')\ndrop(4, 'kick hat')")
    expect(unheard(song)).toEqual(['drop: there is no track called hat'])
  })
})

describe('mistakes', () => {
  it.each([
    ['a missing bracket',     "bpm(120)\nkick('x*4'",             /^line 2: /],
    ['an unknown word',       "bpm(120)\n\nkik('x*4')",           /^line 3: kik is not defined/],
    ['an unknown command',    "kick('x').\n  volum(3)",           /^line 1: .*volum/],
    ['text that means nothing', "kick('x')\nbass('a2 h3')",       /^line 2: .*"h3"/],
    ['a setting out of range', "kick('x').vol(9)",                /^line 1: .*vol/],
    ['no brackets',           "kick",                             /^line 1: kick needs brackets.*kick\('x\*4'\)/],
    ['a command alone',       "cut(400)",                         /^line 1: A command needs a track/],
    ['a command it lacks',    "kick('x').use(cutoff(3))",         /^line 1: kick has no "cutoff"/],
    ['no length',             "kick('x')\ndrop('kick')",          /^line 2: A section needs its length/],
    ['a number as a track',   "kick('x')\ndrop(4, 3)",            /^line 2: A section needs the names/],
    ['a tempo of 0',          "kick('x')\nbpm(0)",                 /^line 2: bpm cannot be 0\. .*from 10 to 1000/],
    ['a tempo in quotes',     "bpm('128')",                        /^line 1: bpm cannot be '128'/],
    ['a broken seed',         "\nseed = 1.5",                      /^line 2: seed needs a whole number/],
    ['too many arguments',    "kick('x', 'x*2')",                  /^line 1: kick takes 1 thing /],
    ['a send to nowhere',     "kick('x').send(3)",                 /^line 1: send\(\) — there is no bus to go to/],
    ['a bare section',        "kick('x')\ndrop",                   /^line 2: drop needs brackets/],
    ['a bare command',        "kick('x')\ncut",                    /^line 2: cut needs brackets/],
    ['a mistake in a loop',   "for (const n of [1]) {\n  kick('x')\n  kik('x')\n}", /^line 3: kik/],
    ['waiting',               "kick('x')\nawait 1",                /^line 2: /],
    ['a movement alone',      "lfo(2)",                           /^line 1: A movement needs a track/],
    ['the instrument sine as a source', "kick('x')\nbass('a2').modulate('cut', sine(2))", /^line 2: .*Use lfo, ramp/],
    ['a hit in an arp',       "arp('x*4')",                        /^line 1: .*no notes/],
    ['a list of commands',    "kick('x').use(3)",                 /^line 1: use\(\)/],
  ])('%s is explained with its line', (_name, code, message) => { expect(() => readLiveSong(code)).toThrow(message) })
})

describe('readSongFile', () => {
  const dir = { path: '' }
  beforeEach(() => { dir.path = mkdtempSync(join(tmpdir(), 'score-file-')) })
  afterEach(() => { rmSync(dir.path, { recursive: true, force: true }) })
  const write = (name: string, code: string): string => {
    writeFileSync(join(dir.path, name), code)
    return join(dir.path, name)
  }

  it('imports a file with imports or exports, and TypeScript', async () => {
    const importSong = vi.fn(() => Promise.resolve('imported'))
    await expect(readSongFile(write('a.js', "import { Kick } from '@score/dsl'"), importSong)).resolves.toBe('imported')
    await expect(readSongFile(write('b.js', 'export default 1'), importSong)).resolves.toBe('imported')
    await expect(readSongFile(write('c.ts', 'const a: number = 1'), importSong)).resolves.toBe('imported')
    expect(importSong).toHaveBeenCalledTimes(3)
  })

  it('reads any other file as a live song', async () => {
    const importSong = vi.fn(() => Promise.resolve())
    await expect(readSongFile(write('d.js', "bpm(99)\nkick('x')"), importSong)).resolves.toMatchObject({ bpm: 99 })
    expect(importSong).not.toHaveBeenCalled()
  })
})

describe('the key', () => {
  it('is set with brackets or =, on any line', () => {
    const notes = (code: string) => resolveBar(readLiveSong(code), 0).tracks[0]?.notes.map(({ frequency }) => Math.round(frequency ?? 0))
    expect(notes("synth('0 2 4')\nkey('a minor')")).toEqual([220, 262, 330])
    expect(notes("key = 'a minor'\nsynth('0 2 4')")).toEqual([220, 262, 330])
  })
  it.each([["key('h')", /^line 1: .*is not a key/], ['key(3)', /^line 1: key needs a note and a scale/]])('%s is a mistake', (code, message) => {
    expect(() => readLiveSong(code)).toThrow(message)
  })
})

describe('mute, solo and hush', () => {
  const band = "kick('x*4')\nhat('x*8')\nlead = synth('a4')\n"
  const playing = (code: string) => resolveBar(readLiveSong(band + code), 0).tracks.filter(({ muted }) => !muted).map(({ id }) => id)

  it.each([
    ["mute('kick')",               ['hat-1', 'lead-1']],
    ["mute('kick hat')",           ['lead-1']],
    ["mute(kick, 'hat')",          ['lead-1']],
    ['mute(lead)',                 ['kick-1', 'hat-1']],
    ["solo('lead')",               ['lead-1']],
    ["solo('lead')\nsolo('kick')", ['kick-1', 'lead-1']],
    ["solo('kick')\nmute('kick')", []],
    ['hush()',                     []],
    ["mute('kick')\nkick('x')",    ['hat-1', 'lead-1']],
  ])('%s', (code, expected) => { expect(playing(code)).toEqual(expected) })

  it('still work as commands', () => {
    expect(playing("hat('x').every(1, mute)")).toEqual(['kick-1', 'hat-1', 'lead-1'])
  })
  it('hold in a section', () => { expect(playing("mute('kick')\ndrop(4, 'kick hat')")).toEqual(['hat-1']) })
  it('say when there is no such track', () => {
    expect(unheard(readLiveSong("kick('x')\nmute('hat')"))).toEqual(['there is no track called hat'])
  })
})

describe('layers', () => {
  const tracks = (code: string) => resolveBar(readLiveSong(code), 0).tracks
  const ids = (code: string) => tracks(code).map(({ id }) => id)
  const LEAD = ['lead-1', 'lead-1/top-1', 'lead-1/all']

  it('take an instrument, with or without brackets, and a command', () => {
    const expected = ['supersaw-1', 'supersaw-1/sub-1', 'supersaw-1/all']
    expect(ids("supersaw('a3').layer(sub())")).toEqual(expected)
    expect(ids("supersaw('a3').layer(sub)")).toEqual(expected)
    expect(tracks("supersaw('a3').layer(oct(1))").flatMap(({ notes }) => notes.map(({ frequency }) => frequency))).toEqual([220, 440])
  })

  it('that are lines of their own play in the layers only', () => {
    expect(ids("top = sub()\nlead = supersaw('a3').layer(top)")).toEqual(LEAD)
    expect(ids("top = sub()\nlead = supersaw('a3').layer(top.oct(1))")).toHaveLength(4)
  })

  it('follow later lines', () => {
    const song = "top = sub()\nlead = supersaw('a3').layer(top)\n"
    expect(tracks(`${song}top.vol(.2)`)).toMatchObject([{ id: LEAD[0] }, { id: LEAD[1], gain: 0.2 }, { id: LEAD[2] }])
    expect(tracks(`${song}top.vol(.2)\ntop.oct(1)`)[1]?.notes[0]?.frequency).toBe(440)
    expect(tracks(`${song}mute('top')`).map(({ muted }) => muted)).toEqual([false, true, false])
    expect(unheard(readLiveSong(`${song}mute('top')`))).toEqual([])
    expect(tracks(`${song}lead.vol(.5)`)[2]).toMatchObject({ gain: 2 })
  })

  it('play a line once however deep it is, as later lines leave it', () => {
    const mutedIn = (code: string) => planOf(code).tracks.filter(({ id, muted }) => id.includes('low') && !muted)
    const deep = "low = sub('a1')\nlead = synth('a3').layer(pluck().layer(low))\n"
    expect(ids(deep).filter(id => id.includes('low'))).toEqual(['lead-1/pluck-1/low-1'])
    expect(mutedIn(deep)).toHaveLength(1)
    expect(mutedIn(`${deep}mute('low')`)).toEqual([])
    const changed = "low = sub('a1')\nlead = synth('a3').layer(p => p.layer(low))\n"
    expect(ids(changed).filter(id => id.includes('low'))).toHaveLength(1)
    expect(mutedIn(`${changed}low.mute()`)).toEqual([])
  })

  it('say so when a section names one', () => {
    const song = readLiveSong("low = sub()\nlead = synth('a3*4').layer(low)\ndrop(4, 'low')")
    expect(unheard(song)).toEqual(['drop: low is a layer of lead, so only lead can be in a section'])
  })

  it('can have layers that are lines too', () => {
    const song = "low = sine()\ntop = sub().layer(low)\nlead = supersaw('a3').layer(top)\nlow.vol(.1)"
    expect(tracks(song).find(({ id }) => id === 'lead-1/top-1/low-1')).toMatchObject({ gain: 0.1 })
    expect(ids(song).filter(id => !id.startsWith('lead-1'))).toEqual([])
  })

  it('cannot go round, but a track can play along with itself', () => {
    expect(() => ids("a = kick('x')\nb = hat('x').layer(a)\na.layer(b)")).toThrow(/layer of its own layer/)
    expect(ids("lead = supersaw('a3')\nlead.layer(lead)")).toEqual(['lead-1', 'lead-1/lead-1', 'lead-1/all'])
  })

  it('that only some bars have do not play by themselves as well, and follow later lines', () => {
    const song = "snap = clap('x')\nkick('x*4').every(2, k => k.layer(snap))\n"
    expect(ids(song)).toEqual(['kick-1', 'kick-1/snap-1', 'kick-1/all'])
    expect(tracks(`${song}snap.vol(.1)`)[1]).toMatchObject({ gain: 0.1 })
  })
})

describe('chunk', () => {
  it('takes commands', () => {
    expect(resolveBar(readLiveSong("hat('x*4').chunk(4, fast(2))"), 1).tracks[0]?.notes.map(({ beat }) => beat)).toEqual([0, 1, 1.5, 2, 3])
  })
})
