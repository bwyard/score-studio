import { parseArgs } from 'node:util'

/** How the play command is used. */
export const USAGE = 'Usage: pnpm play <song.js> [bars] [--seed <number or new>]'

/** What to play. */
export type PlayOptions = {
  readonly file: string
  /** How many bars to play. `Infinity` plays until it is stopped. */
  readonly bars: number
  /** A seed, or `new` for a fresh one. Absent plays the song's own. */
  readonly seed?: number | 'new'
}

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

const parse = (args: ReadonlyArray<string>) => {
  try {
    return parseArgs({ args: [...args], options: { seed: { type: 'string' } }, allowPositionals: true })
  } catch {
    return undefined
  }
}

const isBarCount = (count: number): boolean => count === Infinity || (Number.isInteger(count) && count > 0)

const seedOption = (typed: string | undefined): Pick<PlayOptions, 'seed'> | undefined => {
  if (typed === undefined) return {}
  const seed = readSeed(typed)
  return seed === undefined ? undefined : { seed }
}

/**
 * Read the play command's arguments.
 *
 * @param args - Everything after the command.
 * @returns The options, or `undefined` when the command was not used as {@link USAGE} says.
 */
export const readOptions = (args: ReadonlyArray<string>): PlayOptions | undefined => {
  const parsed = parse(args)
  if (parsed === undefined || parsed.positionals.length > 2) return undefined
  const [file, bars = 'Infinity'] = parsed.positionals
  const seed = seedOption(parsed.values.seed)
  if (file === undefined || seed === undefined || !isBarCount(Number(bars))) return undefined
  return { file, bars: Number(bars), ...seed }
}
