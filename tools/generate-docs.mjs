// Writes docs/commands.md and docs/functions.md from the comments in packages/*/src.
// Every example is run first. fixtures/commands.json holds what they send to the engine, and a Rust
// test (commands.rs) writes what the engine ignores to fixtures/ignored.json, so the pages can say it.
// Another one (options.rs) plays the options in fixtures/options.json with their defaults and ranges, and commands on
// every instrument from fixtures/instruments.json. It writes those that change nothing to fixtures/unmoved.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as dsl from '@score/dsl'
import * as effects from '@score/effects'
import { findInstrument } from '@score/instruments'
import * as math from '@score/math'
import * as pattern from '@score/pattern'
import { readLiveSong } from '@score/play'
import { chanceFrom, resolveBar, unheard } from '@score/resolver'
import ts from 'typescript'

const root = new URL('../', import.meta.url)
export const inRepo = path => fileURLToPath(new URL(path, root)).replaceAll('\\', '/')

/** Everything a song can import, and the instruments of live songs. */
export const SCOPE = { ...Object.fromEntries(Object.entries(dsl.LIVE_INSTRUMENTS).map(([name, { make }]) => [name, make])), ...effects, ...math, ...pattern, ...dsl }

export const COMMANDS = [
  ['Song', 'dsl', ['song', 'track', 'sections', 'bus']],
  ['Drums and samples', 'dsl', ['percussion']],
  ['Melodic instruments', 'dsl', ['melodic']],
]
export const FUNCTIONS = [
  ['Patterns', 'pattern', ['euclidean', 'transforms', 'types']],
  ['Notes, scales and chords', 'dsl', ['theory', 'notes', 'notation', 'modifiers']],
  ['Scale and chord notes', 'pattern', ['scales']],
  ['Movement', 'dsl', ['modulation']],
  ['Effects', 'effects', ['descriptors']],
  ['Math', 'math', ['transforms', 'polyrhythm', 'fibonacci', 'stochastic', 'ouprocess', 'entropy', 'logistic', 'lorenz', 'lsystem', 'lyapunov', 'wolfram', 'circle', 'tuning', 'rk4']],
  ['Making your own', 'dsl', ['chain', 'sequence']],
]
/** Exported for other packages: whole files, and single functions. Songs do not need them. */
const NOT_FOR_SONGS = ['validators', 'genre', 'groove', 'live', 'layers', 'options', 'settings.generated', 'placeInText']
/** Shown as lists, next to the function that takes them. */
const ONLY_LISTS = ['SCALE_NAMES', 'CHORD_TYPES']

// ── Reading the options ──────────────────────────────────────────────────────

const literal = text => {
  try { return { value: Function(`return (${text})`)() } } catch { return undefined }
}

/** What a parameter can be given, for tools that help while someone types. */
const kindOfType = (checker, type) => {
  const name = type.aliasSymbol?.name ?? type.symbol?.name ?? ''
  if (type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter) || name === 'Phrase') return []
  if (type.flags & ts.TypeFlags.NumberLike) return ['number']
  if (type.flags & ts.TypeFlags.StringLike) return ['text']
  if (type.flags & ts.TypeFlags.BooleanLike) return ['switch']
  if (['Moving', 'ModulationDescriptor'].includes(name)) return ['movement']
  if (['ChainablePart', 'PartDescriptor', 'AudioComponent'].includes(name)) return ['track']
  if (name === 'Change') return ['change']
  if (type.getCallSignatures().length > 0) return ['function']
  return checker.isArrayType(type) ? ['list'] : ['options']
}

/** What every part has for the engine, and no song gives. */
const FOR_PROGRAMS = ['type', 'connect', 'disconnect', 'dispose']

const typesIn = type => type.isUnion() ? type.types : [type]

const takenBy = (checker, { valueDeclaration: node }) => {
  const whole = node.type === undefined ? checker.getTypeAtLocation(node) : checker.getTypeFromTypeNode(node.type)
  const type = node.dotDotDotToken === undefined ? whole : checker.getIndexTypeOfType(whole, ts.IndexKind.Number)
  const all = typesIn(type)
  return {
    kinds: [...new Set(all.flatMap(one => kindOfType(checker, one)))],
    isSetting: ['Movable', 'Values'].includes(type.aliasSymbol?.name),
    choices: choicesOf(type),
    inside: all.filter(one => kindOfType(checker, one)[0] === 'options' && !/(Props|Params)$/.test(one.aliasSymbol?.name ?? '')).flatMap(one => optionsIn(checker, one, node)).filter(({ name }) => !name.startsWith('_') && !FOR_PROGRAMS.includes(name)),
  }
}

const RANGE = /From (-?[\d.]+) to (-?[\d.]+)\./
/** What an option takes where values are checked, when that is not what its instrument takes. */
const CHECKED = /Live songs and `\.set\(\)` take (-?[\d.]+) to (-?[\d.]+)/

const NUMBER = '`?(-?\\d*\\.?\\d+(?:/\\d+)?)`?'
const FROM_TO = new RegExp(`[Ff]rom ${NUMBER}(?:, [^,.\\d]*,)? to ${NUMBER}`)
const numberFrom = text => {
  const [over, under = 1] = text.split('/').map(Number)
  return over / under
}

