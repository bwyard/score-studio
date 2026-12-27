import { describe, expect, it } from 'vitest'
import { withChanges, withImport } from '../src/index.js'

const after = (code: string, name = 'Kick', from = '@score/dsl'): string => withChanges(code, withImport(code, name, from))

describe('importing a name', () => {
  it('goes into the list that is there', () => {
    expect(after("import { Song } from '@score/dsl'\n")).toBe("import { Song, Kick } from '@score/dsl'\n")
    expect(after("import {\n  Song,\n} from \"@score/dsl\"\n")).toBe("import {\n  Song, Kick\n} from \"@score/dsl\"\n")
    expect(after("import {} from '@score/dsl'\n")).toBe("import { Kick} from '@score/dsl'\n")
  })

  it('gets a line of its own after the others for another package', () => {
    const code = "import { Song } from '@score/dsl'\nimport * as math from '@score/math'\n\nexport default Song({ tracks: [Ki"
    expect(after(code, 'euclidean', '@score/patterns')).toBe(code.replace("math'\n", "math'\nimport { euclidean } from '@score/patterns'\n"))
    expect(after(code, 'sin', '@score/math')).toBe(code.replace("math'\n", "math'\nimport { sin } from '@score/math'\n"))
    expect(after('export default 1\n')).toBe("import { Kick } from '@score/dsl'\nexport default 1\n")
  })

  it('leaves comments and types alone', () => {
    expect(after("import {\n  Song, // the song's own\n  Snare // the last one\n} from '@score/dsl'\n"))
      .toBe("import {\n  Song, // the song's own\n  Snare, Kick // the last one\n} from '@score/dsl'\n")
    expect(after("import { Song /* and more */ } from '@score/dsl'\n")).toBe("import { Song, Kick /* and more */ } from '@score/dsl'\n")
    expect(after("import { Song /* Kick, */ } from '@score/dsl'\n")).toBe("import { Song, Kick /* Kick, */ } from '@score/dsl'\n")
    expect(after("import type { Part } from '@score/dsl'\nexport default 1\n"))
      .toBe("import type { Part } from '@score/dsl'\nimport { Kick } from '@score/dsl'\nexport default 1\n")
    expect(after("/*\nimport { Song } from '@score/dsl'\n*/\nexport default 1\n")).toMatch(/^import { Kick } from/)
    expect(after("const a = '/*'\nimport { Song } from '@score/dsl'\nconst b = '*/'\n")).toContain('{ Song, Kick }')
  })

  it('changes nothing when it is there, or in a live song', () => {
    expect(withImport("import { Kick, Song } from '@score/dsl'", 'Kick', '@score/dsl')).toEqual([])
    expect(withImport("import { Kick as K } from '@score/dsl'", 'Kick', '@score/dsl')).toHaveLength(1)
    expect(withImport("kick('x*4')", 'Kick', '@score/dsl')).toEqual([])
  })
})
