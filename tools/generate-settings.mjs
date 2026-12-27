// Writes what a song and every instrument and effect let you set from schema/settings.json, which the engine writes. It is copied from there.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const listPath = fileURLToPath(new URL('../schema/settings.json', import.meta.url))
export const outputPath = fileURLToPath(new URL('../packages/dsl/src/settings.generated.ts', import.meta.url))

const text = value => typeof value === 'string' ? `'${value}'` : Array.isArray(value) ? `[${value.map(text).join(', ')}]` : String(value)
const key = name => /^\w+$/.test(name) ? name : `'${name}'`
const row = setting => `{ ${Object.entries(setting).map(([name, value]) => `${name}: ${text(value)}`).join(', ')} }`
const rows = settings => Object.entries(settings).map(([name, setting]) => `    ${key(name)}: ${row(setting)},\n`).join('')
const table = (name, about, all) =>
  `/** ${about} */\nexport const ${name}: Readonly<Record<string, Settings>> = {\n${Object.entries(all).map(([owner, settings]) => `  ${key(owner)}: {\n${rows(settings)}  },\n`).join('')}}\n`

export const generateSettings = () => {
  const { song, instruments, effects } = JSON.parse(readFileSync(listPath, 'utf8'))
  return [
    '// Generated from schema/settings.json by `pnpm generate`. Do not edit.\n',
    `/** What a setting can be: a number, or one of some words or numbers, or on and off. */
export type Setting = (
  | { readonly least: number; readonly most: number; readonly isWhole?: boolean }
  | { readonly choices: ReadonlyArray<string | number | boolean> }
) & {
  /** What the number counts. Nothing for one without a unit, such as a ratio. A share is a part of the whole. */
  readonly unit?: 'Hz' | 's' | 'cents' | 'semitones' | 'dB' | 'share' | 'bpm'
  /** What it is when nobody sets it. Nothing when no value stands for that. */
  readonly usual?: number | string | boolean
}\n`,
    '/** Settings by name. One inside a group has a dot in its name. */\nexport type Settings = Readonly<Record<string, Setting>>\n',
    `/** What the engine lets you set on a song. */\nexport const SONG_SETTINGS: Settings = {\n${Object.entries(song).map(([name, setting]) => `  ${key(name)}: ${row(setting)},\n`).join('')}}\n`,
    table('INSTRUMENT_SETTINGS', 'Everything the engine lets you set on an instrument.', instruments),
    table('EFFECT_SETTINGS', 'Everything the engine lets you set on an effect.', effects),
  ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(outputPath, generateSettings())