/** What comes before the part about text and movement. */
export const aboutOneValue = about => about.split(/ Or (?:text|a movement)/)[0]

/** The range of a number that an explanation gives. */
export const rangeIn = about => {
  const text = aboutOneValue(about)
  const [, least, most] = FROM_TO.exec(text) ?? []
  // The depth of a wave means something else for a pitch.
  return least === undefined || text.includes('for everything else') ? undefined : [numberFrom(least), numberFrom(most)]
}

/** Whether an explanation asks for whole numbers. */
export const isWholeIn = about => /\ba whole number|\bwhole (?:semitones|octaves)/i.test(about)

/** Several values in one object are written as `name`: what it is. */
export const partsIn = about => about.split(/\s*(?=`\w+`: )/).flatMap(text => {
  const [, name, inside] = /^`(\w+)`: ([\s\S]*)$/.exec(text) ?? []
  return name === undefined ? [] : [{ name, about: inside }]
})

const isGroup = (checker, type) =>
  (type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) !== 0 && !checker.isArrayType(type) && type.getCallSignatures().length === 0

/** The words an option can be, or `true` and `false`. */
const choicesOf = type => (type.isUnion() ? type.types : [type]).flatMap(one => {
  if (one.isStringLiteral() || one.isNumberLiteral()) return [one.value]
  return one.flags & ts.TypeFlags.BooleanLiteral ? [one.intrinsicName === 'true'] : []
})

/** Every option of a type, with those inside a group as `filter.type`. A group can hold the defaults of its options. */
const optionsIn = (checker, type, node, before = '', usual = {}) => checker.getPropertiesOfType(type).flatMap(symbol => {
  const inside = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(symbol, node))
  const about = plain(symbol.getDocumentationComment(checker)).replace(/\s*\n\s*/g, ' ')
  const written = symbol.getJsDocTags(checker).find(({ name }) => name === 'defaultValue')
  const value = written === undefined ? usual[symbol.name] : literal(plain(written.text).replaceAll('`', ''))?.value
  const option = { name: `${before}${symbol.name}`, about, optional: (symbol.flags & ts.SymbolFlags.Optional) !== 0 }
  if (isGroup(checker, inside)) return [option, ...optionsIn(checker, inside, node, `${option.name}.`, value)]
  const [, least, most] = RANGE.exec(about) ?? []
  const [, from, to] = CHECKED.exec(about) ?? []
  return [{
    ...option,
    ...(value === undefined ? {} : { usual: value }),
    ...(least === undefined ? {} : { range: [Number(least), Number(most)] }),
    ...(from === undefined ? {} : { checked: [Number(from), Number(to)] }),
    isNumber: (inside.flags & ts.TypeFlags.NumberLike) !== 0 || (inside.isUnion() && inside.types.some(one => one.flags & ts.TypeFlags.Number)),
    choices: choicesOf(inside),
  }]
})

/** The options a parameter takes, when it can be an object with some. */
const optionsOf = (checker, parameter) => {
  const node = parameter.valueDeclaration
  const type = checker.getTypeOfSymbolAtLocation(parameter, node)
  const props = (type.isUnion() ? type.types : [type]).find(one => /(Props|Params)$/.test(one.aliasSymbol?.name ?? ''))
  return props === undefined ? [] : optionsIn(checker, props, node)
}

// ── Reading the comments ──────────────────────────────────────────────────────

const plain = parts => ts.displayPartsToString(parts).replace(/\r/g, '').replace(/\{@link (\w+)\s*\}/g, '`$1`').trim()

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
      ...takenBy(checker, parameter),
    })) ?? [],
    // Notes on what is pure are for people who change the code.
    summary: plain(target.getDocumentationComment(checker)).replace(/\n*BOUNDARY — [\s\S]*$/, ''),
    options: signature?.parameters.flatMap(parameter => optionsOf(checker, parameter)) ?? [],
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
      .filter(({ name, file }) => name !== undefined && ![file, name].some(one => NOT_FOR_SONGS.includes(one)) && !ONLY_LISTS.includes(name))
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
    .map(node => ({ node, instrument: node.name.text.replace('Part', '') }))
    .map(({ node, instrument }) => ({ ...groupOf(`Only on ${liveNames({ name: instrument }).join(', ')} (${instrument})`, node), instrument }))
  const words = program.getSourceFile(inRepo('packages/dsl/src/live.ts')).statements
    .find(node => ts.isTypeAliasDeclaration(node) && node.name.text === 'LiveWords')
  const { summary, methods } = groupOf('LiveWords', words)
  const live = { title: 'Lines for the whole song', summary, methods: methods.map(method => ({ ...method, isLive: true })) }
  return { groups: [live, ...groups, ...extras], functions }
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

const PACKAGES = { '@score/dsl': dsl, '@score/effects': effects, '@score/math': math, '@score/pattern': pattern }

/** An example has everything already, so its imports only have to be right. */
const checkImport = ({ moduleSpecifier, importClause }) => {
  const known = PACKAGES[moduleSpecifier.text] ?? {}
  importClause.namedBindings.elements.forEach(({ name }) => {
    if (!(name.text in known)) throw new Error(`cannot import ${name.text} from ${moduleSpecifier.text}`)
  })
  return ''
}

