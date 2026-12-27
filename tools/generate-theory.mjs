// Writes the notes, scales and chords of the song language from fixtures/theory.json,
// which the engine writes. It is copied from there.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const tablesPath = fileURLToPath(new URL('../fixtures/theory.json', import.meta.url))
export const outputPath = fileURLToPath(new URL('../packages/dsl/src/theory.generated.ts', import.meta.url))

const quoted = text => `'${text}'`
const list = items => `[${items.join(', ')}]`
const map = (name, about, type, rows) =>
  `/** ${about} */\nexport const ${name}: ReadonlyMap<string, ${type}> = new Map([\n${rows.map(([key, value]) => `  [${quoted(key)}, ${value}],\n`).join('')}])\n`

export const generateTheory = () => {
  const { notes, scales, chords } = JSON.parse(readFileSync(tablesPath, 'utf8'))
  const steps = 'ReadonlyArray<number>'
  return [
    '// Generated from fixtures/theory.json by `pnpm generate`. Do not edit.\n',
    `/** The twelve notes from C, with sharps. */\nexport const NOTE_NAMES: ReadonlyArray<string> = ${list(notes.map(quoted))}\n`,
    map('SCALE_STEPS', 'Every scale, in semitones above its root.', steps, scales.map(scale => [scale.name, list(scale.steps)])),
    map('SCALE_ALIASES', 'Shorter names for the scales people mean most often.', 'string', scales.flatMap(scale => scale.aliases.map(alias => [alias, quoted(scale.name)]))),
    map('CHORD_STEPS', 'Every chord, in semitones above its root.', steps, chords.map(chord => [chord.name, list(chord.steps)])),
    map('CHORD_ENDINGS', 'How chords are written after their root. `a7` is a note, so the chord is `adom7`.', 'string', chords.flatMap(chord => chord.endings.map(ending => [ending, quoted(chord.name)]))),
  ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(outputPath, generateTheory())
