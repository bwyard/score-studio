/**
 * Read a seed the way people type it.
 *
 * @param text - A whole number, or `new`.
 * @returns The seed, or `undefined` when the text is neither.
 */
export const readSeed = (text: string): number | 'new' | undefined => {
  if (text === 'new') return 'new'
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : undefined
}