/** Keep what a statement makes, so a page can tell whether it is heard. */
const keeping = (statement, source) => {
  if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression) && ts.isIdentifier(statement.expression.left)) {
    return `const ${statement.expression.getText(source)}\nmade.push(${statement.expression.left.text})`
  }
  if (ts.isVariableStatement(statement)) {
    const names = statement.declarationList.declarations.map(({ name }) => name.getText(source)).filter(name => !name.startsWith('{'))
    return `${statement.getText(source)}\nmade.push(${names.join(', ')})`
  }
  if (ts.isExpressionStatement(statement) || ts.isExportAssignment(statement)) return `made.push(${statement.expression.getText(source)})`
  return ts.isImportDeclaration(statement) ? checkImport(statement) : statement.getText(source)
}

/** Run an example as a song would, and return everything it makes. */
export const runExample = code => {
  const source = ts.createSourceFile('example.js', code.split('\n').map(withChecks).join('\n'), ts.ScriptTarget.ESNext, true)
  const body = source.statements.map(statement => keeping(statement, source)).join('\n')
  return Function(...Object.keys(SCOPE), 'check', `const made = []; { ${body}\n} return made`)(...Object.values(SCOPE), check)
}

/** Run an example the way the page means it: a live song, or lines of a song with imports. */
export const runItem = ({ isLive }, code) => isLive ? [readLiveSong(code)] : runExample(code)

/** The track an example follows or plays into, because without one the command does nothing. */
const followedBy = ({ _sidechain: { source } = {}, _out: bus }) =>
  [...(typeof source === 'string' ? [dsl.LIVE_INSTRUMENTS[source].make('x')] : []), ...(bus === undefined ? [] : [dsl.Bus().name(bus)])]

const songOf = made => {
  if (made?._type === 'SongDefinition') return { ...made, seed: 1 }
  return made?._type === 'ChainablePart' ? dsl.Song({ bpm: 120, seed: 1, tracks: [made, ...followedBy(made)] }) : undefined
}

