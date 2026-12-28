export { NEARLY, STEPS_PER_BAR } from './grid.js'

/**
 * What sort of sound it is, so that a window can show the same sort in the same colour:
 * - `kick`: every kick
 * - `snare`: snares, claps and rimshots
 * - `hat`: hats, cymbals and shakers
 * - `bass`: everything that is made for the low notes
 * - `lead`: synths and leads
 * - `keys`: pads and keys
 * - `sample`: a sound file
 * - `other`: horns, guitars and hand drums
 */
export const FAMILIES = ['kick', 'snare', 'hat', 'bass', 'lead', 'keys', 'sample', 'other'] as const

/** One of {@link FAMILIES}. */
export type Family = typeof FAMILIES[number]

/** Default envelope times in seconds. They decide how long a note lasts when the song gives no duration. */
export type EnvelopeTimes = { readonly attack: number; readonly decay: number; readonly release: number }

/**
 * How an instrument plays:
 * - `drum`: one-shot, with a pitch of its own that a song can tune
 * - `pitched`: one note per hit, held for `envelope` unless the song sets a duration
 * - `plucked`: one note per hit, rings out by itself
 * - `arpeggio`: each hit takes the next note of a chord
 * - `drone`: sounds continuously
 */
export type InstrumentEntry = InstrumentKind & {
  readonly family: Family
  /** How loud it is when a song gives no volume. The engine has the same numbers. */
  readonly gain: number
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
  'kick':          { family: 'kick', gain: 0.85, kind: 'drum', pattern: KICK, octave: 1, single: true },
  'kick808':       { family: 'kick', gain: 0.9, kind: 'drum', pattern: KICK, octave: 1, single: true },
  'kick909':       { family: 'kick', gain: 0.9, kind: 'drum', pattern: KICK, octave: 1, single: true },
  'kickHardstyle': { family: 'kick', gain: 0.9, kind: 'drum', pattern: KICK, octave: 1, single: true },
  'kickHardcore':  { family: 'kick', gain: 0.9, kind: 'drum', pattern: KICK, octave: 1, single: true },
  'snare':         { family: 'snare', gain: 0.5, kind: 'drum', pattern: SNARE, single: true },
  'snare909':      { family: 'snare', gain: 0.5, kind: 'drum', pattern: SNARE, single: true },
  'clap909':       { family: 'snare', gain: 0.5, kind: 'drum', pattern: SNARE, octave: 4, single: true },
  'snare808':      { family: 'snare', gain: 0.5, kind: 'drum', pattern: SNARE, single: true },
  'clap808':       { family: 'snare', gain: 0.5, kind: 'drum', pattern: SNARE, octave: 4, single: true },
  'hihat':         { family: 'hat', gain: 0.25, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'hihat808':      { family: 'hat', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'hihatopen808':  { family: 'hat', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'cowbell808':    { family: 'other', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 5, single: true },
  'hihat909':      { family: 'hat', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'hihatopen909':  { family: 'hat', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'crash':         { family: 'hat', gain: 0.7, kind: 'drum', pattern: ONCE, octave: 4, single: true },
  'ride':          { family: 'hat', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'shaker':        { family: 'hat', gain: 0.7, kind: 'drum', pattern: EVERY_STEP, octave: 4, single: true },
  'tambourine':    { family: 'hat', gain: 0.7, kind: 'drum', pattern: HIHAT, octave: 4, single: true },
  'tom':           { family: 'other', gain: 0.7, kind: 'drum', pattern: MELODY, octave: 2, single: true },
  'conga':         { family: 'other', gain: 0.7, kind: 'drum', pattern: MELODY, octave: 4, single: true },
  'rimshot':       { family: 'snare', gain: 0.7, kind: 'drum', pattern: SNARE, octave: 3, single: true },
  'tom808':        { family: 'other', gain: 0.7, kind: 'drum', pattern: MELODY, octave: 3, single: true },
  'conga808':      { family: 'other', gain: 0.7, kind: 'drum', pattern: MELODY, octave: 4, single: true },
  'rimshot808':    { family: 'snare', gain: 0.7, kind: 'drum', pattern: SNARE, octave: 4, single: true },
  'claves808':     { family: 'other', gain: 0.7, kind: 'drum', pattern: MELODY, octave: 7, single: true },
  'maracas808':    { family: 'hat', gain: 0.7, kind: 'drum', pattern: EVERY_STEP, octave: 4, single: true },
  'cymbal808':     { family: 'hat', gain: 0.7, kind: 'drum', pattern: ONCE, octave: 4, single: true },
  'sample':        { family: 'sample', gain: 1, kind: 'drum', pattern: ONCE, octave: 4, single: true },
  'synth':         { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: OSCILLATOR },
  'subsynth':      { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'fmsynth':       { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'supersaw':      { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'wobble':        { family: 'bass', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: VOICE, octave: 2, single: true },
  'reese':         { family: 'bass', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.01, decay: 0.2, release: 0.12 }, octave: 1, single: true },
  'bass808':       { family: 'bass', gain: 0.7, kind: 'pitched', pattern: SAX, envelope: { attack: 0.002, decay: 5, release: 0.06 }, octave: 1, single: true },
  'donk':          { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.001, decay: 0.55, release: 0.05 } },
  'noise':         { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: VOICE, single: true },
  'hoover':        { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.006, decay: 0.2, release: 0.18 }, octave: 2 },
  'synclead':      { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.003, decay: 0.2, release: 0.12 } },
  'piano':         { family: 'keys', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0, decay: 3, release: 0.12 } },
  'pad':           { family: 'keys', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.3, decay: 0.2, release: 1.2 } },
  'rhodes':        { family: 'keys', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 1.8, release: 0.3 } },
  'bass-303':      { family: 'bass', gain: 0.7, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.003, decay: 0.2, release: 0.1 }, octave: 2, single: true },
  'sax':           { family: 'other', gain: 0.8, kind: 'pitched', pattern: SAX, envelope: { attack: 0.03, decay: 0.1, release: 0.2 }, single: true },
  'bowed':         { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: { attack: 0.06, decay: 0.15, release: 0.2 } },
  'blown':         { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: { attack: 0.04, decay: 0.15, release: 0.1 }, octave: 4 },
  'stringmachine': { family: 'keys', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: { attack: 0.25, decay: 0.3, release: 0.6 } },
  'rain':          { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: { attack: 0.002, decay: 0.2, release: 0.3 }, octave: 5 },
  'wind':          { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: { attack: 0.3, decay: 0.2, release: 0.8 }, octave: 4 },
  'swarm':         { family: 'lead', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: { attack: 0.05, decay: 0.2, release: 0.3 } },
  'folded':        { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.005, decay: 0.5, release: 0.2 } },
  'mallet':        { family: 'keys', gain: 0.25, kind: 'plucked', pattern: MELODY, octave: 4 },
  'pluck':         { family: 'lead', gain: 0.27, kind: 'plucked', pattern: MELODY },
  'karplus':       { family: 'other', gain: 0.25, kind: 'plucked', pattern: MELODY },
  'guitar':        { family: 'other', gain: 0.25, kind: 'plucked', pattern: MELODY },
  'acoustic-guitar': { family: 'other', gain: 0.25, kind: 'plucked', pattern: MELODY },
  'bass-guitar':   { family: 'bass', gain: 0.3, kind: 'pitched', pattern: MELODY, envelope: { attack: 0, decay: 0.4, release: 0.08 }, octave: 2, single: true },
  'clavinet':      { family: 'keys', gain: 0.28, kind: 'pitched', pattern: MELODY, envelope: { attack: 0, decay: 0.2, release: 0.03 } },
  'stab':          { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 0.25, release: 0.08 } },
  'wurlitzer':     { family: 'keys', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 1.2, release: 0.15 } },
  'hammond':       { family: 'keys', gain: 0.22, kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'dx7-lead':      { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.004, decay: 0.2, release: 0.15 } },
  'fm6':           { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: { attack: 0.002, decay: 0.5, release: 0.3 } },
  'wavetable':     { family: 'lead', gain: 0.25, kind: 'pitched', pattern: MELODY, envelope: VOICE },
  'trumpet':       { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: brass(0.025), single: true },
  'trombone':      { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: brass(0.045), single: true },
  'french-horn':   { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: brass(0.06), single: true },
  'flugelhorn':    { family: 'other', gain: 0.25, kind: 'pitched', pattern: SAX, envelope: brass(0.04), single: true },
  'arp':           { family: 'lead', gain: 0.25, kind: 'arpeggio', pattern: EVERY_STEP, envelope: OSCILLATOR },
  'theremin':      { family: 'lead', gain: 0.17, kind: 'drone', single: true },
  'bus':           { family: 'other', gain: 1, kind: 'drum', pattern: [0] },
} as const satisfies Readonly<Record<string, InstrumentEntry>>

