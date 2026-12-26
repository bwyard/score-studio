// Entries of everything that is no command: instruments, lines, functions and text.
import * as dsl from '@score/dsl'
import { findInstrument } from '@score/instruments'
import { COMMANDS, drums, FUNCTIONS, isInstrument, keyOf, liveNames, NOTATION } from '../generate-docs.mjs'
import { playing } from './commands.mjs'
import { optionsFor, settingOf } from './settings.mjs'
import { asSentence, compact, inSentences } from './text.mjs'

const LIVE = Object.keys(dsl.LIVE_INSTRUMENTS)

/** Explanations in the table of instruments that lean on the row above them. */
const ON_ITS_OWN = {
  hardcore: 'a harder and shorter kick than `hardstyle`',
  square: 'a plain synth with a square wave: hollow',
  tri: 'a plain synth with a triangle wave: soft',
  sine: 'a plain synth with a sine wave: pure',
  wurli: 'an electric piano with more bite than `keys`, like a Wurlitzer',
}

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
    arp: [{ ...first, about: 'The notes as text, or a list of them. A rest takes a hit too.', takes: ['text', 'list'] }, { ...plays, about: 'Its rhythm as text. Its usual pattern without it.' }],
  }[name] ?? [plays]
  const options = name === 'bus' ? [] : [{ name: 'options', about: 'Its options, after what it plays.', isOptional: true, takes: ['options'] }]
  return [...given.map((setting, place) => compact({ ...setting, seen: seen(name, place) })), ...options]
}

const playsOf = (name, instrumentType) => {
  if (name === 'bus') return undefined
  return name === 'sample' || findInstrument(instrumentType).kind === 'drum' ? 'hits' : 'notes'
}

const groupOfPlaying = { hits: 'Drums and samples', notes: 'Melodic instruments' }

export const liveEntries = ({ instruments, commands, seen, uses }) => Object.entries(dsl.LIVE_INSTRUMENTS).map(([name, { about, make }]) => {
  const long = instruments.get(name)
  const plays = playsOf(name, make('a4').instrumentType)
  const shown = commands.flatMap(({ examples }) => examples).filter(example => example.startsWith(`${name}(`) && !example.includes('=>')).slice(0, 2)
  return compact({
    id: name, name, kind: 'instrument', group: groupOfPlaying[plays] ?? 'Buses', others: [long.name], ...inSentences(asSentence(ON_ITS_OWN[name] ?? about)),
    places: ['line'], songs: ['live'], takes: givenTo(name, long, seen), options: long.options,
    examples: name === 'bus' ? ["kick('x*4')\nhat('x*8')\ndrums = bus('kick hat').punch()"] : [playing(name), ...shown], plays, live: name, uses: uses(name),
  })
})

export const wordEntry = ({ seen, uses }) => item => compact({
  id: item.name, name: item.name, kind: 'line', group: 'Lines for the whole song', ...inSentences(item.summary),
  places: ['line'], songs: ['live'], takes: item.parameters.map(settingOf(item.name, item.params, seen)), examples: item.examples, uses: uses(item.name),
})

/** Functions that a live song has as well. A name that is also a command is that there. */
const inLiveSongs = ({ name }) => Object.hasOwn(STAGE, name) && !Object.hasOwn(dsl.Kick(), name) && !OF_OPTIONS.has(name) && !LIVE.includes(name)
const OF_OPTIONS = new Set(Object.values(dsl.OPTIONS).flatMap(options => Object.keys(options).map(dsl.commandFor)))
const STAGE = dsl.createStage().scope

export const titleOf = ({ pack, file }) => [...COMMANDS, ...FUNCTIONS].find(([, from, files]) => from === pack && files.includes(file))?.[0]
const KIND_OF_FILE = { percussion: 'instrument', melodic: 'instrument', bus: 'instrument', modulation: 'movement', descriptors: 'effect' }

export const functionEntry = ({ silent, seen, uses }) => item => {
  const kind = KIND_OF_FILE[item.file] ?? 'function'
  const live = kind === 'instrument' ? liveNames(item) : []
  return compact({
    id: LIVE.includes(item.name) ? `${item.pack}.${item.name}` : item.name, name: item.name, kind, group: titleOf(item), others: live, ...inSentences(item.summary),
    places: kind === 'movement' ? ['movement', 'value'] : ['value'], songs: inLiveSongs(item) ? ['live', 'imports'] : ['imports'], from: `@score/${item.pack}`,
    takes: item.isFunction ? item.parameters.map(settingOf(item.name, item.params, seen)) : [], options: optionsFor(item.options, isInstrument(item)),
    examples: item.examples, isSilent: silent.has(keyOf(item, '')), isConstant: !item.isFunction, isSection: item.file === 'sections', live: live[0],
    plays: isInstrument(item) ? playsOf(live[0], dsl[item.name]('a4').instrumentType) : undefined, uses: uses(item.name),
  })
}

export const textEntries = () => NOTATION.map(([text, about]) => ({
  id: `text ${text}`, name: text, kind: 'text', group: 'Between the quotes', ...compact(inSentences(asSentence(about))),
  places: ['text'], songs: ['live', 'imports'], takes: [], examples: [`${/x/.test(text) ? 'hat' : 'bass'}('${text}')`], uses: 0,
}))
