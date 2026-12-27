import { describe, expect, it } from 'vitest'
import { moduleScript } from '../src/module-song.js'

const SHELF = { '@score/dsl': ['Kick', 'Song'], '@score/pattern': ['rev'] }
const read = (code: string) => moduleScript(code, SHELF)
const linked = (code: string) => read(code).link(name => `blob:${name}`)

describe('a song with imports', () => {
  it('names each package once', () => {
    expect(read("import { Kick } from '@score/dsl'\nimport * as all from '@score/dsl'\nimport { rev } from '@score/pattern'").packages)
      .toEqual(['@score/dsl', '@score/pattern'])
  })

  it.each([
    ['on one line', "import { Kick } from '@score/dsl'"],
    ['over several lines', 'import {\n  Kick, // the drum\n  Song as Track,\n} from "@score/dsl"'],
    ['everything at once', "import * as score from '@score/dsl'"],
    ['only to run it', "import '@score/dsl'"],
    ['to pass it on', "export { Kick } from '@score/dsl'\nexport * from '@score/pattern'"],
  ])('gets its packages from another place and stays the same otherwise: %s', (_name, code) => {
    const before = code.replaceAll(/["']@score\/(\w+)["']/g, '"blob:@score/$1"')
    expect(linked(`${code}\nexport default 1`)).toBe(`${before}\nexport default 1`)
  })

  it('leaves names in text and comments alone', () => {
    const code = "// from '@score/dsl'\nconst text = 'import { a } from \"@score/dsl\"'\nexport default text"
    expect(linked(code)).toBe(code)
  })

  it.each([
    ['a file of its own', "\nimport { a } from './a.js'", "line 2: a song here cannot import './a.js'. It can import @score/dsl, @score/pattern"],
    ['the file system', "import fs from 'node:fs'", "line 1: a song here cannot import 'node:fs'"],
    ['a word every object has', "import 'toString'", "line 1: a song here cannot import 'toString'"],
    ['a file it passes on', "export * from 'https://example.com/a.js'", "line 1: a song here cannot import 'https://example.com/a.js'"],
    ['a name that is not there', "import {\n  Kick,\n  Kik,\n} from '@score/dsl'", "line 3: '@score/dsl' has nothing called 'Kik'"],
    ['a default that is not there', "import dsl from '@score/dsl'", "line 1: '@score/dsl' has nothing called 'default'"],
    ['a mistake', "import { Kick } from '@score/dsl'\nconst a = ;", 'line 2: Unexpected token'],
  ])('explains %s with its line', (_name, code, message) => { expect(() => read(code)).toThrow(message) })
})
