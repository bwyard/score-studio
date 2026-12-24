// Writes docs/commands.md and docs/functions.md from the comments in packages/*/src.
// Every example is run first. fixtures/commands.json holds what they send to the engine, and a Rust
// test (commands.rs) writes what the engine ignores to fixtures/ignored.json, so the pages can say it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as dsl from '@score/dsl'
import * as effects from '@score/effects'
import * as math from '@score/math'
import * as pattern from '@score/pattern'
import { resolveBar, unheard } from '@score/resolver'
import ts from 'typescript'

const root = new URL('../', import.meta.url)
const inRepo = path => fileURLToPath(new URL(path, root)).replaceAll('\\', '/')

/** Everything a song can import, and the instruments of live songs. */
export const SCOPE = { ...Object.fromEntries(Object.entries(dsl.LIVE_INSTRUMENTS).map(([name, { make }]) => [name, make])), ...effects, ...math, ...pattern, ...dsl }

const COMMANDS = [
  ['Song', 'dsl', ['song', 'track', 'sections', 'bus']],
  ['Drums and samples', 'dsl', ['percussion']],
  ['Melodic instruments', 'dsl', ['melodic']],
]
const FUNCTIONS = [
  ['Patterns', 'pattern', ['euclidean', 'transforms', 'types']],
  ['Notes, scales and chords', 'dsl', ['theory', 'notes', 'notation', 'modifiers']],
  ['Scale and chord notes', 'pattern', ['scales']],
  ['Movement', 'dsl', ['modulation']],
  ['Effects', 'effects', ['descriptors']],
  ['Math', 'math', ['transforms', 'polyrhythm', 'fibonacci', 'stochastic', 'ouprocess', 'entropy', 'logistic', 'lorenz', 'lsystem', 'lyapunov', 'wolfram', 'circle', 'tuning', 'rk4']],
  ['Making your own', 'dsl', ['chain', 'sequence']],
]
/** Exported for other packages. Songs do not need them. */
const NOT_FOR_SONGS = ['validators', 'genre', 'groove', 'live', 'layers']

// ── Reading the comments ──────────────────────────────────────────────────────

const plain = parts => ts.displayPartsToString(parts).replace(/\r/g, '').replace(/\{@link (\w+)\}/g, '`$1`').trim()

const paramOf = text => {
  const [, name = '', about = ''] = /^(\S+)\s*(?:- )?([\s\S]*)$/.exec(text) ?? []
  return { name, about: about.replace(/\s*\n\s*/g, ' ') }
}

const codeOf = text => (/```\w*\n([\s\S]*?)```/.exec(text)?.[1] ?? text.replace(/^`([\s\S]*)`$/, '$1')).trimEnd()

const describe = (checker, name, symbol) => {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  const [declaration] = target.getDeclarations() ?? []
  const signature = checker.getSignaturesOfType(checker.getTypeOfSymbolAtLocation(target, declaration), ts.SignatureKind.Call)[0]
  const tags = target.getJsDocTags(checker).map(tag => ({ name: tag.name, text: plain(tag.text) }))
  const textOf = wanted => tags.filter(tag => tag.name === wanted).map(tag => tag.text)
  return {
    name,
    file: /([^/]+)\.ts$/.exec(declaration.getSourceFile().fileName)?.[1] ?? '',
    isFunction: signature !== undefined,
    parameters: signature?.parameters.map(parameter => ({
      name: parameter.name,
      optional: parameter.valueDeclaration.questionToken !== undefined || parameter.valueDeclaration.initializer !== undefined,
      rest: parameter.valueDeclaration.dotDotDotToken !== undefined,
    })) ?? [],
    summary: plain(target.getDocumentationComment(checker)),
    params: textOf('param').map(paramOf),
    returns: textOf('returns')[0],
    examples: textOf('example').map(codeOf),
  }
}