/** The songs an example makes. One that writes a whole song shows what its parts do there, not alone. */
const songsIn = item => item.examples.flatMap(example => {
  const made = runItem(item, example)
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

export const keyOf = (item, before) => `${item.isLive ? '' : before}${item.name}`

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
export const silentKeys = comments => {
  const ignored = JSON.parse(readFileSync(inRepo('fixtures/ignored.json'), 'utf8'))
  return new Set(everything(comments)
    .filter(([key, item]) => key in ignored || songsIn(item).some(song => planOf(song) === undefined || unheard(song).length > 0))
    .map(([key]) => key))
}

// ── Trying the options ───────────────────────────────────────────────────────

/** What an option needs next to it to be heard. */
const NEEDS = {
  'Filter.gain': { type: 'peaking' },
  'Limiter.release': { ceiling: -20 },
  'Gate.attack': { threshold: -14 },
  'Gate.release': { threshold: -14 },
  'Gate.ratio': { threshold: -14 },
  'Compressor.release': { threshold: -40 },
  'Sample.keyLock': { rate: 2 },
  'Sample.sustain': { decay: 0.1 },
  'FM6.pitchFall': { pitchFrom: 12 },
  'Bass808.envelope.release': { duration: 0.05 },
  'SyncLead.pitchFall': { pitchFrom: 12 },
  'Donk.envelope.release': { duration: 0.05 },
  'Mallet.speed': { tremolo: 1 },
  'Wind.envelope.decay': { envelope: { sustain: 0.5 } },
  'Wind.envelope.release': { duration: 0.05 },
  'Mallet.envelope.release': { duration: 0.05 },
  'Bass303.accentAmount': { accentSteps: [0, 8] },
  'Bass303.slideTime': { slideSteps: [2, 3, 5], pattern: ['a2', 0, 'e3', 'a2', 0, 'c3'] },
  'Bass303.filterAdsr.release': { duration: 0.05, ampAdsr: { release: 0.5 } },
}
/** What has to be done to a part before an option is heard. */
const PLAYED = { touch: part => part.vel('.3') }
const HITS = [1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
/** Options that have no default, or that decide which notes there are, which has tests where they are resolved. */
const NOT_SOUND = ['volume', 'pattern', 'effects', 'notes', 'path', 'sequence', 'duration']
/** How far inside a range a value has to sound different from its end, or the range is too wide. */
const INSIDE = 0.02
/** Options that need a larger step at their lowest and highest value, or that are never heard there: a note is over sooner. */
const STEPS = {
  'BitCrusher.bits': [INSIDE, 0.5],
  'Bass303.envDepth': [0.5, INSIDE],
  'Bass303.filterAdsr.release': [INSIDE, 0.5],
  'Chorus.voices': [0.5, 0.5],
  'Phaser.stages': [0.2, 0.2],
  'Bass303.slideTime': [INSIDE, 0.95],
  'Kick.decay': [INSIDE, 0.95],
  'Kick909.decay': [INSIDE, 0.8],
  'Sample.release': [INSIDE, 0.995],
  'Sample.fit': [INSIDE, 0.995],
  'Snare909.noiseDecay': [INSIDE, 0.8],
  'Snare909.toneDecay': [INSIDE, 0.8],
  'Gate.release': [INSIDE, 0.5],
  'Gate.threshold': [0.7, INSIDE],
  'Delay.time': [INSIDE],
  'FM6.algorithm': [0.5, 0.5],
  // It stays at its loudest, so this only decides how long a note without a length is.
  'FM6.envelope.decay': [INSIDE],
  'FM6.op1.release': [INSIDE],
  'Reese.envelope.decay': [INSIDE],
  'Hoover.envelope.decay': [INSIDE],
  'StereoWidener.width': [undefined, INSIDE],
}
const LONG = /(?:^|.)(?:envelope|adsr|ampAdsr).release$/

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Two lists of options as one, also inside their groups. */
const merged = (one, other) => ({
  ...one, ...Object.fromEntries(Object.entries(other).map(([name, value]) => [name, isObject(value) && isObject(one[name]) ? merged(one[name], value) : value])),
})
const nested = (name, value) => name.split('.').reduceRight((inside, key) => ({ [key]: inside }), value)

const partWith = ({ name, file, options }, props) => {
  if (file === 'descriptors') return dsl.Synth({ pattern: HITS, envelope: { decay: 0.3, sustain: 0.3 }, effects: [effects[name](props)] })
  const has = option => options.some(({ name: known }) => known === option)
  return dsl[name]({ ...(has('pattern') ? { pattern: HITS } : {}), ...(has('notes') ? { notes: ['c4', 'e4', 'g4'] } : {}), ...(has('path') ? { path: 'tone.wav' } : {}), ...props })
}

const trackOf = part => {
  const { id, ...track } = planOf(songOf(part)).tracks[0]
  return { id: 'a', ...track }
}

/** For one option: pairs that must sound the same, pairs that must sound different, and pairs that must not be the very same. */
const trialsOf = (item, option) => {
  const needs = NEEDS[`${item.name}.${option.name}`] ?? {}
  const group = option.name.includes('.') ? nested(option.name.replace(/\.\w+$/, ''), {}) : {}
  const played = PLAYED[option.name] ?? (part => part)
  const without = trackOf(played(partWith(item, merged(group, needs))))
  const given = value => trackOf(played(partWith(item, merged(needs, nested(option.name, value)))))
  // Some values past a range are refused, which is fine too.
  const past = value => {
    try { return [given(value)] } catch (error) {
      if (/cannot play/.test(error.message)) return []
      throw error
    }
  }
  const [least, most] = option.range ?? []
  const [low, high] = STEPS[`${item.name}.${option.name}`] ?? [INSIDE, LONG.test(option.name) ? undefined : INSIDE]
  const others = option.range === undefined ? option.choices.filter(choice => choice !== option.usual) : [option.usual === most ? least : most]
  return {
    same: [
      ...(option.usual === undefined ? [] : [[without, given(option.usual)]]),
      ...(option.range === undefined ? [] : [...past(least - 1).map(track => [given(least), track]), ...past(most * 2 + 1).map(track => [given(most), track])]),
    ],
    different: others.map(other => [without, given(other)]),
    moved: option.range === undefined ? [] : [
      ...(low === undefined ? [] : [[given(least), given(least + low * (most - least))]]),
      ...(high === undefined ? [] : [[given(most), given(most - high * (most - least))]]),
    ],
  }
}

export const isInstrument = ({ name, file }) => ['percussion', 'melodic'].includes(file) && /^[A-Z]/.test(name)

/** The pitch an instrument has when nothing says so, written out. */
const usualTrials = item => {
  const usual = /`'(\w+)'`(?: in its usual pattern)? without it/.exec(item.params.at(-1).about)?.[1]
  if (usual === undefined) return []
  const playing = value => dsl[item.name]().pattern(HITS.map(hit => hit ? value : 0))
  // The engine rounds some of these, so it has to be the nearest note.
  const near = [playing(1), playing(usual), playing(usual).pitch(1), playing(usual).pitch(-1)].map(trackOf)
  return [[`${item.name}()`, { near: [near] }]]
}

/** The call of a command or function in an example. */
const callsIn = (node, name) => {
  const called = ts.isCallExpression(node) && (ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText())
  return [...(called === name ? [node] : []), ...node.getChildren().flatMap(child => callsIn(child, name))]
}

const USUAL = /(`[^`]+`|-?\d[\d.]*) without (?:it|this line)/
/** The default that an explanation gives, as `{ value }`. */
export const usualIn = about => literal(USUAL.exec(about)?.[1]?.replaceAll('`', '') ?? '')

/** The first example, and what is around the call in it. */
export const placeOf = ({ name, examples: [example] }) => {
  // Another value gives another result than the example says.
  const source = ts.createSourceFile('example.js', example.replace(/\/\/ → .*/g, ''), ts.ScriptTarget.ESNext, true)
  const call = callsIn(source, name).at(-1)
  if (call === undefined) return undefined
  const { text } = source
  return {
    call,
    written: text,
    /** The example with other values in the call. */
    withValues: values => `${text.slice(0, call.arguments.pos)}${values.join(', ')}${text.slice(call.arguments.end)}`,
    /** The example without the call. */
    without: `${text.slice(0, ts.isPropertyAccessExpression(call.expression) ? call.expression.expression.end : call.pos)}${text.slice(call.end)}`,
  }
}

/** A command that needs a value and says what the instrument has without the command: that value has to change nothing. */
const commandTrials = ({ instrument, methods }) => methods.flatMap(item => {
  const usual = usualIn(item.params[0]?.about ?? '')
  if (item.parameters.length !== 1 || item.parameters[0].optional || usual === undefined) return []
  const place = placeOf(item)
  const [without, given, other] = [place.without, place.withValues([JSON.stringify(usual.value)]), place.written].map(code => trackOf(runExample(code).at(-1)))
  return [[`${instrument}.${item.name}()`, { same: [[without, given]], different: [[without, other]] }]]
})

/**
 * Ends of ranges that cannot be heard at the start of an example: what they make longer is over by then, or never ends.
 * The first and the last number of a bitcrusher and a stutter are close to doing nothing.
 */
const NOT_AT_ONCE = {
  least: ['.degrade(chance)', '.euclidean(steps)', '.gate(threshold)', '.release(seconds)', '.stutter(times)', 'fm6.algorithm(number)'],
  most: [
    '.augment(times)', '.bit(bits)', '.crush(bits)', '.delay(time)', '.dur(seconds)', '.echo(time)', '.euclidean(steps)', '.glide(seconds)', '.release(seconds)',
    '.slow(times)', '.stretch(bars)', '.swell(bars)',
  ],
}

const SAME_PAST = /More than ([\d.]+) sounds the same/

/** The number past which a larger one sounds the same, when an explanation gives one. */
export const mostIn = about => {
  const [, most] = SAME_PAST.exec(aboutOneValue(about)) ?? []
  return most === undefined ? undefined : Number(most)
}

/** Every track of what an example makes, with names that are the same each time. */
const tracksOf = made => {
  const parts = made.filter(part => part?._type === 'ChainablePart')
  const { tracks } = planOf(dsl.Song({ bpm: 120, seed: 1, tracks: parts.length > 1 ? parts : parts.flatMap(part => [part, ...followedBy(part)]) }))
  const names = tracks.map(({ id }) => id)
  return JSON.parse(JSON.stringify(tracks), (_, value) => names.includes(value) ? `t${names.indexOf(value)}` : value)
}

/** Each number between the brackets of a command, by what fixtures/options.json calls it. */
const numbersIn = (item, owner) => item.parameters.flatMap(({ name, kinds }, place) => {
  const about = item.params.find(param => param.name === name)?.about ?? ''
  const key = `${owner}.${item.name}(${name}`
  const parts = kinds.includes('options') ? partsIn(about) : []
  return kinds.includes('number') || parts.length > 0
    ? [{ key: `${key})`, place, about, write: String }, ...parts.map(part => ({ key: `${key}.${part.name})`, place, about: part.about, write: value => `{ ${part.name}: ${value} }` }))].filter(one => rangeIn(one.about) !== undefined && (parts.length === 0 || one.about !== about))
    : []
})

/** The values of a call with another one in some place. */
export const valuesWith = ({ arguments: given }, place, value) =>
  [...given.slice(0, place).map(node => node.getText()), value, ...given.slice(place + 1).map(node => node.getText())]

/** The ends of the range of every number a command takes: past them it is refused or sounds the same, and before them it sounds different. */
const rangeTrials = ({ instrument, methods }) => methods.filter(item => item.isLive !== true).flatMap(item => numbersIn(item, instrument === undefined ? '' : liveNames({ name: instrument })[0]).flatMap(({ key, place, about, write }) => {
  const { call, withValues } = placeOf(item)
  const given = value => tracksOf(runExample(withValues(valuesWith(call, place, write(value)))))
  const past = (value, end) => {
    try { return [[given(end), given(value)]] } catch { return [] }
  }
  const [least, most] = rangeIn(about)
  const last = mostIn(about) ?? most
  const step = isWholeIn(about) ? 1 : INSIDE * (last - least)
  return [[key, {
    same: [...past(least - 1, least), ...past(most * 2 + 1, most), ...(last === most ? [] : [[given(last), given(most)]])],
    different: [],
    moved: [
      ...(NOT_AT_ONCE.least.includes(key) ? [] : [[given(least), given(least + step)]]),
      ...(NOT_AT_ONCE.most.includes(key) ? [] : [[given(last), given(last - step)]]),
    ],
  }]]
}))

/** Every option with what must and must not change the sound, by name. */
export const optionTrials = ({ groups, functions }) => Object.fromEntries([
  ...functions.filter(item => isInstrument(item) || item.file === 'descriptors').flatMap(item => [
    ...(isInstrument(item) ? usualTrials(item) : []),
    ...item.options.filter(option => option.choices !== undefined && !NOT_SOUND.includes(option.name) && !isAgain(option))
      .map(option => [`${item.name}.${option.name}`, trialsOf(item, option)]),
  ]),
  ...groups.filter(({ instrument }) => instrument !== undefined).flatMap(commandTrials),
  ...groups.flatMap(rangeTrials),
])

// ── Trying commands on every instrument ──────────────────────────────────────

/** Commands that not every instrument has a use for, and one that shows the same for others. No value here is the usual one of an instrument. */
const TRIED = {
  attack: part => part.attack(0.2),
  decay: part => part.decay(0.02),
  sustain: part => part.sustain(0.1),
  release: part => part.dur(0.05).release(2),
  tone: part => part.tone(3000),
  cut: part => part.cut(300),
  res: part => part.res(10),
  glide: part => part.pitch('0 5 0 7').glide(0.2),
  note: part => part.note('e5'),
  octave: part => part.octave(1),
  pitch: part => part.pitch(5),
  dur: part => part.dur(0.04),
  vibrato: part => part.vibrato(6, 1),
  wobble: part => part.wobble(4),
}
/** What such a command needs on the part to be heard. */
const BEFORE = { release: part => part.dur(0.05), glide: part => part.pitch('0 5 0 7') }
export const SAME_AS = { oct: 'octave', filter: 'cut', notes: 'note', scale: 'pitch', drift: 'vibrato' }

const kindOf = name => findInstrument(dsl.LIVE_INSTRUMENTS[name].make('a4').instrumentType).kind
export const played = Object.keys(dsl.LIVE_INSTRUMENTS).filter(name => name !== 'bus')
export const drums = played.filter(name => name !== 'sample' && kindOf(name) === 'drum')

const PLAYING = {
  sample: () => dsl.LIVE_INSTRUMENTS.sample.make('tone.wav', 'x*4'),
  arp: () => dsl.LIVE_INSTRUMENTS.arp.make('c3 e3 g3', 'x*8'),
  bass: () => dsl.LIVE_INSTRUMENTS.bass.make('c3 e3 g3 c4').slide([4, 8]),
}
const playedBy = name => (PLAYING[name] ?? (() => dsl.LIVE_INSTRUMENTS[name].make(drums.includes(name) ? 'x*4' : 'c3 e3 g3 c4')))()

/** Every instrument without and with each of those commands. */
const instrumentTrials = () => Object.fromEntries(played.map(name => [name, Object.fromEntries(Object.entries(TRIED).map(([command, change]) =>
  [command, [BEFORE[command] ?? (part => part), change].map(make => trackOf(make(playedBy(name))))]))]))

const inWords = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** When a command does work on an instrument that it changes nothing on at first. */
export const UNTIL = { decay: " On `fm6` and `wind` it works once `.sustain()` is below 1, as it is on `fm6` with `.sound('bass')` and `.sound('brass')`. How long a `mallet` rings is `.ring()`." }

/** On which instruments a command changes something, when not on all. */
const worksOn = command => {
  const unmoved = JSON.parse(readFileSync(inRepo('fixtures/unmoved.json'), 'utf8'))[SAME_AS[command] ?? command] ?? []
  if (unmoved.length === 0) return []
  const list = names => inWords([
    ...(drums.every(name => names.includes(name)) ? ['the drums'] : []),
    ...names.filter(name => !drums.every(drum => names.includes(drum)) || !drums.includes(name)).map(name => `\`${name}\``),
  ])
  const moved = played.filter(name => !unmoved.includes(name))
  return [moved.length < 8 ? `Works on ${list(moved)}.` : `Does nothing on ${list(unmoved)}.${UNTIL[command] ?? ''}`]
}

/** The defaults of every effect, by the name the engine has for it. */
const usualOf = functions => Object.fromEntries(functions.filter(({ file }) => file === 'descriptors')
  .map(({ name, options }) => [effects[name]().effectType, Object.fromEntries(options.filter(({ usual }) => usual !== undefined).map(({ name: option, usual }) => [option, usual]))]))

/** Do something while chance gives the same numbers each time. */
const withoutChance = run => {
  const original = Math.random
  const { random } = chanceFrom('docs')
  Math.random = random
  try { return run() } finally { Math.random = original }
}

/** What an example makes, with the defaults of its effects written out and without the numbers that tell parts apart. */
const madeBy = (item, code, usual) => withoutChance(() => JSON.parse(
  JSON.stringify(runItem(item, code).map(made => songOf(made) ?? made ?? null).map(made => made?._type === 'SongDefinition' ? planOf(made) : made)).replace(/("(?:id|track)":"[a-z0-9-]+?)-\d+"/gi, '$1"'),
  (key, value) => key === 'effects' && Array.isArray(value) ? value.map(({ effect, params }) => ({ effect, params: { ...usual[effect], ...params } })) : value))

/** For each value a call can leave out: what an example makes without it, and with the default the page says it has. */
export const leavingOut = (item, functions) => item.parameters.flatMap(({ name, optional }, place) => {
  const about = item.params.find(param => param.name === name)?.about ?? ''
  // Several values in one object are written as `name`: what it is.
  const inside = about.split(/(?=`\w+`: )/).flatMap(text => {
    const [, option] = /^`(\w+)`: /.exec(text) ?? []
    const usual = usualIn(text)
    return option === undefined || usual === undefined ? [] : [{ parameter: `${name}.${option}`, value: { [option]: usual.value } }]
  })
  const usual = usualIn(about)
  const tried = inside.length > 0 || usual === undefined ? inside : [{ parameter: name, value: usual.value }]
  if ((!optional && item.isLive !== true) || item.options.length > 0) return []
  const example = placeOf(item)
  if (example === undefined) return []
  // Values between this one and those in the example have to be written as well.
  const before = item.parameters.slice(0, place).map((_, i) => example.call.arguments[i]?.getText())
  if (before.includes(undefined)) return []
  const made = code => madeBy(item, code, usualOf(functions))
  return tried.map(({ parameter, value }) => ({
    parameter,
    without: made(optional ? example.withValues(before) : example.without),
    given: made(example.withValues([...before, JSON.stringify(value)])),
  }))
})

/** What the first example of a command sends to the engine in 16 bars, with the command and without it. */
export const leavingItOut = item => {
  const { written, without } = placeOf(item)
  const plansOf = code => withoutChance(() => [dsl.Song({ bpm: 120, seed: 1, tracks: runExample(code).flatMap(part => [part, ...followedBy(part)]) })].map(song =>
    JSON.stringify(Array.from({ length: 16 }, (_, bar) => resolveBar(song, bar))).replace(/("(?:id|track|to|out)":"[a-z0-9-]+?)-\d+"/gi, '$1"')))
  return { written: plansOf(written), without: plansOf(without) }
}

// ── Writing the pages ─────────────────────────────────────────────────────────

const anchor = title => title.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-')
const call = ({ name, parameters }) =>
  `${name}(${parameters.map(p => `${p.rest ? '...' : ''}${p.name}${p.optional ? '?' : ''}`).join(', ')})`

const code = value => `\`${typeof value === 'string' ? `'${value}'` : String(value)}\``

/** Options without a command of their own. */
const WITHOUT_COMMAND = ['effects', 'path', 'gain', 'sequence']
export const commandOf = ({ name, choices }) => {
  const number = /^op([1-6])$/.exec(name)?.[1]
  if (number !== undefined) return `\`.op(${number}, …)\``
  return choices === undefined || WITHOUT_COMMAND.includes(name) ? '' : `\`.${dsl.commandFor(name)}()\``
}

/** Five of the six operators of an instrument have the options of the first. */
export const isAgain = ({ name }) => /^op[2-6]\./.test(name)

const optionTable = (options, isForInstrument) => {
  const row = (name, command, ...others) => `| ${[name, ...(isForInstrument ? [command] : []), ...others].join(' | ')} |`
  const defaultOf = ({ usual, optional }) => {
    if (!optional) return '*needed*'
    return usual === undefined ? '' : code(Number.isFinite(usual) ? Number(usual.toFixed(3)) : usual)
  }
  return [row('Option', 'Command', 'What it does', 'Default'), row('---', '---', '---', '---').replaceAll(' ', ''),
    ...options.filter(option => !isAgain(option)).map(option => row(`\`${option.name}\``, commandOf(option), option.about.replaceAll('|', '\\|'), defaultOf(option)))].join('\n')
}

/** Names that a function takes and its page has to list. */
const LISTS = {
  scale: { title: 'The scales', names: dsl.SCALE_NAMES },
  chord: { title: 'The types', names: dsl.CHORD_TYPES },
}
const listed = ({ title, names }) => `${title}: ${names.map(name => `\`${name}\``).join(', ')}.`

const typeOf = ({ name }) => dsl[name]('a4').instrumentType

/** What a live song calls an instrument. `Synth` has a name for each of its waves. */
export const liveNames = item => Object.entries(dsl.LIVE_INSTRUMENTS).filter(([, { make }]) => make('a4').instrumentType === typeOf(item)).map(([name]) => name)

const inFours = pattern => Array.from({ length: pattern.length / 4 }, (_, i) => pattern.slice(4 * i, 4 * i + 4).map(hit => hit ? 'x' : '-').join('')).join(' ')

const playsUsually = item => {
  const { kind, pattern, gain } = findInstrument(typeOf(item))
  const names = liveNames(item).map(name => `\`${name}\``)
  return [
    `In a live song it is ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}, one for each wave`}${item.params.some(({ about }) => about.includes('one pitch to play on every 16th')) ? ', and one pitch there is one long note' : ''}.`,
    ...(kind === 'drone' ? [] : [`Its usual pattern is \`'${inFours(pattern)}'\`.`]),
    `Its usual volume is ${gain}.`,
  ].join(' ')
}

