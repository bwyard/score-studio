import { readdirSync, readFileSync } from 'node:fs'
import * as reference from '@score/reference'
import { expect, it } from 'vitest'

const folder = new URL('../src/', import.meta.url)

/** Lines such as `search('louder')[0]?.id // → '.vol'` in the comments. */
const claims = readdirSync(folder).filter(file => file !== 'generated.ts').flatMap(file =>
  Array.from(readFileSync(new URL(file, folder), 'utf8').matchAll(/^ \* (.+?) +\/\/ → (.+)$/gm), ([, code = '', result = '']) => [code, result] as const))

const valueOf = (code: string): unknown => Function(...Object.keys(reference), `return ${code}`)(...Object.values(reference)) as unknown

it('has examples in its comments', () => { expect(claims.length).toBeGreaterThan(7) })

it.each(claims)('is right that %s gives %s', (code, result) => { expect(valueOf(code)).toEqual(valueOf(result)) })
