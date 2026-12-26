// Entries of commands, and where each of them works.
import { readFileSync } from 'node:fs'
import * as dsl from '@score/dsl'
import { readLiveSong } from '@score/play'
import { resolveBar } from '@score/resolver'
import { drums, inRepo, keyOf, liveNames, placeOf, played, SAME_AS, UNTIL } from '../generate-docs.mjs'
import { settingOf } from './settings.mjs'
import { compact, inSentences } from './text.mjs'

const LIVE = Object.keys(dsl.LIVE_INSTRUMENTS)
const unmoved = JSON.parse(readFileSync(inRepo('fixtures/unmoved.json'), 'utf8'))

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
  ...fitting(item.name, 'silent'),
  ...played.filter(name => (unmoved[SAME_AS[item.name] ?? item.name] ?? []).includes(name)),
  // These are for other tracks and commands.
  ...(['name', 'solo', 'use'].includes(item.name) || worksOnBus(item) ? [] : ['bus']),
]

export const commandEntry = ({ silent, seen, uses }) => ({ title, instrument }) => item => {
  const isShared = instrument === undefined
  const live = isShared ? undefined : liveNames({ name: instrument })
  // A bus has no model either.
  const only = fitting(item.name, 'missing').length > 0 ? fitting(item.name, 'works') : undefined
  const id = isShared ? `.${item.name}` : `${live[0]}.${item.name}`
  const isSilent = silent.has(keyOf(item, `${instrument ?? ''}.`)) || item.summary.includes('Does nothing yet.')
  const { what, more } = inSentences(item.summary)
  return compact({
    id, name: item.name, kind: 'command', group: title.replace(/ \(\w+\)$/, ''), others: isShared ? othersOf(item) : [],
    what, more: [more, isShared ? UNTIL[item.name]?.trim() : undefined].filter(Boolean).join('\n\n') || undefined,
    // In a live song `seed` is a line of its own.
    places: item.name === 'seed' ? ['instrument'] : ['instrument', 'change'], songs: ['live', 'imports'],
    takes: item.parameters.map(settingOf(id, item.params, seen)),
    examples: item.examples, on: live ?? only, nothingOn: isShared && !isSilent && only === undefined ? quietOn(item) : [], isSilent,
    uses: uses(`.${item.name}`) + (isShared ? uses(`free ${item.name}`) : 0), changes: uses(`change ${item.name}`) || undefined,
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
export const playing = name => `${name}(${PLAYING[name] ?? (drums.includes(name) ? "'x*4'" : "'a2 ~ c3 [a2 e3]'")})`

/** Commands whose use depends on the instrument in a way that its plan shows: another instrument, or a setting of its own. */
const BY_PLAN = { model: ["'808'", "'909'"], open: ['', 'false', "'false true'"] }

const planWith = (instrument, commands) => {
  try { return JSON.stringify([0, 1].map(bar => { const { id: _id, ...track } = resolveBar(readLiveSong(`${playing(instrument)}${commands}`), bar).tracks[0]; return track })) } catch { return undefined }
}

/** What a command does on each instrument: something, nothing, or only stop the song. */
const fitsByPlan = Object.fromEntries(Object.entries(BY_PLAN).map(([name, values]) => [name, Object.fromEntries(played.map(instrument => {
  const plans = values.map(value => planWith(instrument, `.${name}(${value})`)).filter(plan => plan !== undefined)
  return [instrument, plans.length === 0 ? 'missing' : plans.some(plan => plan !== planWith(instrument, '')) ? 'works' : 'silent']
}))]))

const fitting = (name, wanted) => played.filter(instrument => fitsByPlan[name]?.[instrument] === wanted)

const inCode = value => typeof value === 'string' ? `'${value}'` : String(value)

/** What an option is about, when its explanation leans on the group it is in or on the option before it. */
const WHERE = [[/^op1/, 'For one of the six waves'], [/^filter(?!Type)/, 'For the filter'], [/^mod(?:Attack|Decay|Sustain|Release)/, 'For the brightness'], [/^sync[A-Z]/, 'For the sweep'], [/^vibratoDepth/, 'For the vibrato'], [/^vibratoRate/, 'For the vibrato']]

const inPlace = (name, text) => {
  const where = WHERE.find(([names]) => names.test(name))?.[1]
  return where === undefined ? text : `${where}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

/** Commands named after options, which no comment explains by themselves. */
export const optionEntries = ({ instruments, commands, uses }) => {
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