const entry = (item, { before = '', silent, isForAll = false }) => [
  `### \`${before}${item.isFunction ? call(item) : item.name}\``,
  ...(silent ? ['*Does nothing yet.*'] : []),
  item.summary,
  ...(isForAll ? worksOn(item.name) : []),
  ...(isInstrument(item) ? [playsUsually(item)] : []),
  ...(item.params.length === 0 ? [] : [item.params.map(({ name, about }) => `- \`${name}\`: ${about}`).join('\n')]),
  ...(isInstrument(item) && item.options.length > 0 ? ['Its options. Write them after the notes, or use the command.'] : []),
  ...(item.options.length === 0 ? [] : [optionTable(item.options, isInstrument(item))]),
  ...(LISTS[item.name] === undefined ? [] : [listed(LISTS[item.name])]),
  ...(item.returns === undefined || isInstrument(item) ? [] : [`Returns: ${item.returns}`]),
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

/** The function behind each instrument of a live song, by the type of part it makes. */
const longNames = functions => new Map(functions.filter(item => isInstrument(item) || item.name === 'Bus').map(item => [typeOf(item), item]))

const instrumentTable = functions => {
  const long = longNames(functions)
  const linkTo = item => `[\`${item.name}\`](#${anchor(call(item))})`
  return ['| Name | What it is | With imports |', '|---|---|---|', ...Object.entries(dsl.LIVE_INSTRUMENTS)
    .map(([name, { about, make }]) => `| \`${name}\` | ${about}${isPlanned(name) ? '. *Makes no sound yet*' : ''} | ${linkTo(long.get(make('a4').instrumentType))} |`)].join('\n')
}

export const NOTATION = [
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

const WRITING = functions => `A song is a list of tracks, one on each line:

\`\`\`js
${LIVE_SONG}
\`\`\`

Put \`//\` in front of a line and it stops. The quotes hold what the track plays, and each command after it changes one thing. Commands can come in any order, except that effects work in the order they are written.

### Instruments

${instrumentTable(functions)}

### What goes between the quotes

Text fills one bar, however many steps it has.

${notationTable()}

\`key('a minor')\` sets the key for notes written as numbers. [Any scale](functions.md#scalename-root-opts) works, such as \`key('f# dorian')\`, and without one it is C major. \`.scale('minor', 'e')\` gives one track another.

For drums a number also works: \`kick(4)\` spreads four hits over the bar.

### Options

Every instrument has settings of its own, which are in a table with [the instrument](#melodic-instruments). Write them after the notes, or use the command:

\`\`\`js
bass('a2*8', { wave: 'square', envDepth: 5000 })
fm('a3*4').modIndex(6).modDecay(.1)
\`\`\`

Text between \`<\` and \`>\` gives a setting another value in each bar. It works for all options that shape the sound, and for \`attack\`, \`decay\`, \`sustain\`, \`release\`, \`res\`, \`tone\`, \`dur\` and \`glide\`:

\`\`\`js
bass('a2*8').envDepth('<1000 5000>').wave('<saw@3 square>')
\`\`\`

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

\`bass('a2*8').wobble(1)\` sweeps the filter once a bar. The [commands that move a setting](#movement) cover most of it, and \`.modulate()\` takes any of these. So do \`.vol()\`, \`.cut()\`, \`.pan()\`, \`.pitch()\`, \`.res()\`, \`.modIndex()\`, \`.detune()\` and \`.drive()\`:

| [Source](functions.md#movement) | What it does |
|---|---|
| \`lfo(2, .5)\` | a wave, twice a second, half as deep. A third value is its shape: \`'triangle'\`, \`'square'\` or \`'sawtooth'\` |
| \`ramp(8)\` | rises over 8 bars to where the setting is, then stays |
| \`lorenz()\` | chaos that never repeats |
| \`ou()\` | wanders at random around the middle |
| \`logistic()\` | a chaotic new value on every 16th |

\`\`\`js
bass('a2*8').modulate('cut', ramp(16))
hat('x*16').modulate('pan', ou())
fm('a2*4').modIndex(8).modIndex(lfo(.5))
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

A file with \`import\` or \`export\` in it is an ordinary module, which can use [every function](functions.md) and other files. The instruments have the longer names of the table above, the tempo, key and seed go into \`Song()\`, and the file ends with the song. One pitch alone, as in \`Bass303('a2')\`, plays on every 16th there. In a live song \`bass('a2')\` is one long note. Options go in the place of the notes, as in \`Kick({ pattern: [1, 0, 0, 0], decay: 0.3 })\`, or after them with \`.set()\`. Only \`.set()\` and the commands take a value for each bar and check what you write.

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
      ...items.map(item => entry(item, { before: item.isLive ? '' : '.', isForAll: item.isLive !== true && instrument === undefined, silent: silent.has(keyOf(item, `${instrument ?? ''}.`)) })),
    ],
  }))
  return {
    'docs/commands.md': page('Commands', [WRITING(functions), 'The functions for patterns, scales, effects and math are on [their own page](functions.md).'],
      [...methods.slice(0, 1), ...sectionsOf(COMMANDS, functions, silent), ...methods.slice(1)]),
    'docs/functions.md': page('Functions', ['Helpers for building patterns, notes and effects. The commands of instruments are on [their own page](commands.md).'],
      sectionsOf(FUNCTIONS, functions, silent)),
    'fixtures/commands.json': plansText(examplePlans(comments)),
    'fixtures/options.json': plansText(optionTrials(comments)),
    'fixtures/instruments.json': plansText(instrumentTrials()),
  }
}

/** Functions that no page shows. */
export const missingFromPages = ({ functions }) =>
  functions.filter(({ pack, file }) => ![...COMMANDS, ...FUNCTIONS].some(([, from, files]) => from === pack && files.includes(file))).map(({ name }) => name)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  Object.entries(generateDocs()).forEach(([path, text]) => { writeFileSync(inRepo(path), text) })
}
