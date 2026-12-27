import { javascriptLanguage } from '@codemirror/lang-javascript'
import { entryOf } from '@score/reference'
import { withChanges, withImport } from '@score/studio'
import { afterAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { callBefore } from '../src/editor/code.js'
import { createSongEditor } from '../src/editor/editor.js'
import type { Insertion } from '../src/editor/help.js'
import { newSong } from '../src/examples.js'
import { exampleFor, wordFor } from '../src/guide/insertions.js'
import { placeFor } from '../src/guide/placing.js'
import { roomMaker } from './rooms-of-the-app.js'

const START = newSong().text
const PLACES = Array.from({ length: START.length + 1 }, (_, at) => at)

const command = wordFor(entryOf('.cut')!, 'live')!
const word = wordFor(entryOf('kick')!, 'live')!
const movement = wordFor(entryOf('lfo')!, 'live')!
const example = exampleFor("bass('a2*8').cut(500)", 'live')!

/** Put it where `|` is. */
const put = (marked: string, insertion: Insertion): string | undefined => {
  const at = marked.indexOf('|')
  const code = marked.replace('|', '')
  const placed = placeFor(code, at, insertion)
  return placed === undefined ? undefined : withChanges(code, [{ ...placed.place, insert: placed.insertion.text }])
}

const resultAt = (at: number, insertion: Insertion): string | undefined => put(`${START.slice(0, at)}|${START.slice(at)}`, insertion)

const mistakesIn = (code: string): number => {
  const found: number[] = []
  javascriptLanguage.parser.parse(code).iterate({ enter: ({ type, from }) => { if (type.isError) found.push(from) } })
  return found.length
}

const lineAt = (at: number): string => START.slice(START.lastIndexOf('\n', at - 1) + 1).split('\n')[0] ?? ''

const { newRoom, close } = roomMaker()
afterAll(close)

describe('at every place in the first song', () => {
  it.each([['a command', command], ['a sound', word], ['a movement', movement], ['an example', example]])('%s leaves a song that can be read', (_, insertion) => {
    const broken = PLACES.filter(at => mistakesIn(resultAt(at, insertion) ?? '') > 0)
    expect(mistakesIn(START)).toBe(0)
    expect(broken).toEqual([])
  })

  it('a command goes to a sound on that line, and nowhere when the line has none', () => {
    const wrong = PLACES.filter(at => {
      const line = lineAt(at)
      const result = resultAt(at, command)
      const isSound = /^(?:kick|snare|hat|line)\b/.test(line)
      return isSound ? result === undefined || !/^(?:kick|snare|hat|line = synth)\('[^']*'\)(?:\.\w+\([^()]*\))*$/.test(result.split('\n')[START.slice(0, at).split('\n').length - 1] ?? '') : result !== undefined
    })
    expect(wrong).toEqual([])
  })

  it('everything else is code and not a part of a text or a comment', () => {
    const hidden = PLACES.filter(at => {
      const result = resultAt(at, word)!
      const from = [...result].findIndex((letter, i) => letter !== START[i])
      const around = javascriptLanguage.parser.parse(result).resolveInner(Math.max(from, result.indexOf("kick('')")) + 1, 1)
      return !result.includes("kick('')") || around.name !== 'VariableName'
    })
    expect(hidden).toEqual([])
  })

  it('the song still plays', async () => {
    const rev = wordFor(entryOf('.rev')!, 'live')!
    const songs = [...new Set(PLACES.flatMap(at => [rev, example].map(insertion => resultAt(at, insertion))))].filter(song => song !== undefined)
    expect(songs.length).toBeGreaterThan(15)
    const problems = await Promise.all(songs.map(async code => {
      const room = newRoom()
      const { problem } = await room.ask({ type: 'start', song: { code } })
      room.close?.()
      return problem
    }))
    expect(problems.filter(problem => problem !== undefined)).toEqual([])
  }, 60_000)

  it('one undo takes it back', async () => {
    const editor = createSongEditor({ text: START, label: 'Song', onedit: () => undefined })
    const unmount = editor.mount(document.body)
    const placed = [command, word, example].flatMap(insertion => PLACES.map(at => placeFor(START, at, insertion))).filter(one => one !== undefined)
    const each = [...new Map(placed.map(one => [JSON.stringify(one), one])).values()]
    await each.reduce(async (before, { place, insertion }) => {
      await before
      editor.focus()
      await userEvent.keyboard('{Control>}{End}{/Control}x')
      editor.insert(place, insertion)
      expect(editor.text()).not.toBe(`${START}x`)
      await userEvent.keyboard('{Control>}z{/Control}')
      expect(editor.text()).toBe(`${START}x`)
      await userEvent.keyboard('{Control>}z{/Control}')
      expect(editor.text()).toBe(START)
    }, Promise.resolve())
    expect(each.length).toBeGreaterThan(20)
    await expect.element(page.getByRole('textbox', { name: 'Song' })).toBeVisible()
    unmount()
  }, 60_000)
})

describe('a command', () => {
  it.each([
    ["kick('x*4').vo|l(.5)", "kick('x*4').vol(.5).cut()"],
    ["kick('x|*4').vol(.5)", "kick('x*4').cut().vol(.5)"],
    ["|kick('x*4').vol(.5)", "kick('x*4').cut().vol(.5)"],
    ["kick('x*4').vol(.5) | // loud", "kick('x*4').vol(.5).cut()  // loud"],
    ["kick('x*4') // lo|ud", "kick('x*4').cut() // loud"],
    ["li|ne = synth('a2').vol(.5)", "line = synth('a2').vol(.5).cut()"],
    ["line = synth('a2')\nli|ne.oct(1)", "line = synth('a2')\nline.cut().oct(1)"],
    ["snare('~ x').every(4, fast(|2)).vol(.5)", "snare('~ x').every(4, fast(2)).cut().vol(.5)"],
    ["snare('~ x').every(4, p => p.fast(|2))", "snare('~ x').every(4, p => p.fast(2).cut())"],
    ["bass('a2').cut(lfo(|1))", "bass('a2').cut(lfo(1)).cut()"],
    ["bass('a2').set({ wave: 'saw|tooth' })", "bass('a2').set({ wave: 'sawtooth' }).cut()"],
    ["bass('a2').|", "bass('a2').cut()"],
    ["bass('a2').|\nhat('x')", "bass('a2').cut()\nhat('x')"],
    ["bass('a2').cu|", "bass('a2').cut()"],
    ["bass('a2')\n  .vol(.5|)\n  .room(.2)", "bass('a2')\n  .vol(.5).cut()\n  .room(.2)"],
    ["kick('x'); hat('x') // a|", "kick('x'); hat('x').cut() // a"],
    ["import { Song, Kick } from '@score/dsl'\nexport default Song({ tracks: [Kick(|4)] })", "import { Song, Kick } from '@score/dsl'\nexport default Song({ tracks: [Kick(4).cut()] })"],
  ])('in %s', (before, after) => {
    expect(put(before, command)).toBe(after)
  })

  it.each(["// kick('x|')", 'bpm(12|8)', "kick('x')\n|\nhat('x')", "mute('ki|ck')", 'a = 1|', '|', "bass('a2')\n  // qu|iet\n  .vol(.5)"])('has no place in %s', before => {
    expect(put(before, command)).toBeUndefined()
  })
})

describe('a word', () => {
  it.each([
    ['|', "kick('')"],
    ["hat('x')\n|\nsnare('x')", "hat('x')\nkick('')\nsnare('x')"],
    ['a = |', "a = kick('')"],
    ["hat('x|')\nsnare('x')", "hat('x')\nkick('')\nsnare('x')"],
    ["hat('x')|\nsnare('x')", "hat('x')\nkick('')\nsnare('x')"],
    ["bass('a2')\n  .vol|(.5)\n  .room(.2)\n// end", "bass('a2')\n  .vol(.5)\n  .room(.2)\nkick('')\n// end"],
    ["bass('a2')\n|\n  .vol(.5)", "bass('a2')\n\n  .vol(.5)\nkick('')"],
    ['/* one\n|\ntwo */\nbpm(1)', "/* one\n\ntwo */\nkick('')\nbpm(1)"],
    ["hat('x').|", "hat('x').\nkick('')"],
  ])('in %s', (before, after) => {
    expect(put(before, word)).toBe(after)
  })

  it('goes between brackets that are empty', () => {
    expect(put("bass('a2').cut(|)", movement)).toMatch(/^bass\('a2'\)\.cut\(lfo\(.*\)\)$/)
  })

  it('is imported, and leaves the import whole', () => {
    const kick = wordFor(entryOf('Kick')!, 'imports')!
    const code = "import { Song } from '@score/dsl'\nexport default Song({ tracks: [] })"
    const { place, insertion } = placeFor(code, 12, kick)!
    const imports = (insertion.imports ?? []).flatMap(([name, from]) => withImport(code, name, from))
    expect(withChanges(code, [...imports, { ...place, insert: insertion.text }].toSorted((a, b) => a.from - b.from)))
      .toBe("import { Song, Kick } from '@score/dsl'\nKick('')\nexport default Song({ tracks: [] })")
  })
})

describe('the command before the cursor', () => {
  it.each([["kick('x').vol(.5)|", 'vol'], ["kick('x').vol(.5) ; |", 'vol'], ["kick('x')|.vol(.5)", 'kick'], ["a = p => p.fast(2)|", 'fast']])('is found in %s', (marked, name) => {
    const code = marked.replace('|', '')
    expect(code.slice(callBefore(code, marked.indexOf('|')))).toMatch(new RegExp(`^${name}\\(`))
  })

  it.each(['|', "// kick('x')|", "kick('x') // (loud)|", 'a|', "kick('x')\n|"])('is not in %s', marked => {
    expect(callBefore(marked.replace('|', ''), marked.indexOf('|'))).toBeUndefined()
  })
})
