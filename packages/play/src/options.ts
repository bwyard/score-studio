import { parseArgs } from 'node:util'

/** How the play command is used. */
export const USAGE = 'Usage: pnpm play <song.js> [bars] [--seed <number or new>] [--ahead <20 to 1000 ms>]'

/** How the render command is used. */
export const RENDER_USAGE = 'Usage: pnpm render <song.js> <file.wav> <bars> [--seed <number or new>]'

/** What to play. */
export type PlayOptions = {
  readonly file: string
  /** How many bars to play. `Infinity` plays until it is stopped. */
  readonly bars: number
  /** A seed, or `new` for a fresh one. Absent plays the song's own. */
  readonly seed?: number | 'new'
  /** Milliseconds the sound is worked out before it is heard. Absent leaves it to the engine. */
  readonly ahead?: number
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
    return parseArgs({ args: [...args], options: { seed: { type: 'string' }, ahead: { type: 'string' } }, allowPositionals: true })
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

const aheadOption = (typed: string | undefined): Pick<PlayOptions, 'ahead'> | undefined => {
  if (typed === undefined) return {}
  const ahead = /^\d+$/.test(typed) ? Number(typed) : 0
  return ahead >= 20 && ahead <= 1000 ? { ahead } : undefined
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
  const ahead = aheadOption(parsed.values.ahead)
  if (file === undefined || seed === undefined || ahead === undefined || !isBarCount(Number(bars))) return undefined
  return { file, bars: Number(bars), ...seed, ...ahead }
}

/** What to render, and where to. */
export type RenderOptions = PlayOptions & { readonly output: string }

/**
 * Read the render command's arguments.
 *
 * @param args - Everything after the command.
 * @returns The options, or `undefined` when the command was not used as {@link RENDER_USAGE} says.
 */
export const readRenderOptions = (args: ReadonlyArray<string>): RenderOptions | undefined => {
  const parsed = parse(args)
  // A file has no use for time ahead.
  if (parsed?.positionals.length !== 3 || parsed.values.ahead !== undefined) return undefined
  const [file, output, bars] = parsed.positionals
  const seed = seedOption(parsed.values.seed)
  const count = Number(bars)
  if (file === undefined || output === undefined || seed === undefined || !isBarCount(count) || count === Infinity) return undefined
  return { file, output, bars: count, ...seed }
}
