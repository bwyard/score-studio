// All entries, with what one of them knows about another.
import * as dsl from '@score/dsl'
import { aboutOneValue, readComments, silentKeys } from '../generate-docs.mjs'
import { commandEntry, optionEntries } from './commands.mjs'
import { functionEntry, liveEntries, textEntries, titleOf, wordEntry } from './entries.mjs'
import { withRelated } from './links.mjs'
import { withLine } from './settings.mjs'
import { compact } from './text.mjs'
import { readUses } from './uses.mjs'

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
    const list = options.map(ranged(live)).map(withLine)
    const text = JSON.stringify(list)
    if (!lists.has(text)) lists.set(text, list)
    return lists.get(text)
  }
  return entries.map(entry => ({ ...entry, takes: entry.takes.map(withLine), ...(entry.options === undefined ? {} : { options: listFor(entry.options, entry.id === entry.live ? entry.live : undefined) }) }))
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
