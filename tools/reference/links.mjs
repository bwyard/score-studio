// Which entries belong together.
import * as dsl from '@score/dsl'

const LIVE = Object.keys(dsl.LIVE_INSTRUMENTS)
const MOST_RELATED = 8

export const withRelated = entries => {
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
