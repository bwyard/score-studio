import { completionsAt, entryOf, factsOf, helpAt } from '@score/reference'
import type { Completion, CompletionKind, Entry, Fit, Help, Setting, SongKind } from '@score/reference'
import { hasSwitches } from '@score/studio'
import type { About, SongHelp, Suggestion } from '../editor/help.js'

/**
 * Tell which words a song can use: a live song has them all, and one with imports has others.
 *
 * @param code - The text of the song.
 * @returns The kind of song.
 */
export const kindOfSong = (code: string): SongKind => hasSwitches(code) ? 'live' : 'imports'

/** What a word is called in the code. */
export const titleOf = ({ kind, name }: Entry): string => kind === 'command' ? `.${name}` : name

const KINDS: Readonly<Record<CompletionKind, string>> = {
  instrument: 'instrument', command: 'command', line: 'whole song', movement: 'movement', effect: 'effect', function: 'function', text: 'pattern',
  name: 'name', option: 'option', value: 'value',
}

const FITS: Readonly<Record<Exclude<Fit, 'works'>, string>> = { silent: 'does nothing here', missing: 'not on this sound' }

/** What is said about a value, with its range, unit and default. */
export const aboutSetting = (setting: Setting): string => {
  const line = setting.line ?? setting.about
  const facts = factsOf(setting).split(/(?<=\.)\s+(?=\S)/).filter(fact => fact !== '' && !line.includes(fact))
  return [line, ...facts].filter(text => text !== '').join(' ')
}

const settingLine = (setting: Setting): string => `\`${setting.name}\`: ${aboutSetting(setting)}`

// ── The list ──────────────────────────────────────────────────────────────────

/** A long list helps nobody who did not ask for it. */
const MOST_UNASKED = 12
const MOST = 100

const WORD_BEFORE = /(?:[A-Za-z_$][\w$]*|[^\d\s.]\.|['"`])$/

/** In a pattern or a number, every key would open a list. So there it only comes for values that have names. */
const isWanted = (code: string, at: number, { kind }: Completion): boolean =>
  kind === 'text' || kind === 'value' ? helpAt(code, at)?.setting?.choices !== undefined : WORD_BEFORE.test(code.slice(Math.max(0, at - 40), at))

const detailsOf = (id: string, short: string): Suggestion['details'] => {
  const entry = entryOf(id)
  if (entry === undefined) return { texts: [short] }
  const [example] = entry.examples
  return { texts: [short, ...(entry.what === short ? entry.takes.slice(0, 1).map(settingLine) : [])], ...(example === undefined ? {} : { example }) }
}

const inList = ({ label, insert, cursor, kind, detail, id, fit, importFrom }: Completion): Suggestion => ({
  word: label,
  insert,
  cursor,
  sort: fit === 'works' ? KINDS[kind] : FITS[fit],
  fits: fit === 'works',
  short: detail.replaceAll('`', ''),
  details: detailsOf(id, detail),
  ...(importFrom === undefined ? {} : { importFrom }),
})

// ── Help about what is there ──────────────────────────────────────────────────

const warningFor = ({ isSilent }: Entry, { fit, instrument = 'this sound' }: Help): string | undefined => {
  if (fit === 'missing') return `There is no such command on ${instrument}, so the song would not play.`
  if (fit !== 'silent') return undefined
  return isSilent === true ? 'It does nothing yet.' : `It does nothing on ${instrument}.`
}

const aboutFrom = (entry: Entry, help: Help): About => {
  const settings = help.setting === undefined ? entry.takes.slice(0, 2) : [help.setting]
  const warning = warningFor(entry, help)
  return {
    from: help.from, to: help.to, id: entry.id, title: titleOf(entry),
    texts: [entry.what, ...settings.map(settingLine)],
    ...(warning === undefined ? {} : { warning }),
  }
}

/** Everything the editor asks, answered from the reference. */
export const songHelp: SongHelp = {
  suggest: (code, at, isAsked) => {
    const found = completionsAt(code, at)
    const [first] = found
    if (first === undefined || (!isAsked && !isWanted(code, at, first))) return undefined
    return { from: first.from, to: first.to, words: found.slice(0, isAsked ? MOST : MOST_UNASKED).map(inList) }
  },
  explain: (code, at) => {
    const help = helpAt(code, at)
    const entry = help === undefined ? undefined : entryOf(help.id)
    return help === undefined || entry === undefined ? undefined : aboutFrom(entry, help)
  },
}
