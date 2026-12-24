/** Default envelope times in seconds. They decide how long a note lasts when the song gives no duration. */
export type EnvelopeTimes = { readonly attack: number; readonly decay: number; readonly release: number }

/**
 * How an instrument plays:
 * - `drum`: one-shot, no pitch
 * - `pitched`: one note per hit, held for `envelope` unless the song sets a duration
 * - `plucked`: one note per hit, rings out by itself
 * - `arpeggio`: each hit takes the next note of a chord
 * - `drone`: sounds continuously
 */
export type InstrumentEntry = InstrumentKind & {
  /** The octave its scale steps and chords start in. 3 without it. */
  readonly octave?: number
  /** It has one voice, so of a chord it plays the root. */
  readonly single?: boolean
}

type InstrumentKind =
  | { readonly kind: 'drum'; readonly pattern: ReadonlyArray<number> }
  | { readonly kind: 'pitched' | 'arpeggio'; readonly pattern: ReadonlyArray<number>; readonly envelope: EnvelopeTimes }
  | { readonly kind: 'plucked'; readonly pattern: ReadonlyArray<number> }
  | { readonly kind: 'drone' }

const KICK = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] as const
const SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0] as const
const HIHAT = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0] as const
const MELODY = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0] as const
const ONCE = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] as const
const SAX = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] as const
const EVERY_STEP = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as const

const VOICE = { attack: 0.01, decay: 0.1, release: 0.3 } as const
const brass = (attack: number) => ({ attack, decay: 0.15, release: 0.12 })
const OSCILLATOR = { attack: 0.005, decay: 0.08, release: 0.05 } as const

/** Every instrument the engine plays, by the name songs use for it. */
export const INSTRUMENTS = {
  'kick':          { kind: 'drum', pattern: KICK },
  'kick808':       { kind: 'drum', pattern: KICK },
  'kick909':       { kind: 'drum', pattern: KICK },
  'kickHardstyle': { kind: 'drum', pattern: KICK },
  'kickHardcore':  { kind: 'drum', pattern: KICK },
  'snare':         { kind: 'drum', pattern: SNARE },
  'snare909':      { kind: 'drum', pattern: SNARE },
  'clap909':       { kind: 'drum', pattern: SNARE },
  'hihat':         { kind: 'drum', pattern: HIHAT },
  'hihat808':      { kind: 'drum', pattern: HIHAT },
  'hihatopen808':  { kind: 'drum', pattern: HIHAT },
  'cowbell808':    { kind: 'drum', pattern: HIHAT },
  'sample':        { kind: 'drum', pattern: ONCE },
  'synth':         { kind: 'pitched', pattern: MELODY, envelope: OSCILLATOR },
  'subsynth':      { kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'fmsynth':       { kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'supersaw':      { kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'wobble':        { kind: 'pitched', pattern: MELODY, envelope: VOICE, octave: 2, single: true },
  'pad':           { kind: 'pitched', pattern: MELODY, envelope: { attack: 0.3, decay: 0.2, release: 1.2 } },
  'rhodes':        { kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 1.8, release: 0.3 } },
  'bass-303':      { kind: 'pitched', pattern: MELODY, envelope: { attack: 0.003, decay: 0.2, release: 0.1 }, octave: 2, single: true },
  'sax':           { kind: 'pitched', pattern: SAX, envelope: { attack: 0.03, decay: 0.1, release: 0.2 }, single: true },
  'pluck':         { kind: 'plucked', pattern: MELODY },
  'karplus':       { kind: 'plucked', pattern: MELODY },
  'guitar':        { kind: 'plucked', pattern: MELODY },
  'acoustic-guitar': { kind: 'plucked', pattern: MELODY },
  'bass-guitar':   { kind: 'pitched', pattern: MELODY, envelope: { attack: 0, decay: 0.4, release: 0.08 }, octave: 2, single: true },
  'clavinet':      { kind: 'pitched', pattern: MELODY, envelope: { attack: 0, decay: 0.2, release: 0.03 } },
  'stab':          { kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 0.25, release: 0.08 } },
  'wurlitzer':     { kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 1.2, release: 0.15 } },
  'hammond':       { kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'dx7-lead':      { kind: 'pitched', pattern: MELODY, envelope: { attack: 0.004, decay: 0.2, release: 0.15 } },
  'wavetable':     { kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'trumpet':       { kind: 'pitched', pattern: SAX, envelope: brass(0.025), single: true },
  'trombone':      { kind: 'pitched', pattern: SAX, envelope: brass(0.045), single: true },
  'french-horn':   { kind: 'pitched', pattern: SAX, envelope: brass(0.06), single: true },
  'flugelhorn':    { kind: 'pitched', pattern: SAX, envelope: brass(0.04), single: true },
  'arp':           { kind: 'arpeggio', pattern: EVERY_STEP, envelope: OSCILLATOR },
  'theremin':      { kind: 'drone', single: true },
  'bus':           { kind: 'drum', pattern: [0] },
} as const satisfies Readonly<Record<string, InstrumentEntry>>

/** Name of an instrument the engine plays. */
export type InstrumentType = keyof typeof INSTRUMENTS

/**
 * Look an instrument up by name.
 *
 * @param name - Instrument name, e.g. `'kick909'`.
 * @returns Its entry, or `undefined` when no instrument has that name.
 *
 * @example
 * ```ts
 * findInstrument('kick909')?.kind // → 'drum'
 * findInstrument('kazoo')         // → undefined
 * ```
 */
export const findInstrument = (name: string): InstrumentEntry | undefined =>
  Object.hasOwn(INSTRUMENTS, name) ? INSTRUMENTS[name as InstrumentType] : undefined
