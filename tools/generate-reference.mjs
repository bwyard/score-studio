// Writes packages/reference/src/generated.ts: the same facts as docs/commands.md and docs/functions.md, as data for tools
// that help while someone types. Run it after generate-docs.mjs, because it counts what the examples on the pages use.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as dsl from '@score/dsl'
import { findInstrument } from '@score/instruments'
import { readLiveSong } from '@score/play'
import { resolveBar } from '@score/resolver'
import ts from 'typescript'
import {
  aboutOneValue, COMMANDS, commandOf, drums, FUNCTIONS, inRepo, isAgain, isInstrument, isWholeIn, keyOf, liveNames, NOTATION, partsIn, placeOf, played, rangeIn, readComments, SAME_AS, silentKeys, UNTIL, usualIn,
} from './generate-docs.mjs'

export const outputPath = inRepo('packages/reference/src/generated.ts')

const LIVE = Object.keys(dsl.LIVE_INSTRUMENTS)
const unmoved = JSON.parse(readFileSync(inRepo('fixtures/unmoved.json'), 'utf8'))

/** Lists that are always there, also when they are empty. */
const ALWAYS = ['takes', 'examples']

/** An object without the fields that say nothing. */
const compact = fields => Object.fromEntries(Object.entries(fields).filter(([name, value]) =>
  ALWAYS.includes(name) || (value !== undefined && value !== false && !(Array.isArray(value) && value.length === 0))))

// ── Text ─────────────────────────────────────────────────────────────────────

/** Comments escape `>`, which data does not need. */
const tidy = text => text.replaceAll('\\>', '>').replace(/\s*\n\s*/g, ' ').trim()