/** Read every documented name songs can use. */
export const readComments = () => {
  const entries = ['dsl', 'pattern', 'effects', 'math'].map(name => inRepo(`packages/${name}/src/index.ts`))
  const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile(inRepo('tsconfig.base.json'), ts.sys.readFile).config, ts.sys, inRepo('.'))
  const program = ts.createProgram(entries, { ...options, noEmit: true, composite: false })
  const checker = program.getTypeChecker()

  const functions = entries.flatMap((entry, i) => {
    const source = program.getSourceFile(entry)
    return checker.getExportsOfModule(checker.getSymbolAtLocation(source))
      .map(symbol => ({ pack: ['dsl', 'pattern', 'effects', 'math'][i], ...describeValue(checker, symbol) }))
      .filter(({ name, file }) => name !== undefined && !NOT_FOR_SONGS.includes(file))
  })

  const types = program.getSourceFile(inRepo('packages/dsl/src/chain.types.ts'))
  const melodic = program.getSourceFile(inRepo('packages/dsl/src/melodic.ts'))
  const membersOf = node => node.members ?? node.type.members
  const groupOf = (title, node) => ({
    title,
    summary: plain(checker.getSymbolAtLocation(node.name).getDocumentationComment(checker)),
    methods: membersOf(node).map(member => describe(checker, member.name.getText(), checker.getSymbolAtLocation(member.name))),
  })
  const groups = types.statements
    .filter(node => ts.isTypeAliasDeclaration(node) && /^(?!Chain).+Methods$/.test(node.name.text))
    .map(node => groupOf(node.name.text.replace('Methods', ''), node))
  const extras = melodic.statements
    .filter(node => ts.isInterfaceDeclaration(node))
    .map(node => ({ ...groupOf(`Only on ${node.name.text.replace('Part', '')}`, node), instrument: node.name.text.replace('Part', '') }))
  return { groups: [...groups, ...extras], functions }
}

const describeValue = (checker, symbol) => {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return target.flags & ts.SymbolFlags.Value ? describe(checker, symbol.name, symbol) : {}
}

// ── Running the examples ──────────────────────────────────────────────────────

const RESULT = /^(.*\S)\s*\/\/ → (.+)$/

const near = (actual, expected) => {
  if (typeof actual === 'number' && typeof expected === 'number') return Math.abs(actual - expected) <= 0.01 * Math.max(1, Math.abs(expected))
  if (typeof actual !== 'object' || typeof expected !== 'object' || actual === null || expected === null) return Object.is(actual, expected)
  const [a, b] = [Object.keys(actual), Object.keys(expected)]
  return a.length === b.length && b.every(key => near(actual[key], expected[key]))
}

const literal = text => {
  try { return { value: Function(`return (${text})`)() } } catch { return undefined }
}

const check = (run, text) => {
  const actual = run()
  const expected = literal(text.replace(/\s{2,}\(.*$/, ''))
  if (expected !== undefined && !near(actual, expected.value)) throw new Error(`gives ${JSON.stringify(actual)}, not ${text}`)
  return actual
}

/** `x // → y` checks that x gives y. */
const withChecks = line => {
  const [, expression, expected] = RESULT.exec(line) ?? []
  return expression === undefined || expression.startsWith('//') ? line : `check(() => (${expression}), ${JSON.stringify(expected)});`
}

/** Keep what a statement makes, so a page can tell whether it is heard. */
const keeping = (statement, source) => {
  if (ts.isVariableStatement(statement)) {
    const names = statement.declarationList.declarations.map(({ name }) => name.getText(source)).filter(name => !name.startsWith('{'))
    return `${statement.getText(source)}\nmade.push(${names.join(', ')})`
  }
  if (ts.isExpressionStatement(statement) || ts.isExportAssignment(statement)) return `made.push(${statement.expression.getText(source)})`
  return ts.isImportDeclaration(statement) ? '' : statement.getText(source)
}

/** Run an example as a song would, and return everything it makes. */
export const runExample = code => {
  const source = ts.createSourceFile('example.ts', code.split('\n').map(withChecks).join('\n'), ts.ScriptTarget.ESNext, true)
  const body = source.statements.map(statement => keeping(statement, source)).join('\n')
  const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ESNext } }).outputText
  return Function(...Object.keys(SCOPE), 'check', `const made = []; { ${js}\n} return made`)(...Object.values(SCOPE), check)
}

