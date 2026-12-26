import type { Place, Slot } from './slots.js'

/** What has to follow a value, and how far from its end the cursor goes. */
type After = { readonly after: string; readonly back: number }

const NOTHING: After = { after: '', back: 0 }

/** What an example writes in the next place, when that one cannot be left out. */
const exampleAfter = ({ owner, index, isListed }: Slot): unknown => {
  if (index === undefined || isListed) return undefined
  const next = owner?.takes[index + 1]
  return next?.isOptional ? undefined : next?.seen?.[0]
}

/**
 * The text that a command cannot do without after the one at the cursor, as in `.scale('minor', 'a')`.
 *
 * @param place - The song and the cursor.
 * @param slot - What the place is for.
 * @param quote - The quote to write it in.
 * @returns A comma and the text, or nothing when it is there already.
 */
export const missingAfter = ({ cursor: { tokens, end, from, to } }: Place, slot: Slot, quote: string): After => {
  const example = exampleAfter(slot)
  const following = tokens[end]?.kind === 'text' || to > from ? tokens[end + 1] : tokens[end]
  if (typeof example !== 'string' || (following?.text ?? ')') !== ')') return NOTHING
  return { after: `, ${quote}${example}${quote}`, back: 1 }
}