const SENTENCE = /^[\s\S]*?[.!?](?=\s+[A-Z`]|\s*$)/

const inSentences = text => {
  const first = SENTENCE.exec(text)?.[0] ?? text
  return { what: tidy(first), more: text.slice(first.length).replaceAll('\\>', '>').trim() || undefined }
}

const asSentence = text => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`

/** Explanations in the table of instruments that lean on the row above them. */
const ON_ITS_OWN = {
  hardcore: 'a harder and shorter kick than `hardstyle`',
  square: 'a plain synth with a square wave: hollow',
  tri: 'a plain synth with a triangle wave: soft',
  sine: 'a plain synth with a sine wave: pure',
  wurli: 'an electric piano with more bite than `keys`, like a Wurlitzer',
}

// ── Settings ─────────────────────────────────────────────────────────────────

/** What text means, by the name of the parameter. A command or function in front of it goes first. */
const MEANS = {
  what: 'notation', '.play.what': 'notation', '.pattern.pattern': 'notation', hits: 'notation', pattern: 'notation', waveOrNotes: 'notation', notes: 'notation', notation: 'notation', pitch: 'notation',
  '.note.pitch': 'note', '.notes.notes': 'note', center: 'note', val: 'note', 'noteHz.name': 'note', 'chord.root': 'note', 'scale.root': 'note', 'Scale.root': 'note',
  source: 'track', bus: 'bus', tracks: 'tracks', time: 'length', root: 'root', type: 'chord', chords: 'degree',
  key: 'root', 'key.key': 'key', 'readKey.text': 'key', 'chordNotes.chord': 'root',
  '.scale.name': 'scale', 'scale.name': 'scale', 'Scale.name': 'scale', 'pitchClasses.name': 'scale',
  'readPhrase.text': 'notation', 'readValues.text': 'values',
  axiom: 'free', alphabet: 'free', name: 'free', label: 'free', text: 'free', variant: 'free', hex: 'free', kind: 'free', path: 'free', ext: 'free', instrumentType: 'free', _typeName: 'free',
}
/** What a type does not say about a parameter. */
const TAKES = { '.use.change': ['change', 'function'], '.layer.layers': ['track', 'change', 'function'] }
const CHOICES = { '.model.variant': ['808', '909'] }
/** What `{ of }` is for is written with the steps. */
const FIXED = { '.hits.steps': { usual: undefined, inside: [{ name: 'of', about: 'How many steps the pattern has.', isOptional: true, takes: ['number'], usual: 16, isWhole: true }] } }
/** Functions that take a list of text. */
const LISTS_OF_TEXT = new Set(['.notes.notes', 'progression.chords', 'Progression.chords'])

const UNITS = [
  [/millisecond/i, 'ms'], [/hundredths of a semitone/i, 'cents'], [/semitone/i, 'semitones'], [/\bdB\b|decibel/, 'dB'],
  [/\bin Hz|times a second|sweeps a second/i, 'Hz'], [/\bseconds\b/i, 's'], [/in one bar/i, 'per bar'], [/beats (?:a|per) minute/i, 'BPM'],
  [/16ths/, '16ths'], [/\bbars\b/i, 'bars'], [/octaves/i, 'octaves'],
]
const UNIT_OF = { bars: 'bars', seconds: 's', semitones: 'semitones', octaves: 'octaves', cents: 'cents', ms: 'ms', hz: 'Hz', perBar: 'per bar' }

const unitOf = (name, about) => about.includes('for everything else') ? undefined : UNIT_OF[name] ?? UNITS.find(([words]) => words.test(aboutOneValue(about)))?.[1]

/** Several values in one object are written as `name`: what it is. */
const partsOf = about => partsIn(about).map(({ name, about: inside }) => ({ name, about: asSentence(inside.replace(/,(?: and)?$/, '').replace(/\. [^.]* are$/, '.')) }))

const takenBy = ({ choices = [], isNumber }) => {
  if (choices.length === 0) return isNumber ? ['number'] : undefined
  if (choices.every(choice => typeof choice === 'boolean')) return ['switch']
  return [typeof choices[0] === 'number' ? 'number' : 'text']
}

const optionSetting = (option, extra = {}) => {
  const { name, about, optional, usual, range, isNumber = false, choices = [] } = option
  return compact({
    name, about: tidy(about), isOptional: optional, takes: takenBy(option) ?? [], choices: choices.filter(choice => typeof choice !== 'boolean'), usual,
    range: range ?? (isNumber ? rangeIn(about) : undefined), checked: option.checked, isWhole: isNumber && isWholeIn(about), unit: isNumber ? unitOf(name, about) : undefined, ...extra,
  })
}

/** Options that hold text or a list. */
const HOLDS = {
  pattern: { takes: ['list', 'text'], text: 'notation' }, notes: { takes: ['list', 'text'], text: 'notation' }, sequence: { takes: ['list'] }, effects: { takes: ['list'] },
  path: { takes: ['text'], text: 'free' }, note: { takes: ['text'], text: 'note' }, key: { takes: ['text'], text: 'key' }, tracks: { takes: ['list'] }, arrangement: { takes: ['list'] },
  color: { takes: ['text'], text: 'free' }, glyph: { takes: ['text'], text: 'free' }, label: { takes: ['text'], text: 'free' },
}

const withTakes = (setting, isGroup) => setting.takes.length === 0 && isGroup ? { ...setting, takes: ['options'] } : setting

const optionsFor = (options, isForInstrument) => options.filter(option => !isAgain(option)).map(option => {
  const command = isForInstrument && option.choices !== undefined ? /\.(\w+)\(\)/.exec(commandOf(option))?.[1] : undefined
  return withTakes(optionSetting(option, { command, ...HOLDS[option.name] }), option.choices === undefined)
})

/** What an object between brackets can have, by its type or by what is written about it. */
const insideOf = (inside, written) => (inside.length > 0 ? inside : written).map(option => {
  const text = written.find(({ name }) => name === option.name)?.about ?? option.about
  // A name that is only in the explanation is a number, unless it says its choices.
  const isNumber = inside.length > 0 ? option.isNumber === true : true
  return withTakes(optionSetting({ optional: true, usual: usualIn(text)?.value, ...option, isNumber, about: text }, HOLDS[option.name]))
})

/** One place between brackets. `key` is the id of what the brackets belong to. */
const settingOf = (key, params, seen) => ({ name, optional, rest, kinds, isSetting, choices, inside }, place) => {
  const about = tidy(params.find(param => param.name === name)?.about ?? '')
  const path = `${key}.${name}`
  const takes = TAKES[path] ?? kinds
  const words = CHOICES[path] ?? choices.filter(choice => typeof choice !== 'boolean')
  const isText = takes.includes('text') || LISTS_OF_TEXT.has(path)
  const isValues = isSetting || takes.includes('switch')
  return compact({
    name, about, isOptional: optional, isRest: rest, takes,
    text: isText ? MEANS[path] ?? (isValues ? 'values' : words.length > 0 ? 'free' : MEANS[name]) : undefined,
    choices: words, usual: takes.includes('options') && partsOf(about).length > 0 ? undefined : usualIn(about)?.value,
    ...(takes.includes('number') && MEANS[path] !== 'notation' ? { range: rangeIn(about), unit: unitOf(name, about) } : {}),
    isWhole: takes.includes('number') && isWholeIn(about),
    seen: seen(key, place), inside: takes.includes('options') ? insideOf(inside, partsOf(about)) : [], ...FIXED[path],
  })
}

// ── What the examples use ────────────────────────────────────────────────────

const codeIn = page => [...readFileSync(inRepo(page), 'utf8').matchAll(/```js\n([\s\S]*?)```/g)].map(([, code]) => code)

const literalIn = node => {
  if (ts.isStringLiteral(node) && node.text.length <= 32) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  return ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand) ? -Number(node.operand.text) : undefined
}

const nodesIn = node => [node, ...node.getChildren().flatMap(nodesIn)]

const countOf = all => all.reduce((counts, one) => counts.set(one, (counts.get(one) ?? 0) + 1), new Map())
const MOST_SEEN = 6

/** How often the examples have every name, with a dot for commands, and which plain values stand between brackets. */
const readUses = () => {
  const songs = readdirSync(inRepo('examples')).map(file => readFileSync(inRepo(`examples/${file}`), 'utf8'))
  const nodes = [...codeIn('docs/commands.md'), ...codeIn('docs/functions.md'), ...songs]
    .flatMap(code => nodesIn(ts.createSourceFile('example.js', code, ts.ScriptTarget.ESNext, true)))
  const uses = countOf(nodes.filter(ts.isIdentifier).map(node => ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? `.${node.text}` : node.text))
  const values = nodes.filter(ts.isCallExpression).flatMap(({ expression, arguments: given }) => {
    const name = ts.isPropertyAccessExpression(expression) ? `.${expression.name.text}` : expression.getText()
    return given.map((node, place) => ({ key: `${name} ${place}`, value: literalIn(node) })).filter(({ value }) => value !== undefined)
  })
  const byKey = Map.groupBy(values, ({ key }) => key)
  const seen = (id, place) => [...countOf((byKey.get(`${id.replace(/^\w+\./, '.')} ${place}`) ?? []).map(({ value }) => value))]
    .sort(([, a], [, b]) => b - a).slice(0, MOST_SEEN).map(([value]) => value)
  return { uses: name => uses.get(name) ?? 0, seen }
}

// ── Commands ─────────────────────────────────────────────────────────────────

/** Names that do the same as another, which their comments do not say. A test compares what they do. */
const SAME = [['vol', 'volume'], ['oct', 'octave'], ['crunch', 'distortion'], ['crush', 'bit'], ['wide', 'widen'], ['duck', 'duckWith'], ['echo', 'delay']]

const othersOf = ({ name, summary }) => [
  ...[...summary.matchAll(/^Another name for `\.(\w+)\(\)`/g)].map(([, other]) => other),
  ...SAME.filter(names => names.includes(name)).map(names => names.find(other => other !== name)),
]

/** A bus plays nothing by itself, so its notes, its instrument and its pitch are not heard. The rest of its plan is. */
const heardOnBus = commands => {
  const song = readLiveSong(`seed(1)\nkick('x*4')\nsnare('x*4')\nhat('x*8')\ntested = bus('hat')${commands}\ndrums = bus()`)
  return JSON.stringify([0, 6, 11].map(bar => {
    const { movement = [], params: _params, notes: _notes, chokeGroup: _group, ...track } = resolveBar(song, bar).tracks.find(({ id }) => id.startsWith('tested'))
    return { ...track, movement: movement.filter(({ setting }) => setting !== 'pitch') }
  }))
}

const worksOnBus = item => {
  const values = placeOf(item).call.arguments.map(node => node.getText()).join(', ')
  // `.fadeOut()` needs an end.
  const before = item.name === 'fadeOut' ? '.untilBar(12)' : ''
  try { return heardOnBus(before) !== heardOnBus(`${before}.${item.name}(${values})`) } catch { return false }
}

const quietOn = item => [
  ...played.filter(name => (unmoved[SAME_AS[item.name] ?? item.name] ?? []).includes(name)),
  // These are for other tracks and commands.
  ...(['name', 'solo', 'use'].includes(item.name) || worksOnBus(item) ? [] : ['bus']),
]

const commandEntry = ({ silent, seen, uses }) => ({ title, instrument }) => item => {
  const isShared = instrument === undefined
  const live = isShared ? undefined : liveNames({ name: instrument })
  const id = isShared ? `.${item.name}` : `${live[0]}.${item.name}`
  const isSilent = silent.has(keyOf(item, `${instrument ?? ''}.`)) || item.summary.includes('Does nothing yet.')
  const { what, more } = inSentences(item.summary)
  return compact({
    id, name: item.name, kind: 'command', group: title.replace(/ \(\w+\)$/, ''), others: isShared ? othersOf(item) : [],
    what, more: [more, isShared ? UNTIL[item.name]?.trim() : undefined].filter(Boolean).join('\n\n') || undefined,
    // In a live song `seed` is a line of its own.
    places: item.name === 'seed' ? ['instrument'] : ['instrument', 'change'], songs: ['live', 'imports'],
    takes: item.parameters.map(settingOf(id, item.params, seen)),
    examples: item.examples, on: live, nothingOn: isShared && !isSilent ? quietOn(item) : [], isSilent,
    uses: uses(`.${item.name}`) + (isShared ? uses(item.name) : 0),
  })
}

/** Values to show in an example, where twice the usual one says little. */
const SHOWN = {
  'arp.rate': 2,  pitchFrom: 12, pitchFall: 0.2, bell: 0.8, fit: 2, rate: 0.5, frequency: 220, op1Fixed: 440, op1Detune: 7, detune: 20, sync: 3, modIndex: 6, sub: 0.8, drive: 10, filterEnvDepth: 4000, envDepth: 5000,
}

const shownFor = (live, { command, choices = [], takes, usual, range = [0, 1] }) => {
  const shown = SHOWN[`${live}.${command}`] ?? SHOWN[command]
  if (shown !== undefined) return shown
  if (takes[0] === 'switch') return true
  if (choices.length > 0) return choices.find(choice => choice !== usual)
  const doubled = 2 * (usual || range[1] / 4)
  return Number([doubled, usual / 2, range[1]].find(value => value >= range[0] && value <= range[1]).toPrecision(3))
}

const PLAYING = { sample: "'loop.wav', 'x x'", arp: "'c4 e4 g4', 'x*8'" }
const playing = name => `${name}(${PLAYING[name] ?? (drums.includes(name) ? "'x*4'" : "'a2 ~ c3 [a2 e3]'")})`

const inCode = value => typeof value === 'string' ? `'${value}'` : String(value)

/** What an option is about, when its explanation leans on the group it is in or on the option before it. */
const WHERE = [[/^op1/, 'For one of the six waves'], [/^filter(?!Type)/, 'For the filter'], [/^mod(?:Attack|Decay|Sustain|Release)/, 'For the brightness'], [/^sync[A-Z]/, 'For the sweep'], [/^vibratoDepth/, 'For the vibrato'], [/^vibratoRate/, 'For the vibrato']]

const inPlace = (name, text) => {
  const where = WHERE.find(([names]) => names.test(name))?.[1]
  return where === undefined ? text : `${where}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

/** Commands named after options, which no comment explains by themselves. */
const optionEntries = ({ instruments, commands, uses }) => {
  // A command is checked in a song with imports too.
  const asCommand = ({ checked, ...option }) => compact({ ...option, range: checked ?? option.range })
  const has = (live, name) => commands.some(entry => entry.name === name && (entry.on === undefined || entry.on.includes(live)))
  const all = LIVE.flatMap(live => (instruments.get(live)?.options ?? [])
    .filter(({ command }) => command !== undefined && !has(live, command)).map(option => ({ live, option: asCommand(option) })))
  // The same command can go further on one instrument than on another.
  const sameOf = ({ command, choices, range }) => JSON.stringify([command, choices, range])
  const groups = [...Map.groupBy(all, ({ option }) => sameOf(option)).values()]
  return groups.map((group, place) => {
    const [{ live, option }] = group
    const name = option.command
    const isFirst = groups.findIndex(([other]) => other.option.command === name) === place
    const { name: path, about, isOptional: _isOptional, command: _command, takes, ...setting } = option
    const isOperator = name.startsWith('op1')
    const { what, more } = inSentences(about)
    return compact({
      id: isFirst ? `.${name}` : `${live}.${name}`, name, kind: 'command', group: 'Settings of an instrument', others: isOperator ? [2, 3, 4, 5, 6].map(number => name.replace('1', number)) : [],
      what: inPlace(name, what), more,
      places: ['instrument', 'change'], songs: ['live', 'imports'],
      takes: [{ name: path.split('.').at(-1), about, ...setting, takes: [...new Set([...takes, 'text'])], text: 'values' }],
      examples: [`${playing(live)}.${name}(${inCode(shownFor(live, option))})`], on: group.map(one => one.live), uses: uses(`.${name}`),
    })
  })
}

// ── Instruments and functions ────────────────────────────────────────────────

/** What a live song puts between the brackets of an instrument. */
const givenTo = (name, long, seen) => {
  const isDrum = drums.includes(name)
  const plays = {
    name: 'what', about: isDrum ? 'Its hits as text, or how many to spread over the bar. Its usual pattern without it.' : 'Its notes as text. Its usual pattern without it.', isOptional: true,
    takes: isDrum ? ['text', 'number', 'list', 'function'] : ['text', 'list', 'function'], text: 'notation', isWhole: isDrum,
  }
  const [first] = long.takes
  const given = {
    bus: [{ ...first, takes: ['text', 'track'] }],
    sample: [{ ...first, about: 'The file, from the folder the song is in. WAV, AIFF, FLAC, MP3 and Ogg Vorbis work.', takes: ['text'] }, { ...plays, about: 'Its hits as text. Once a bar without it.' }],
    arp: [{ ...first, about: 'The notes as text, or a list of them.', takes: ['text', 'list'] }, { ...plays, about: 'Its rhythm as text. Its usual pattern without it.' }],
  }[name] ?? [plays]
  const options = name === 'bus' ? [] : [{ name: 'options', about: 'Its options, after what it plays.', isOptional: true, takes: ['options'] }]
  return [...given.map((setting, place) => compact({ ...setting, seen: seen(name, place) })), ...options]
}

const playsOf = (name, instrumentType) => {
  if (name === 'bus') return undefined
  return name === 'sample' || findInstrument(instrumentType).kind === 'drum' ? 'hits' : 'notes'
}

const groupOfPlaying = { hits: 'Drums and samples', notes: 'Melodic instruments' }

const liveEntries = ({ instruments, commands, seen, uses }) => Object.entries(dsl.LIVE_INSTRUMENTS).map(([name, { about, make }]) => {
  const long = instruments.get(name)
  const plays = playsOf(name, make('a4').instrumentType)
  const shown = commands.flatMap(({ examples }) => examples).filter(example => example.startsWith(`${name}(`) && !example.includes('=>')).slice(0, 2)
  return compact({
    id: name, name, kind: 'instrument', group: groupOfPlaying[plays] ?? 'Buses', others: [long.name], ...inSentences(asSentence(ON_ITS_OWN[name] ?? about)),
    places: ['line'], songs: ['live'], takes: givenTo(name, long, seen), options: long.options,
    examples: name === 'bus' ? ["kick('x*4')\nhat('x*8')\ndrums = bus('kick hat').punch()"] : [playing(name), ...shown], plays, live: name, uses: uses(name),
  })
})

const wordEntry = ({ seen, uses }) => item => compact({
  id: item.name, name: item.name, kind: 'line', group: 'Lines for the whole song', ...inSentences(item.summary),
  places: ['line'], songs: ['live'], takes: item.parameters.map(settingOf(item.name, item.params, seen)), examples: item.examples, uses: uses(item.name),
})

/** Functions that a live song has as well. */
const IN_LIVE_SONGS = ['lfo', 'ramp', 'lorenz', 'ou', 'logistic', 'chord']

const titleOf = ({ pack, file }) => [...COMMANDS, ...FUNCTIONS].find(([, from, files]) => from === pack && files.includes(file))?.[0]
const KIND_OF_FILE = { percussion: 'instrument', melodic: 'instrument', bus: 'instrument', modulation: 'movement', descriptors: 'effect' }

const functionEntry = ({ silent, seen, uses }) => item => {
  const kind = KIND_OF_FILE[item.file] ?? 'function'
  const live = kind === 'instrument' ? liveNames(item) : []
  return compact({
    id: LIVE.includes(item.name) ? `${item.pack}.${item.name}` : item.name, name: item.name, kind, group: titleOf(item), others: live, ...inSentences(item.summary),
    places: kind === 'movement' ? ['movement', 'value'] : ['value'], songs: IN_LIVE_SONGS.includes(item.name) ? ['live', 'imports'] : ['imports'], from: `@score/${item.pack}`,
    takes: item.isFunction ? item.parameters.map(settingOf(item.name, item.params, seen)) : [], options: optionsFor(item.options, isInstrument(item)),
    examples: item.examples, isSilent: silent.has(keyOf(item, '')), isConstant: !item.isFunction, live: live[0],
    plays: isInstrument(item) ? playsOf(live[0], dsl[item.name]('a4').instrumentType) : undefined, uses: uses(item.name),
  })
}

const textEntries = () => NOTATION.map(([text, about]) => ({
  id: `text ${text}`, name: text, kind: 'text', group: 'Between the quotes', ...compact(inSentences(asSentence(about))),
  places: ['text'], songs: ['live', 'imports'], takes: [], examples: [`${/x/.test(text) ? 'hat' : 'bass'}('${text}')`], uses: 0,
}))

// ── Links between entries ────────────────────────────────────────────────────

const MOST_RELATED = 8

const withRelated = entries => {
  const ids = new Set(entries.map(({ id }) => id))
  const idFor = (entry, name) => entry.on?.length === 1 && ids.has(`${entry.on[0]}.${name}`) ? `${entry.on[0]}.${name}` : `.${name}`
  const mentionedIn = entry => [...[entry.what, entry.more ?? '', ...entry.takes.map(({ about }) => about)].join(' ').matchAll(/`(\.?)(\w+)(\()?[^`]*`/g)].flatMap(([, dot, name, bracket]) => {
    if (dot === '.') return [idFor(entry, name)]
    return bracket === '(' || LIVE.includes(name) ? [name] : []
  })
  const named = entry => {
    if (entry.kind === 'instrument') return [...(entry.others ?? []), ...entries.filter(({ on }) => on?.length <= 2 && on.includes(entry.live)).map(({ id }) => id)]
    return [...(entry.kind === 'command' ? (entry.others ?? []).map(name => `.${name}`) : []), ...(entry.on ?? []).slice(0, 3)]
  }
  const direct = new Map(entries.map(entry => [entry.id, new Set([...named(entry), ...mentionedIn(entry)].filter(id => ids.has(id) && id !== entry.id))]))
  const back = id => entries.filter(entry => entry.kind !== 'text' && direct.get(entry.id).has(id)).map(entry => entry.id)
  const near = ({ id, group }) => entries.filter(other => other.group === group && other.id !== id).slice(0, 3).map(other => other.id)
  return entries.map(entry => {
    const links = [...new Set([...direct.get(entry.id), ...back(entry.id)])]
    return { ...entry, related: (links.length > 0 ? links : near(entry)).slice(0, MOST_RELATED) }
  })
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** How a chord ends after its root, as `readChord` explains it. */
const endingsIn = functions => {
  const { about } = functions.find(({ name }) => name === 'readChord').params[0]
  return ['', 'm', ...[...about.split('Also')[1].matchAll(/`([a-z]\w*)`/g)].map(([, ending]) => ending)]
}

/** A command that an instrument also has as an option has the choices and the range of that option. */
const withOption = instruments => entry => {
  const option = entry.on === undefined ? undefined : instruments.get(entry.on[0])?.options.find(({ command }) => command === entry.name)
  const [first, ...others] = entry.takes
  if (option === undefined || first === undefined) return entry
  const known = Object.fromEntries(['choices', 'usual', 'range', 'isWhole', 'unit'].map(field => [field, first[field] ?? option[field]]))
  const { range: _range, ...withoutRange } = first
  return { ...entry, takes: [{ ...withoutRange, ...compact({ ...known, range: option.choices === undefined ? known.range : undefined }), ...(first.text === undefined ? {} : { text: 'values' }) }, ...others] }
}

/** `.set()` also takes the names of some commands, which its explanation lists. */
const withNames = commands => commands.map(entry => {
  if (entry.id !== '.set') return entry
  const [setting] = entry.takes
  const names = [...aboutOneValue(setting.about).matchAll(/`(\w+)`/g)].map(([, name]) => name)
  const inside = names.map(name => ({ ...commands.find(({ id }) => id === `.${name}`).takes[0], name, isOptional: true, command: name }))
  return { ...entry, takes: [{ ...setting, inside }] }
})

const withRanges = entries => {
  // A live song checks its options. One with imports gives them to the engine as they are.
  const ranged = live => ({ checked, ...option }) => {
    const range = live === undefined ? option.range : checked ?? option.range
    return range === undefined ? option : { ...option, range }
  }
  // Instruments with the same options share one list, which is written once.
  const lists = new Map()
  const listFor = (options, live) => {
    const list = options.map(ranged(live))
    const text = JSON.stringify(list)
    if (!lists.has(text)) lists.set(text, list)
    return lists.get(text)
  }
  return entries.map(entry => ({ ...entry, ...(entry.options === undefined ? {} : { options: listFor(entry.options, entry.id === entry.live ? entry.live : undefined) }) }))
}

export const readReference = () => {
  const comments = readComments()
  const functions = comments.functions.filter(item => titleOf(item) !== undefined)
  const shared = { ...readUses(), silent: silentKeys(comments) }
  const longs = functions.map(functionEntry(shared))
  const instruments = new Map(longs.filter(({ kind }) => kind === 'instrument').flatMap(entry => entry.others.map(live => [live, entry])))
  const [words, ...groups] = comments.groups
  const commands = withNames(groups.flatMap(group => group.methods.map(commandEntry(shared)(group))).map(withOption(instruments)))
  return {
    entries: withRelated(withRanges([
      ...liveEntries({ ...shared, instruments, commands }), ...words.methods.map(wordEntry(shared)),
      ...commands, ...optionEntries({ ...shared, instruments, commands }), ...longs, ...textEntries(),
    ])),
    scales: dsl.SCALE_NAMES, chordTypes: dsl.CHORD_TYPES, chordEndings: endingsIn(functions),
  }
}

/** Make the file. The options of an instrument are written once, and used by each of its names. */
export const generateReference = () => {
  const { entries, scales, chordTypes, chordEndings } = readReference()
  const lists = [...new Set(entries.flatMap(({ options }) => options === undefined ? [] : [options]))]
  const texts = lists.flat().map(option => JSON.stringify(option))
  const shared = [...countOf(texts)].filter(([, times]) => times > 1).map(([text]) => text)
  const settingText = text => shared.includes(text) ? `setting${shared.indexOf(text) + 1}` : text
  const nameOf = options => `options${lists.indexOf(options) + 1}`
  const line = ({ options, ...entry }) => `  ${JSON.stringify(entry).slice(0, -1)}${options === undefined ? '' : `,"options":${nameOf(options)}`}},`
  const ofText = (name, about, values) => `/** ${about} */\nexport const ${name}: ReadonlyArray<string> = ${JSON.stringify(values)}`
  return `${[
    '// Generated by `pnpm generate` from the comments in packages/*/src. Do not edit.',
    "import type { Entry, Setting } from './types.js'",
    shared.map((text, i) => `const setting${i + 1}: Setting = ${text}`).join('\n'),
    ...lists.map(options => `const ${nameOf(options)}: ReadonlyArray<Setting> = [\n${options.map(option => `  ${settingText(JSON.stringify(option))},`).join('\n')}\n]`),
    `/** Every word of the language. */\nexport const REFERENCE: ReadonlyArray<Entry> = [\n${entries.map(line).join('\n')}\n]`,
    ofText('SCALES', 'Every scale, by name.', scales),
    ofText('CHORD_TYPES', 'Every type of chord that `chord()` knows.', chordTypes),
    ofText('CHORD_ENDINGS', 'What comes after the root in the name of a chord.', chordEndings),
  ].join('\n\n')}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(outputPath, generateReference())