/** The track an example follows or plays into, because without one the command does nothing. */
const followedBy = ({ _sidechain: { source } = {}, _out: bus }) =>
  [...(typeof source === 'string' ? [dsl.LIVE_INSTRUMENTS[source].make('x')] : []), ...(bus === undefined ? [] : [dsl.Bus().name(bus)])]

const songOf = made => {
  if (made?._type === 'SongDefinition') return { ...made, seed: 1 }
  return made?._type === 'ChainablePart' ? dsl.Song({ bpm: 120, seed: 1, tracks: [made, ...followedBy(made)] }) : undefined
}

/** The songs an example makes. One that writes a whole song shows what its parts do there, not alone. */
const songsIn = item => item.examples.flatMap(example => {
  const made = runExample(example)
  const songs = made.filter(one => one?._type === 'SongDefinition')
  return (songs.length > 0 ? songs : made).map(songOf).filter(song => song !== undefined)
})

const planOf = song => {
  try {
    return resolveBar(song, 0)
  } catch (error) {
    // The resolver names instruments that are planned. Anything else is a mistake in the example.
    if (/instrument yet/.test(error.message)) return undefined
    throw error
  }
}

const keyOf = (item, before) => `${before}${item.name}`

/** Effects have no part of their own, so they are put on one. */
const asPart = item => item.file === 'descriptors' ? { ...item, examples: [`Kick({ effects: [${item.name}()] })`] } : item

const everything = ({ groups, functions }) => [
  ...groups.flatMap(({ methods, instrument = '' }) => methods.map(item => [keyOf(item, `${instrument}.`), item])),
  ...functions.map(item => [keyOf(item, ''), asPart(item)]),
]

/** What every example sends to the engine in its first bar, by command. */
export const examplePlans = comments => Object.fromEntries(everything(comments).flatMap(([key, item]) => {
  const plans = songsIn(item).map(planOf).filter(plan => plan !== undefined)
  return plans.length === 0 ? [] : [[key, plans]]
}))

const plansText = plans => `{\n${Object.entries(plans).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n')}\n}\n`

/** Commands that something along the way ignores. */
const silentKeys = comments => {
  const ignored = JSON.parse(readFileSync(inRepo('fixtures/ignored.json'), 'utf8'))
  return new Set(everything(comments)
    .filter(([key, item]) => key in ignored || songsIn(item).some(song => planOf(song) === undefined || unheard(song).length > 0))
    .map(([key]) => key))
}

// ── Writing the pages ─────────────────────────────────────────────────────────

const anchor = title => title.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-')
const call = ({ name, parameters }) =>
  `${name}(${parameters.map(p => `${p.rest ? '...' : ''}${p.name}${p.optional ? '?' : ''}`).join(', ')})`

const entry = (item, { before = '', silent }) => [
  `### \`${before}${item.isFunction ? call(item) : item.name}\``,
  ...(silent ? ['*Does nothing yet.*'] : []),
  item.summary,
  ...(item.params.length === 0 ? [] : [item.params.map(({ name, about }) => `- \`${name}\`: ${about}`).join('\n')]),
  ...(item.returns === undefined || item.file === 'percussion' || item.file === 'melodic' ? [] : [`Returns: ${item.returns}`]),
  `\`\`\`js\n${item.examples.join('\n')}\n\`\`\``,
].join('\n\n')

const page = (title, intro, sections) => `${[
  `<!-- Generated by \`pnpm generate\` from the comments in packages/*/src. Edit those instead. -->`,
  `# ${title}`,
  ...intro,
  sections.map(section => `- [${section.title}](#${anchor(section.title)})`).join('\n'),
  ...sections.flatMap(section => [`## ${section.title}`, ...section.body]),
].join('\n\n')}\n`

const sectionsOf = (list, functions, silent) => list.map(([title, pack, files]) => ({
  title,
  body: [
    ...(pack === 'dsl' ? [] : [`From \`@score/${pack}\`.`]),
    ...functions.filter(item => item.pack === pack && files.includes(item.file)).map(item => entry(item, { silent: silent.has(keyOf(item, '')) })),
  ],
}))

