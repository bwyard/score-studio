import { REFERENCE } from '@score/reference'
import { withChanges, withImport } from '@score/studio'
import { describe, expect, it } from 'vitest'
import { exampleFor, wordFor } from '../src/guide/insertions.js'
import { paragraphsOf } from '../src/guide/prose.js'
import { aboutSetting, kindOfSong, songHelp } from '../src/guide/words.js'

const words = (code: string, isAsked = false) => songHelp.suggest(code, code.length, isAsked)?.words ?? []
const about = (code: string, at: number) => songHelp.explain(code, at)
/** A command that a kick does not have. */
const missing = REFERENCE.find(({ on, name }) => on?.includes('kick') === false && REFERENCE.filter(one => one.name === name).length === 1)!
const entry = (id: string) => REFERENCE.find(one => one.id === id)!

describe('what the list offers', () => {
  it('comes for a word that somebody types, with what fits first', () => {
    const [first, ...others] = words("synth('a4').cr")
    expect(first).toMatchObject({ word: 'crunch', sort: 'command', fits: true })
    expect(others.length).toBeGreaterThan(0)
    expect(words('ki').map(({ word }) => word)).toContain('kick')
    expect(words("kick('x').")).toHaveLength(12)
  })

  it('leaves somebody alone who writes a rhythm, a number, a comment or nothing', () => {
    const quiet = ["kick('", "kick('x", "kick('x*", "synth('a4 c", "synth('a4').cut(", "synth('a4').cut(8", 'bpm(1', '', 'a = ', '// ki', "kick('x').vol(0."]
    expect(quiet.filter(code => words(code).length > 0)).toEqual([])
    expect(quiet.slice(0, 5).filter(code => words(code, true).length === 0)).toEqual([])
  })

  it('comes for a value that has a name', () => {
    expect(words("bass('a2').set({ wave: '").map(({ word }) => word)).toContain('sawtooth')
  })

  it('says what does nothing here, and what the sound does not have', () => {
    expect(words("kick('x').glyph")[0] ?? words("kick('x').glyp")[0]).toMatchObject({ sort: 'does nothing here', fits: false })
    expect(words(`kick('x').${missing.name.slice(0, -1)}`).find(({ word }) => word === missing.name)).toMatchObject({ sort: 'not on this sound', fits: false })
  })

  it('gives everything that was asked for', () => {
    expect(words("kick('x').", true)).toHaveLength(100)
  })

  it('knows what a song with imports has to import', () => {
    expect(words("import { Song } from '@score/dsl'\nconst a = Ki")[0]).toMatchObject({ word: 'Kick', importFrom: '@score/dsl' })
  })
})

describe('what is said about a word', () => {
  it('has the value between the brackets, with its unit and default', () => {
    const said = about("synth('a4').cut(800)", 18)
    expect(said).toMatchObject({ id: '.cut', title: '.cut' })
    expect(said?.texts[1]).toMatch(/^`hz`: .*20000 Hz.*2000 without it\.$/)
    expect(aboutSetting({ name: 'a', takes: ['number'], about: 'How long. From 0 to 4 bars.', line: 'How long. From 0 to 4 bars.', range: [0, 4], unit: 'bars', usual: 1 })).toBe('How long. From 0 to 4 bars. 1 without it.')
  })

  it('warns when it does nothing or stops the song', () => {
    expect(about("kick('x').glyph('a')", 12)?.warning).toBe('It does nothing yet.')
    expect(about(`kick('x').${missing.name}()`, 12)?.warning).toMatch(/no such command on kick/)
    expect(about('nobody', 3)).toBeUndefined()
  })
})

describe('what the guide inserts', () => {
  it('has a form for every word that is not only a pattern', () => {
    const without = (['live', 'imports'] as const).flatMap(song => REFERENCE
      .filter(({ kind, songs }) => kind !== 'text' && songs.includes(song)).filter(one => wordFor(one, song) === undefined).map(({ id }) => `${song} ${id}`))
    expect(without).toEqual([])
  })

  it('puts the cursor between the brackets', () => {
    expect(wordFor(entry('.cut'), 'live')).toEqual({ text: '.cut()', cursor: 5, imports: [] })
    expect(wordFor(entry('kick'), 'live')).toMatchObject({ text: "kick('')", cursor: 6 })
    expect(wordFor(entry('Kick'), 'imports')?.imports).toEqual([['Kick', '@score/dsl']])
  })

  it('writes an example only into a song that knows its words, with what it imports', () => {
    expect(exampleFor("bass('a2*8').cut(500)", 'live')).toMatchObject({ isLine: true, imports: [] })
    expect(exampleFor("bass('a2*8').cut(500)", 'imports')).toBeUndefined()
    expect(exampleFor('Kick(4)', 'live')).toBeUndefined()
    expect(exampleFor("chord('C4', 'major')  // → ['C4']", 'imports')).toBeUndefined()
    const insertion = exampleFor('const a = [Kick(4), HiHat(8)]', 'imports')
    const code = "import { Song } from '@score/dsl'\n"
    expect(withChanges(code, (insertion?.imports ?? []).flatMap(([name, from]) => withImport(code, name, from)))).toBe("import { Song, Kick, HiHat } from '@score/dsl'\n")
  })
})

it('knows which words a song has', () => {
  expect([kindOfSong("kick('x')"), kindOfSong("import { Song } from '@score/dsl'\nexport default Song({})")]).toEqual(['live', 'imports'])
})

it('takes a text apart into paragraphs and code', () => {
  expect(paragraphsOf('Write `x` for\na hit.\n\n**Then**\n- one')).toEqual([
    [{ text: 'Write ', isCode: false }, { text: 'x', isCode: true }, { text: ' for a hit.', isCode: false }], [{ text: 'Then\n- one', isCode: false }],
  ])
})
