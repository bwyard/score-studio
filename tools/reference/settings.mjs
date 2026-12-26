// What stands between brackets: the values of commands and functions, and the options of instruments.
import { aboutOneValue, commandOf, isAgain, isWholeIn, mostIn, partsIn, rangeIn, usualIn } from '../generate-docs.mjs'
import { asSentence, compact, inSentences, tidy } from './text.mjs'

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
    range: range ?? (isNumber ? rangeIn(about) : undefined), checked: option.checked, isWhole: isNumber && isWholeIn(about), most: isNumber ? mostIn(about) : undefined, unit: isNumber ? unitOf(name, about) : undefined, ...extra,
  })
}

/** Options that hold text or a list. */
const HOLDS = {
  pattern: { takes: ['list', 'text'], text: 'notation' }, notes: { takes: ['list', 'text'], text: 'notation' }, sequence: { takes: ['list'] }, effects: { takes: ['list'], holds: 'effects' },
  path: { takes: ['text'], text: 'free' }, note: { takes: ['text'], text: 'note' }, key: { takes: ['text'], text: 'key' }, tracks: { takes: ['list'], holds: 'parts' }, arrangement: { takes: ['list'], holds: 'sections' },
  color: { takes: ['text'], text: 'free' }, glyph: { takes: ['text'], text: 'free' }, label: { takes: ['text'], text: 'free' },
}

const withTakes = (setting, isGroup) => setting.takes.length === 0 && isGroup ? { ...setting, takes: ['options'] } : setting

export const optionsFor = (options, isForInstrument) => options.filter(option => !isAgain(option)).map(option => {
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

/** Lists whose name says that they hold parts. */
const LISTS_OF_PARTS = ['shorthandTracks', 'tracks']

/** One place between brackets. `key` is the id of what the brackets belong to. */
export const settingOf = (key, params, seen) => ({ name, optional, rest, kinds, isSetting, choices, inside }, place) => {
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
    isWhole: takes.includes('number') && isWholeIn(about), most: mostIn(about), holds: takes.includes('list') && LISTS_OF_PARTS.includes(name) ? 'parts' : undefined,
    seen: seen(key, place), inside: takes.includes('options') ? insideOf(inside, partsOf(about)) : [], ...FIXED[path],
  })
}

// ── In one line ──────────────────────────────────────────────────────────────

/** What a value is for, in one line: the first sentence, and its range or unit when that does not say it. */
const lineOf = ({ about, range, unit, isWhole }) => {
  const sentence = inSentences(about).what
  const inUnit = unit === undefined ? '' : ` ${unit}`
  if (range !== undefined && !isSame(rangeIn(sentence), range)) return `${sentence} ${isWhole ? 'Whole, from' : 'From'} ${range[0]} to ${range[1]}${inUnit}.`
  return unit === undefined || UNITS.some(([words, name]) => name === unit && words.test(sentence)) ? sentence : `${sentence} In ${unit}.`
}

const isSame = (one, other) => JSON.stringify(one) === JSON.stringify(other)

export const withLine = setting => {
  const line = lineOf(setting)
  return { ...setting, ...(line === setting.about ? {} : { line }), ...(setting.inside === undefined ? {} : { inside: setting.inside.map(withLine) }) }
}