/** Whether the engine lacks an instrument, by what it says about an example with it. */
const isPlanned = name => {
  const { instrumentType } = dsl.LIVE_INSTRUMENTS[name].make('a4')
  const ignored = readFileSync(inRepo('fixtures/ignored.json'), 'utf8')
  return ignored.includes(`no '${instrumentType}' instrument`)
}

const instrumentTable = () => ['| Name | What it is |', '|---|---|', ...Object.entries(dsl.LIVE_INSTRUMENTS)
  .map(([name, { about }]) => `| \`${name}\` | ${about}${isPlanned(name) ? '. *Makes no sound yet*' : ''} |`)].join('\n')

const NOTATION = [
  ['x ~ x ~', 'a hit, a rest, a hit, a rest. `-` and `.` are rests too, and hits can stand together: `x-x-`'],
  ['a2 c#3 eb3', 'notes, each a third of the bar'],
  ['am f c g', 'chords, moving to the next by small steps. `c` is major, `cm` minor, and `cmaj7`, `cm7`, `cdom7`, `csus4`, `cdim` and more work too. A bass or a horn plays the root'],
  ['0 2 4 7', 'steps of the scale that `key()` sets, from 0 for its root. `-1` is the one below. Text with only `0` and `1` is rests and hits, and next to those `10` and `11` are steps'],
  ['x*4', 'four in the time of one'],
  ['a2 [c3 e3]', 'two in the time of one'],
  ['<a2 c3>', 'one in each bar, in turn'],
  ['[a2,c3,e3]', 'all at once'],
  ['a2 _ _ c3', 'hold the note. `a2@3 c3` is the same'],
  ['a2!3 c3', 'the same step three times'],
  ['x(3,8)', 'three hits spread over eight steps'],
  ['x*8?', 'each hit plays half of the time. `?0.2` leaves out one in five'],
]

const notationTable = () => ['| Text | What it plays |', '|---|---|', ...NOTATION.map(([text, about]) => {
  dsl.readPhrase(text)
  return `| \`${text}\` | ${about} |`
})].join('\n')

const LIVE_SONG = `bpm(128)

kick('x*4')
hat('x*8').vol(.3).swing(.2)
bass('a2 ~ c3 [a2 e3]').cut(500).every(4, fast(2))`

