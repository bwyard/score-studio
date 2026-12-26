import { ChangeSet, MapMode, StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Text } from '@codemirror/state'
import type { Place, TextChange } from '@score/studio'

/** A version of the song that was run, its text, and everything that was typed since. */
export type Known = { readonly version: number; readonly doc: Text; readonly since: ChangeSet }

/** More versions than are waiting to be heard. */
const MOST_VERSIONS = 8

/** Remember a version. */
export const markVersion = StateEffect.define<Known>()

/** Remember which version is on the screen. It is kept however many come after it. */
export const showVersion = StateEffect.define<number>()

const shownVersion = StateField.define<number>({
  create: () => 0,
  update: (shown, { effects }) => effects.findLast(effect => effect.is(showVersion))?.value ?? shown,
})

/** The versions that can still be heard, the newest first. */
export const versions = StateField.define<ReadonlyArray<Known>>({
  create: () => [],
  update: (known, { changes, effects, startState }) => {
    const moved = changes.empty ? known : known.map(({ since, ...rest }) => ({ ...rest, since: since.compose(changes) }))
    const marked = effects.flatMap(effect => effect.is(markVersion) ? [effect.value] : [])
    const shown = startState.field(shownVersion)
    return marked.length === 0 ? moved : [...marked, ...moved].filter(({ version }, i) => i < MOST_VERSIONS || version === shown)
  },
})

/** What an editor needs to remember versions. */
export const remembering = [shownVersion, versions]

const find = (state: EditorState, version: number): Known | undefined => state.field(versions).find(known => known.version === version)

/** The text as it is, as a version. */
export const asVersion = ({ doc }: EditorState, version: number): Known => ({ version, doc, since: ChangeSet.empty(doc.length) })

/** A change to a version that makes a new one, as the text gets the same change. */
export type Variation = { readonly from: number; readonly version: number; readonly changes: ReadonlyArray<TextChange> }

/**
 * Make a version out of another one, while the text gets the same change and keeps what was typed since.
 *
 * @param state - The editor before the change.
 * @param variation - The versions, and what changes in the first to make the second.
 * @param changes - What changes in the text.
 * @returns The version, or `undefined` when the first one is not from this text.
 */
export const varied = (state: EditorState, variation: Variation, changes: ReadonlyArray<TextChange>): Known | undefined => {
  const from = find(state, variation.from)
  if (from === undefined) return undefined
  const change = ChangeSet.of([...variation.changes], from.doc.length)
  return {
    version: variation.version,
    doc: change.apply(from.doc),
    since: change.invert(from.doc).compose(from.since).compose(state.changes([...changes])),
  }
}

/**
 * Find where places in a version are now.
 *
 * @param state - The editor.
 * @param version - The version the places are from.
 * @param places - The places.
 * @returns Where they are, from the start to the end. What was deleted since is not there.
 */
export const placesNow = <P extends Place>(state: EditorState, version: number, places: ReadonlyArray<P>): ReadonlyArray<P> => {
  const known = find(state, version)
  if (known === undefined) return []
  return places
    .filter(({ from, to }) => from < to && to <= known.doc.length)
    .map(place => ({ ...place, from: known.since.mapPos(place.from, 1), to: known.since.mapPos(place.to, -1) }))
    .filter(({ from, to }) => from < to)
    .sort((a, b) => a.from - b.from || a.to - b.to)
}

/**
 * Find where a place of the text was in a version.
 *
 * @param state - The editor.
 * @param version - The version.
 * @param place - A place in the text as it is now.
 * @returns The place, or `undefined` when the version did not have it.
 */
export const placeThen = (state: EditorState, version: number, { from, to }: Place): Place | undefined => {
  const known = find(state, version)
  if (known === undefined) return undefined
  const back = known.since.invertedDesc
  const then = { from: back.mapPos(from, 1), to: back.mapPos(to, -1) }
  return then.from < then.to ? then : undefined
}

/**
 * Find where a line of a version is now.
 *
 * @param state - The editor.
 * @param version - The version the line is from.
 * @param line - The line, counted from 1.
 * @returns The start of that line in the text of now, or `undefined` when it is not there.
 */
export const lineNow = (state: EditorState, version: number, line: number): number | undefined => {
  const known = find(state, version)
  if (known === undefined || line > known.doc.lines) return undefined
  const { from, to } = known.doc.line(line)
  const now = known.since.mapPos(to, -1, MapMode.TrackDel) ?? known.since.mapPos(from, 1, MapMode.TrackDel)
  return now === null ? undefined : state.doc.lineAt(now).from
}
