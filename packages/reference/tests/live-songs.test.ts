import { readLiveSong } from '@score/play'
import { helpAt } from '@score/reference'
import { describe, expect, it } from 'vitest'
import { completions, cut, help, labels } from './helpers.js'

describe('a live song with declarations', () => {
  it.each([
    ['let', 'let n = 4\n'], ['const', 'const n = 4\n'], ['var', 'var n = 4\n'], ['a function', "function four() { return 'x*4' }\n"], ['an arrow', 'const four = () => 4\n'],
    ['a word that starts like import', 'imported = 4\n'], ['a variable that is called like a word of imports', 'from = 4\n'],
  ])('is a live song with %s', (_name, before) => {
    expect(() => readLiveSong(`${before}kick('x')`)).not.toThrow()
    expect(labels(`${before}ki|`)).toEqual(['kick', 'kick909', 'kick808'])
    expect(labels(`${before}kick(4).|`)).toContain('fast')
    expect(help(`${before}ki|ck('x')`)?.id).toBe('kick')
    expect(help(`${before}kick('x').vol(|)`)?.id).toBe('.vol')
  })

  it('has its variables as tracks and values', () => {
    expect(labels("let n = 4\nkick(n).|")).toContain('fast')
    expect(labels("const low = bass('a2')\nkick('x').duck('|')")).toEqual(['low'])
    expect(labels("const lead = fm6('a4')\nlead.algo|")).toEqual(['algorithm'])
  })

  it.each([
    ['import', "import { Kick } from '@score/dsl'\n"], ['export', 'export const n = 4\n'], ['import with a bracket', "const n = 1; import { Kick } from '@score/dsl'\n"], ['a whole module', "import '@score/dsl'\n"],
  ])('has imports with %s', (_name, before) => {
    expect(completions(`${before}Kic|`)[0]).toMatchObject({ label: 'Kick' })
    expect(labels(`${before}hush|`)).toEqual([])
  })

  it.each([['import()', "import('./other.js')\nki|"], ['import in text', "'import { x }'\nki|"], ['export as a command', "kick('x')\n  .export\nki|"], ['import in a comment', '// import\nki|']])(
    'has none with %s', (_name, marked) => { expect(labels(marked)).toContain('kick') })
})

describe('the first line of a file', () => {
  it('is read behind the mark that some editors put there', () => {
    expect(labels('﻿ki|')).toEqual(['kick', 'kick909', 'kick808'])
    expect(labels("﻿kick('x').cru|")).toEqual(['crunch', 'crush'])
    const { code, position } = cut("﻿ki|ck('x')")
    expect(helpAt(code, position)).toMatchObject({ id: 'kick', from: 1, to: 5 })
    expect(labels("﻿low = bass('a2')\nkick('x').duck('|')")).toEqual(['low'])
    expect(labels("﻿import { Kick } from '@score/dsl'\nKic|")).toContain('KickHardstyle')
  })
})

describe('names with accents', () => {
  it.each([['one letter', 'mélo'], ['two characters', 'mélo'], ['another alphabet', '音楽']])('are names, written as %s', (_name, name) => {
    expect(labels(`${name} = synth('a4')\n${name}.cru|`)).toEqual(['crunch', 'crush'])
    expect(labels(`${name} = synth('a4')\nother = ${name.slice(0, 1)}|`)).toContain(name)
  })
})

describe('a function written with its word', () => {
  it.each([
    ['without a name', "kick('x').every(4, function (p) { return p.cru| })"], ['with a name', "kick('x').every(4, function louder(p) { return p.cru| })"],
    ['over several lines', "kick('x').every(4, function (p) {\n  return p.cru|\n})"], ['at the start of a line', 'function dark(p) {\n  return p.cru|\n}'], ['with more parameters', 'const dark = function (p, size) { return p.cru| }'],
  ])('knows what it gets %s', (_name, marked) => { expect(labels(marked)).toEqual(['crunch', 'crush']) })

  it('knows the instrument', () => {
    expect(completions("fm6('a4').every(4, function (p) { return p.algo| })")[0]).toMatchObject({ label: 'algorithm', fit: 'works' })
    expect(completions("kick('x').every(4, function (p) { return p.algorithm| })")[0]).toMatchObject({ label: 'algorithm', fit: 'missing' })
  })

  it('offers its parameters, and only inside it', () => {
    expect(labels("kick('x').every(4, function (part) { return pa| })")[0]).toBe('part')
    expect(labels("kick('x').every(4, function (part) { return part }).layer(par|)")).toEqual([])
    expect(labels('if (part) { par| }')).toEqual([])
  })
})

describe('words that a song did not import', () => {
  const MODULE = "import { Kick } from '@score/dsl'\n"
  const offered = (marked: string, wanted: string) => completions(marked).find(({ label }) => label === wanted)

  it('say which package they are from', () => {
    expect(offered(`${MODULE}const one = |`, 'Snare')?.importFrom).toBe('@score/dsl')
    expect(offered(`${MODULE}const one = |`, 'range')?.importFrom).toBe('@score/math')
    expect(offered(`${MODULE}const one = |`, 'Kick')).not.toHaveProperty('importFrom')
    expect(offered('one = |', 'lfo')).not.toHaveProperty('importFrom')
    expect(offered('one = |', 'kick')).not.toHaveProperty('importFrom')
    expect(offered('import { | }', 'Snare')).not.toHaveProperty('importFrom')
  })

  it('come after those it imported, which are written as what they are', () => {
    const all = labels("import { Conga } from '@score/dsl'\nimport { range } from '@score/math'\nconst one = |")
    expect(all.slice(0, 2).sort()).toEqual(['Conga', 'range'])
    expect(offered(`${MODULE}const one = Ki|`, 'Kick')).toMatchObject({ kind: 'instrument', insert: "Kick('')" })
  })

  it('are not the ones that were imported under another name', () => {
    const all = completions("import { Kick as Boom } from '@score/dsl'\nconst one = |")
    expect(all.find(({ label }) => label === 'Kick')?.importFrom).toBe('@score/dsl')
    expect(all.find(({ label }) => label === 'Boom')).toMatchObject({ kind: 'name' })
  })
})
