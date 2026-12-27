/** What somebody can do with a track while it plays. Both are words of a live song. */
export type Switch = 'mute' | 'solo'

/** A piece of text to put in the place of another. */
export type TextChange = { readonly from: number; readonly to: number; readonly insert: string }

/** A line that only mutes or solos tracks, as `mute('kick hat')`. */
type SwitchLine = { readonly from: number; readonly to: number; readonly names: ReadonlyArray<string> }

const LINE = /^[ \t]*(mute|solo)\(\s*(['"])([^'"\n]*)\2\s*\)[ \t]*;?[ \t]*$/gm

const linesOf = (code: string, action: Switch): ReadonlyArray<SwitchLine> => Array.from(code.matchAll(LINE)).flatMap(match => {
  const [text, word, , names = ''] = match
  return word === action ? [{ from: match.index, to: match.index + text.length, names: names.split(/[\s,]+/).filter(name => name !== '') }] : []
})

/**
 * Whether a song can be muted and soloed by adding a line. One with imports has no such words.
 *
 * @param code - The text of the song. It can have mistakes.
 * @returns `true` for a live song.
 */
export const hasSwitches = (code: string): boolean => !/^\s*(import|export)\b/m.test(code)

/**
 * The tracks that a line of the song mutes or solos.
 *
 * @param code - The text of the song. It can have mistakes.
 * @param action - Which of the two.
 * @returns The names in those lines.
 */
export const switched = (code: string, action: Switch): ReadonlySet<string> => new Set(linesOf(code, action).flatMap(({ names }) => names))

const removed = (code: string, { from, to, names }: SwitchLine, action: Switch, name: string): TextChange => {
  const left = names.filter(other => other !== name)
  if (left.length > 0) return { from, to, insert: `${action}('${left.join(' ')}')` }
  // The line goes with its line break.
  return { from, to: code.charAt(to) === '\n' ? to + 1 : to, insert: '' }
}

/**
 * Mute or solo a track by writing it in the song, or take it out again. The code always says what plays.
 *
 * @param code - The text of the song. It can have mistakes.
 * @param action - What to do with the track.
 * @param name - The track.
 * @param isOn - Whether the song should say it.
 * @returns What to change in the text, from the start to the end. Nothing when it is like that already.
 *
 * @example
 * ```ts
 * switchTrack("kick('x*4')\n", 'mute', 'kick', true) // → [{ from: 12, to: 12, insert: "mute('kick')\n" }]
 * ```
 */
export const switchTrack = (code: string, action: Switch, name: string, isOn: boolean): ReadonlyArray<TextChange> => {
  const lines = linesOf(code, action).filter(({ names }) => names.includes(name))
  if (!isOn) return lines.map(line => removed(code, line, action, name))
  if (lines.length > 0) return []
  const end = code.length
  return [{ from: end, to: end, insert: `${code === '' || code.endsWith('\n') ? '' : '\n'}${action}('${name}')\n` }]
}

/**
 * Apply changes to a text.
 *
 * @param text - The text.
 * @param changes - What to change, from the start to the end, not one over another.
 * @returns The new text.
 */
export const withChanges = (text: string, changes: ReadonlyArray<TextChange>): string =>
  changes.reduceRight((sofar, { from, to, insert }) => sofar.slice(0, from) + insert + sofar.slice(to), text)

const sameFrom = (a: string, b: string): number => {
  const differs = a.split('').findIndex((_, i) => a[i] !== b[i])
  return differs === -1 ? Math.min(a.length, b.length) : Math.min(differs, b.length)
}

const backwards = (text: string): string => text.split('').reverse().join('')

/**
 * Find what makes one text out of another: the piece between what they start with and what they end with.
 *
 * @param text - The text.
 * @param wanted - What it should be.
 * @returns What to change. Nothing when they are the same.
 *
 * @example
 * ```ts
 * changeBetween('vol(.8)', 'vol(.5)') // → [{ from: 5, to: 6, insert: '5' }]
 * ```
 */
export const changeBetween = (text: string, wanted: string): ReadonlyArray<TextChange> => {
  if (text === wanted) return []
  const start = sameFrom(text, wanted)
  const end = sameFrom(backwards(text.slice(start)), backwards(wanted.slice(start)))
  return [{ from: start, to: text.length - end, insert: wanted.slice(start, wanted.length - end) }]
}
