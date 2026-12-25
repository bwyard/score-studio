import type { PartDescriptor, SongDefinition } from '@score/dsl'
import { missingRoutes } from './buses.js'
import { duckSources } from './duck.js'
import { followed } from './names.js'
import { withChance } from './random.js'
import { withAddedChanges } from './steps.js'
import { sourceTracks } from './tracks.js'
import type { SourceTrack } from './tracks.js'

/** What a chunk can change, besides its notes. */
const OF_NOTES: ReadonlySet<string> = new Set([
  '_as', '_pattern', '_speed', '_degrade', '_humanize', '_swing', '_stutter', '_mask', '_nudge', '_stepProb', '_applyFn', '_mapNotesFn', '_stretch',
  '_phase', '_notes', '_scale', '_pitchOffset', '_octave', '_dur', '_values', '_volume', '_pan', '_filter', '_mute', '_every', '_turns', '_visual', 'id', 'type',
])

/** Settings of the 303 that are about notes. */
const isNoteProp = (name: string): boolean => name === 'accentSteps' || name === 'slideSteps'

const sameProps = ({ props }: PartDescriptor, { props: others }: PartDescriptor): boolean =>
  [...Object.keys(props), ...Object.keys(others)].every(name => isNoteProp(name) || props[name] === others[name])

/** The commands behind the fields that a chunk cannot change. */
const COMMANDS: Readonly<Record<string, string>> = {
  props: 'a setting of the instrument', instrumentType: 'another instrument', _fadeInBars: '.fadeIn()', _fadeOutBars: '.fadeOut()',
  _effects: 'an effect', _sends: '.send()', _out: '.to()', _sidechain: '.duck()', _modulations: 'a movement', _layers: '.layer()', _chunks: '.chunk()', _adsr: 'an envelope',
}

const changedIn = (part: PartDescriptor, changed: PartDescriptor): ReadonlyArray<string> =>
  Object.entries(changed)
    .filter(([name, value]) => typeof value !== 'function' && !OF_NOTES.has(name) && !(name === 'props' && sameProps(part, changed)) && value !== (part as unknown as Readonly<Record<string, unknown>>)[name])
    .map(([name]) => COMMANDS[name] ?? `.${name.replace('_', '')}()`)

/** A part with every value that it got for some bar. */
const withEachTurn = (part: PartDescriptor, changed: PartDescriptor): ReadonlyArray<PartDescriptor> => {
  const known = Object.values(part._turns ?? {})
  const added = Object.values(changed._turns ?? {}).filter(turns => !known.includes(turns))
  return [changed, ...added.flatMap(({ values, fields }) => [...new Set(values)].map(value => ({ ...changed, ...fields(changed, value) })))]
}

/** What a chunk asks for that a piece of a bar cannot have. */
const unheardInChunks = (part: PartDescriptor): ReadonlyArray<string> => withChance('variants', () => (part._chunks ?? []).flatMap(({ change }) => {
  const changed = withAddedChanges(part, change(part))
  return [
    ...[...new Set(withEachTurn(part, changed).flatMap(one => changedIn(part, one)))].map(what => `${what} in .chunk() does nothing, as it belongs to the whole bar`),
    ...(part._filter?.frequency === undefined && changed._filter?.frequency !== undefined ? ['.cut() in .chunk() needs a .cut() on the part as well'] : []),
  ]
}))

const unheardIn = (part: PartDescriptor): ReadonlyArray<string> => [
  // A bus plays no notes that could have values of their own.
  ...(part.instrumentType === 'bus' && Object.keys(part._values ?? {}).length > 0 ? ['text for a setting of a bus'] : []),
]

const missingSource = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => {
  const source = track.part._sidechain?.source
  if (source === undefined || duckSources(track, tracks).length > 0) return []
  const name = typeof source === 'string' ? source : source._name ?? source.instrumentType
  return [followed(source, tracks).length === 0
    ? `there is no '${name}' track to follow, so it does not duck`
    : `no other track goes through '${name}', so it does not duck`]
}

/**
 * List what a song asks for that will not be heard: what the resolver cannot pass on yet, and missing tracks. The engine reports the
 * instruments, effects and settings it does not have by itself.
 *
 * @param song - The song to look at.
 * @returns One line for each, ready to show.
 *
 * @example
 * ```ts
 * unheard(Song(128, [Kick909(4).to('drums')])) // → ["kick909-1: there is no bus called 'drums'"]
 * ```
 */
export const unheard = (song: SongDefinition): ReadonlyArray<string> => {
  // Also what only some bars ask for.
  const tracks = sourceTracks(song, 0).map(track => ({ ...track, part: track.everything() }))
  return [
    ...tracks.flatMap(track => [
      ...missingSource(track, tracks),
      ...missingRoutes(track, tracks),
      ...(track.whole === undefined ? [] : unheardInChunks(track.whole())),
      ...unheardIn(track.part).map(what => `${what} does nothing yet`),
    ].map(message => `${track.moment.track}: ${message}`)),
    ...song.arrangement.flatMap(({ sectionType, missing = [], layers = [] }) => [
      ...[...new Set(missing)].map(name => `${sectionType}: there is no track called ${name}`),
      ...[...new Set(layers.map(({ name, of }) => `${sectionType}: ${name} is a layer of ${of}, so only ${of} can be in a section`))],
    ]),
    ...[...new Set(song.missing)].map(name => `there is no track called ${name}`),
  ]
}