/** Instruments with a filter in every note. For the others it is an effect on all of their sound. */
const WITH_FILTER: ReadonlySet<string> = new Set([
  'synth', 'sax', 'bass-303', 'arp', 'subsynth', 'supersaw', 'pad', 'wobble', 'stab', 'wavetable', 'reese', 'noise', 'hoover', 'synclead',
])

/**
 * Whether every note of an instrument has a filter of its own.
 *
 * @param name - Instrument name, e.g. `'synth'`.
 * @returns `false` when the filter is an effect on all of its sound.
 *
 * @example
 * ```ts
 * hasOwnFilter('synth')   // → true
 * hasOwnFilter('kick909') // → false
 * ```
 */
export const hasOwnFilter = (name: string): boolean => WITH_FILTER.has(name)

/** Instruments that sound brighter when they are played harder. */
const WITH_TOUCH: ReadonlySet<string> = new Set(['fmsynth', 'dx7-lead', 'fm6', 'donk', 'piano', 'bowed', 'blown', 'mallet'])

/**
 * Whether an instrument changes its sound with the velocity of a note. The others only change how loud it is.
 *
 * @param name - Instrument name, e.g. `'fm6'`.
 * @returns `true` when the engine wants to know the velocity.
 *
 * @example
 * ```ts
 * hasTouch('fm6')   // → true
 * hasTouch('synth') // → false
 * ```
 */
export const hasTouch = (name: string): boolean => WITH_TOUCH.has(name)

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

/**
 * What sort of sound an instrument has.
 *
 * @param name - Instrument name, e.g. `'kick909'`.
 * @returns Its family. `'other'` for a name that no instrument has.
 *
 * @example
 * ```ts
 * familyOf('kick909') // → 'kick'
 * familyOf('kazoo')   // → 'other'
 * ```
 */
export const familyOf = (name: string): Family => findInstrument(name)?.family ?? 'other'