const WRITING = () => `A song is a list of tracks, one on each line:

\`\`\`js
${LIVE_SONG}
\`\`\`

Put \`//\` in front of a line and it stops. The quotes hold what the track plays, and each command after it changes one thing. Commands can come in any order, except that effects work in the order they are written.

### Instruments

${instrumentTable()}

### What goes between the quotes

Text fills one bar, however many steps it has.

${notationTable()}

\`key('a minor')\` sets the key for notes written as numbers. Any scale works, such as \`key('f# dorian')\`, and without one it is C major. \`.scale('minor', 'e')\` gives one track another.

For drums a number also works: \`kick(4)\` spreads four hits over the bar.

### Names

\`lead = synth('a4 c5')\` is a track called lead. \`lead.vol(.5)\` on a later line changes it. Commands without an instrument are a sound you can use again:

\`\`\`js
dark = cut(400).res(5)

bass('a2*8').use(dark)
synth('a3 ~').use(dark)
\`\`\`

### Playing live

Write one of these on a line of its own and take it away again:

| Line | What it does |
|---|---|
| \`mute('kick hat')\` | silences those tracks |
| \`solo('lead')\` | silences all others |
| \`hush()\` | silences everything |

### Changing now and then

\`\`\`js
kick('x*4').every(4, fast(2))
snare('- x - x').fill(8, stutter(2))
hat('x*8').sometimes(rev)
\`\`\`

\`.every(4)\` is the first of four bars and \`.fill(4)\` the last. \`.often()\`, \`.sometimes()\` and \`.rarely()\` pick bars by chance, the same ones each time with the same seed.

### Moving settings

\`bass('a2*8').wobble(1)\` sweeps the filter once a bar. The [commands that move a setting](#movement) cover most of it, and \`.modulate()\` takes any of these:

| Source | What it does |
|---|---|
| \`lfo(2, .5)\` | a wave, twice a second, half as deep. A third value is its shape: \`'triangle'\`, \`'square'\` or \`'sawtooth'\` |
| \`ramp(8)\` | rises over 8 bars to where the setting is, then stays |
| \`lorenz()\` | chaos that never repeats |
| \`ou()\` | wanders at random around the middle |
| \`logistic()\` | a chaotic new value on every 16th |

\`\`\`js
bass('a2*8').modulate('cut', ramp(16))
hat('x*16').modulate('pan', ou())
\`\`\`

### Mixing

Effects work in the order they are written. For the usual jobs there is one word:

\`\`\`js
kick('x*4').punch()
bass('a2*8').warm().smooth()
hat('x*8').bright().lowcut(3000)
\`\`\`

\`.room()\`, \`.hall()\` and \`.echo()\` put a track in a space of its own. To share one between tracks, send some of each to it. These three are always there:

\`\`\`js
snare('- x - x').send('room', .3)
synth('a4 c5').send('room', .2).send('echo', .4)
\`\`\`

A \`bus\` is a line that tracks go through. Give it the names of the tracks to make a group, with one level and one set of effects:

\`\`\`js
kick('x*4')
hat('x*8')
drums = bus('kick hat').punch().vol(.9)

space = bus().hall().lowcut(300)
synth('a4 c5').send('space', .4)
\`\`\`

### Sections

Without sections every track loops. With them the song goes through each one, then starts again:

\`\`\`js
kick('x*4')
hat('x*8')
bass('a2*8')

intro(16, 'kick hat')
build(8, 'hat bass')
drop(32)
\`\`\`

The number is a length in bars. A section without names plays every track. The five are \`intro\`, \`build\`, \`drop\`, \`breakdown\` and \`outro\`.

### Songs with imports

A file with \`import\` or \`export\` in it is an ordinary module, which can use [every function](functions.md) and other files. The instruments have the longer names listed below, and the file ends with the song:

\`\`\`js
import { Song, Kick, Bass303 } from '@score/dsl'

const kick = Kick('x*4')
const bass = Bass303('a2 ~ c3 [a2 e3]').cut(500)

export default Song(128, [kick, bass])
\`\`\``

/** Make every file, by path. */
export const generateDocs = () => {
  const comments = readComments()
  const { groups, functions } = comments
  const silent = silentKeys(comments)
  const methods = groups.map(({ title, summary, methods: items, instrument }) => ({
    title,
    body: [
      ...(instrument === undefined ? [summary] : []),
      ...items.map(item => entry(item, { before: '.', silent: silent.has(keyOf(item, `${instrument ?? ''}.`)) })),
    ],
  }))
  return {
    'docs/commands.md': page('Commands', [WRITING(), 'The functions for patterns, scales, effects and math are on [their own page](functions.md).'],
      [...sectionsOf(COMMANDS, functions, silent), ...methods]),
    'docs/functions.md': page('Functions', ['Helpers for building patterns, notes and effects. The commands of instruments are on [their own page](commands.md).'],
      sectionsOf(FUNCTIONS, functions, silent)),
    'fixtures/commands.json': plansText(examplePlans(comments)),
  }
}

/** Functions that no page shows. */
export const missingFromPages = ({ functions }) =>
  functions.filter(({ pack, file }) => ![...COMMANDS, ...FUNCTIONS].some(([, from, files]) => from === pack && files.includes(file))).map(({ name }) => name)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  Object.entries(generateDocs()).forEach(([path, text]) => { writeFileSync(inRepo(path), text) })
}
