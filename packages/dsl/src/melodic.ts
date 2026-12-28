// melodic.ts — Melodic instrument factories for @score/dsl
//
// All factories return ChainablePart via createPart().
// Instrument-specific chain extras (cutoff, ratio, etc.) are added via object
// spread on the base part — each returns a new ChainablePart.

import { ScoreError } from '@score/core'
import { createPart } from './chain.js'
import type { ChainablePart, ChainMethods, PartDescriptor } from './chain.js'
import { fromProps } from './fromProps.js'
import { isOptions, problem } from './options.js'
import type { Movable, Values } from './setting.js'
import { patternFields } from './shape.js'
import { isPitch, isRest, notesIn } from './notation.js'
import { readChord } from './theory.js'
import type {
  SynthDSLProps, SubSynthDSLProps, FMSynthDSLProps, FM6Props, Operator,
  SampleProps, ThereminDSLProps, SaxDSLProps, ArpDSLProps,
  Bass303Props, DX7LeadProps, PadProps, StabProps, SuperSawProps, WavetableProps, WobbleProps,
  Bass808Props, BlownProps, BowedProps, DonkProps, HooverProps, NoiseProps, PianoProps, RainProps, ReeseProps, StringMachineProps, SyncLeadProps,
  FoldedProps, MalletProps, SwarmProps, WindProps,
} from './types.js'

/** What goes between an instrument's brackets: a pitch, a pattern written as text, or props. */
const pitched = (pitch: string | object | undefined): Partial<PartDescriptor> => {
  if (pitch === undefined) return {}
  if (typeof pitch === 'object') return fromProps(pitch)
  return isPitch(pitch) ? { _notes: [pitch] } : patternFields(pitch)
}

const WAVES: Readonly<Record<string, string>> = {
  sine: 'sine', square: 'square', sawtooth: 'sawtooth', triangle: 'triangle', saw: 'sawtooth', tri: 'triangle',
}

const waveCalled = (name: string): string => {
  const wave = Object.hasOwn(WAVES, name) ? WAVES[name] : undefined
  if (wave !== undefined) return wave
  const fix = "Use 'sine', 'triangle', 'square' or 'saw', then the notes, e.g. Synth('saw', 'a2 - - c3')."
  throw ScoreError(`Synth() — there is no wave called "${name}". ${fix}`, { received: name, fix, docs: '' })
}

// ── Synth ─────────────────────────────────────────────────────────────────────

/**
 * A plain synth: one wave, and a filter if you add one.
 *
 * @param waveOrNotes - `'sine'`, `'triangle'`, `'square'` or `'saw'`, or right away the notes, or its options. `'saw'` without it.
 * @param notes - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Synth('saw', 'a2 - a2 - g2 - e2 -').filter(700, 2)
 * Synth('a4 c5 e5 -').vol(0.4)
 * Synth({ wave: 'square', envelope: { attack: 0.2 } })
 * ```
 */
export const Synth = (waveOrNotes: string | SynthDSLProps = 'sawtooth', notes?: string): ChainablePart => {
  if (typeof waveOrNotes === 'object') return createPart({ instrumentType: 'synth', ...fromProps(waveOrNotes) })
  const isPlayed = notes === undefined && (isPitch(waveOrNotes) || readChord(waveOrNotes) !== undefined || /[^a-z]/i.test(waveOrNotes))
  return createPart({
    instrumentType: 'synth',
    props: { wave: isPlayed ? 'sawtooth' : waveCalled(waveOrNotes) },
    ...pitched(isPlayed ? waveOrNotes : notes),
  })
}

// ── SubSynth ──────────────────────────────────────────────────────────────────

/**
 * Extended ChainablePart with SubSynth-specific chain methods.
 * Declared as interface so TypeScript resolves the self-referential ChainMethods<SubSynthPart>.
 */
export interface SubSynthPart extends PartDescriptor, ChainMethods<SubSynthPart> {
  /**
   * Set how many pairs of detuned waves play together.
   *
   * @param n - 1, 2 or 4. 1 without it.
   * @example `sub('a2').unison(4)`
   */
  readonly unison: (n: Values) => SubSynthPart
  /**
   * Set how far apart the outermost waves are tuned.
   *
   * @param cents - Hundredths of a semitone, from 0 to 1200. 8 without it.
   * @example `sub('a2').unison(2).detune(15)`
   */
  readonly detune: (cents: Movable) => SubSynthPart
}

const makeSubSynth = (base: ChainablePart): SubSynthPart => ({
  ...(base as unknown as SubSynthPart),  // chain methods produce SubSynthPart via wrap threading
})

/**
 * A thicker synth: waves a little out of tune with each other, and a filter that opens at the start of each note. Good for basses, leads and pads.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * SubSynth('a2 - - c3').unison(2).filter(600, 3)
 * SubSynth({ wave: 'square', filter: { envDepth: 3000 } })
 * ```
 */
export const SubSynth = (pitch?: string | SubSynthDSLProps): SubSynthPart =>
  makeSubSynth(
    createPart({
      instrumentType: 'subsynth',
      ...pitched(pitch),
    }, makeSubSynth),
  )

// ── FMSynth ───────────────────────────────────────────────────────────────────

/**
 * Extended ChainablePart with FMSynth-specific chain methods.
 * Declared as interface so TypeScript resolves the self-referential ChainMethods<FMSynthPart>.
 */
export interface FMSynthPart extends PartDescriptor, ChainMethods<FMSynthPart> {
  /**
   * Set how much higher the modulating oscillator is than the one you hear.
   *
   * @param n - From 0 to 32. Whole numbers sound like a string or an organ, others like metal. 1.273 without it.
   * @example `fm('a3').ratio(2)`
   */
  readonly ratio: (n: Values) => FMSynthPart
  /**
   * Set how bright the sound is.
   *
   * @param n - From 0 to 40. 0 is a plain sine, 10 is harsh. 3 without it.
   * @example `fm('a3').modIndex(6)`
   */
  readonly modIndex: (n: Movable) => FMSynthPart
  /**
   * Roughen the sound by feeding it back into itself.
   *
   * @param n - From 0 to 1. 0 without it.
   * @example `fm('a3').feedback(0.3)`
   */
  readonly feedback: (n: Values) => FMSynthPart
  /**
   * Set how much brighter a hard note is than a soft one.
   *
   * @param amount - From 0 to 1. With 0, `.vel()` only makes it louder. 0.5 without it.
   * @example `fm('a2*4').vel('1 .4 .7 .4').touch(1)`
   */
  readonly touch: (amount: Values) => FMSynthPart
}

const makeFMSynth = (base: ChainablePart): FMSynthPart => ({
  ...(base as unknown as FMSynthPart),  // chain methods produce FMSynthPart via wrap threading
})

/**
 * A glassy or metallic synth: one sine wave bends another. `.ratio()` and `.modIndex()` go from electric piano to bell.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * FMSynth('a3 - c4 -').ratio(2).modIndex(4)
 * FMSynth('c4').ratio(3.5).modIndex(6).delay('8.', 0.4)
 * ```
 */
export const FMSynth = (pitch?: string | FMSynthDSLProps): FMSynthPart =>
  makeFMSynth(
    createPart({
      instrumentType: 'fmsynth',
      ...pitched(pitch),
    }, makeFMSynth),
  )

// ── FM6 ───────────────────────────────────────────────────────────────────────

/** A command for each option of each operator, such as `.op2Ratio(14)`. */
type OperatorCommands<T> = Readonly<Record<`op${1 | 2 | 3 | 4 | 5 | 6}${Capitalize<keyof Operator>}`, (value: Values) => T>>

/** A part with the commands that only {@link FM6} has. */
export interface FM6Part extends PartDescriptor, ChainMethods<FM6Part>, OperatorCommands<FM6Part> {
  /**
   * Pick the sound to start from. It decides what every other option is without it.
   *
   * @param name - `'epiano'`, `'bell'`, `'bass'`, `'organ'`, `'brass'` or `'pluck'`. Or text: `'<bell bass>'` has one for each bar.
   * @example `fm6('a3 - c4 -').sound('bell')`
   */
  readonly sound: (name: string) => FM6Part
  /**
   * Set how the six are connected.
   *
   * @param number - A whole number from 1 to 32, as on a DX7: 5 is three pairs, 1 is a stack of two and one of four, 32 is all six side by side. 5 without it.
   * @example `fm6('a2').algorithm(1)`
   */
  readonly algorithm: (number: Values) => FM6Part
  /**
   * Set how bright all of it is.
   *
   * @param n - How far a wave at `level` 1 bends another, from 0 to 40. Or a movement such as `lfo(1)`. 5 without it.
   * @example `fm6('a2').modIndex(lfo(1))`
   */
  readonly modIndex: (n: Movable) => FM6Part
  /**
   * Set how far one wave bends itself.
   *
   * @param n - From 0 to 7. Up to 1.5 it gets close to a sawtooth, and from 3 on it turns into noise. 0 without it.
   * @example `fm6('a2').feedback(1.5)`
   */
  readonly feedback: (n: Values) => FM6Part
  /**
   * Set how much brighter a hard note is than a soft one.
   *
   * @param amount - From 0 to 1. With 0, `.vel()` only makes it louder. 0.5 without it.
   * @example `fm6('a2*4').vel('1 .4 .7 .4').touch(1)`
   */
  readonly touch: (amount: Values) => FM6Part
  /**
   * Start every note at another pitch.
   *
   * @param semitones - How far from its own, from -48 to 48. 0 without it.
   * @example `fm6('a2*4').pitchFrom(12)`
   */
  readonly pitchFrom: (semitones: Values) => FM6Part
  /**
   * Set how fast a note gets to its own pitch.
   *
   * @param seconds - From 0 to 60. 0.05 without it.
   * @example `fm6('a2*4').pitchFrom(12).pitchFall(0.2)`
   */
  readonly pitchFall: (seconds: Values) => FM6Part
  /**
   * Change one of the six waves. Each option also has a command, such as `.op2Ratio(14)`.
   *
   * @param number - Which one: a whole number from 1 to 6.
   * @param options - Any of `ratio`, `detune`, `fixed`, `level`, `attack`, `decay`, `sustain`, `release` and `wave`.
   * @example `fm6('c4 e4').op(2, { ratio: 3, level: .6 })`
   */
  readonly op: (number: number, options: Operator) => FM6Part
}

const OPERATORS: ReadonlyArray<unknown> = [1, 2, 3, 4, 5, 6]

const makeFM6 = (base: ChainablePart): FM6Part => ({
  ...(base as unknown as FM6Part),
  op: (number, options) => {
    if (!OPERATORS.includes(number)) return problem('op', number, 'Use a number from 1 to 6, and then its options, e.g. .op(2, { ratio: 3 }).')
    if (!isOptions(options) || Object.keys(options).length === 0) return problem('op', options, 'Write what to change after the number, e.g. .op(2, { ratio: 3 }).')
    return base.set({ [`op${String(number)}`]: options }) as unknown as FM6Part
  },
})

/**
 * Six waves that bend each other, like a DX7: electric pianos, bells, basses, brass and organs. `.sound()` picks one to start from.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * FM6('a3 - c4 -').sound('bell')
 * FM6('c4').algorithm(2).op(2, { ratio: 3.5, level: 0.4 }).modIndex(8)
 * ```
 */
export const FM6 = (pitch?: string | FM6Props): FM6Part =>
  makeFM6(createPart({ instrumentType: 'fm6', ...pitched(pitch) }, makeFM6))

// ── Bass303 ───────────────────────────────────────────────────────────────────

/**
 * Extended ChainablePart with Bass303-specific chain methods.
 * Declared as interface so TypeScript resolves the self-referential ChainMethods<Bass303Part>.
 */
export interface Bass303Part extends PartDescriptor, ChainMethods<Bass303Part> {
  /**
   * Set where the filter starts to take away highs.
   *
   * @param freq - In Hz, from 20 to 20000. 400 without it.
   * @example `bass('a2 - - a2').cutoff(800)`
   */
  readonly cutoff: (freq: number) => Bass303Part
  /**
   * Set cutoff and resonance together.
   *
   * @param freq - The cutoff in Hz, from 20 to 20000.
   * @param q - The resonance, from 0.1 to 30. It stays as it was without it.
   * @example `bass('a2 - - a2').filter(800, 15)`
   */
  readonly filter: (freq: number, q?: number) => Bass303Part
  /**
   * Set how much the filter squeals at its cutoff.
   *
   * @param q - From 0.1 to 30. 12 without it.
   * @example `bass('a2 - - a2').resonance(18)`
   */
  readonly resonance: (q: Values) => Bass303Part
  /**
   * Play some steps louder, with the filter further open.
   *
   * @param steps - Which 16ths of the bar, counted from 0.
   * @example `bass('a2 - - a2 - - c3 -').accent([0, 12])`
   */
  readonly accent: (steps: number[]) => Bass303Part
  /**
   * Slide into the notes on some steps, without starting the envelopes again.
   *
   * @param steps - Which 16ths of the bar, counted from 0.
   * @example `bass('a2 - - a2 - - c3 -').slide([12])`
   */
  readonly slide: (steps: number[]) => Bass303Part
}

const makeBass303 = (base: ChainablePart): Bass303Part => ({
  ...(base as unknown as Bass303Part),  // chain methods produce Bass303Part via wrap threading
  cutoff: hz => makeBass303(base.cut(hz)),
  resonance: q => makeBass303(base.res(q)),
  accent: (steps) => makeBass303(createPart({ ...base, props: { ...base.props, accentSteps: steps } }, makeBass303)),
  slide: (steps) => makeBass303(createPart({ ...base, props: { ...base.props, slideSteps: steps } }, makeBass303)),
})

/**
 * An acid bass like a TB-303: one note at a time, through a filter that squeals. `.accent()` and `.slide()` make its lines.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a2'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Bass303('a2 - a2 c3 - a2 - e3').cutoff(600).resonance(18).accent([0, 6]).slide([14])
 * Bass303({ pattern: ['a2', 0, 'a2', 'c3'], wave: 'square', envDepth: 5000 })
 * ```
 */
export const Bass303 = (pitch?: string | Bass303Props): Bass303Part =>
  makeBass303(
    createPart({
      instrumentType: 'bass-303',
      ...pitched(pitch),
    }, makeBass303),
  )

const ARP_FIX = "Write its notes first, then what it plays, e.g. arp('c4 e4 g4').play('x*8')."

/** A song in JavaScript can also leave them out. */
const arpFields = (given: string | (string | number)[] | ArpDSLProps = []): Partial<PartDescriptor> => {
  if (typeof given === 'string') return arpFields(notesIn(given))
  return Array.isArray(given) ? { props: { notes: given }, _notes: given } : fromProps(given)
}

// ── Arp ───────────────────────────────────────────────────────────────────────

/**
 * Plays the notes you give it one after another, one on each hit. The hits are every 16th until `.play()` or `.euclidean()` says otherwise. A rest between the notes takes a hit as well, however long it is: `'c4 ~ g4'`.
 *
 * @param notes - The notes as text, e.g. `'c4 e4 g4'`, or a list of them, or its options.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Arp('c4 e4 g4 b4').euclidean(8, 16).delay('8.', 0.3)
 * Arp({ notes: ['c4', 'e4', 'g4'], mode: 'pingpong', rate: 2 })
 * ```
 */
export const Arp = (notes: string | (string | number)[] | ArpDSLProps): ChainablePart => {
  const fields = arpFields(notes)
  const { _notes: given } = fields
  if (Array.isArray(given) && !given.every(isRest)) return createPart({ instrumentType: 'arp', ...fields })
  const problem = typeof notes === 'string' ? `there are no notes in "${notes}"` : 'it has no notes'
  throw ScoreError(`arp — ${problem}. ${ARP_FIX}`, { received: notes, fix: ARP_FIX, docs: '' })
}

// ── Sample ────────────────────────────────────────────────────────────────────

/**
 * Plays a sound file, once a bar until you give it a pattern.
 *
 * @param path - The file, from the folder the song is in, or its options. WAV, AIFF, FLAC, MP3 and Ogg Vorbis work.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Sample('./samples/clap.wav').play('- x - x')
 * Sample({ path: './samples/break.flac', rate: 0.9, loop: true })
 * Sample('./samples/break.flac').fit(2).pitch(-3)
 * ```
 */
export const Sample = (path: string | SampleProps): ChainablePart =>
  createPart({
    instrumentType: 'sample',
    ...(typeof path === 'string' ? { props: { path } } : fromProps(path)),
  })

// ── Theremin ──────────────────────────────────────────────────────────────────

/**
 * One voice that never stops and glides from note to note.
 *
 * @param pitch - Its notes as text, e.g. `'a4 - c5 -'`, or the pitch it holds, or its options. `'a4'` without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Theremin('a4 - c5 -').vibrato(5, 0.3).vol(0.4)
 * ```
 */
export const Theremin = (pitch?: string | ThereminDSLProps): ChainablePart =>
  createPart({
    instrumentType: 'theremin',
    ...pitched(pitch),
  })

// ── Sax ───────────────────────────────────────────────────────────────────────

/**
 * A saxophone.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Sax('a3 - c4 d4').dur(0.35)
 * ```
 */
export const Sax = (pitch?: string | SaxDSLProps): ChainablePart =>
  createPart({
    instrumentType: 'sax',
    ...pitched(pitch),
  })

// ── Keys, strings and brass ───────────────────────────────────────────────────

/**
 * Slow, soft chords.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Pad('<am f c g>').vol(0.4)
 * ```
 */
export const Pad = (pitch?: string | PadProps): ChainablePart =>
  createPart({ instrumentType: 'pad', ...pitched(pitch) })

/**
 * A plucked string.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Pluck('a3 - c4 - e4 - c4 -').delay('8.', 0.4)
 * ```
 */
export const Pluck = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'pluck', ...pitched(pitch) })

/**
 * A short, bright chord sound.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Stab('- am - am').room()
 * ```
 */
export const Stab = (pitch?: string | StabProps): ChainablePart =>
  createPart({ instrumentType: 'stab', ...pitched(pitch) })

/**
 * An electric piano like a Rhodes: soft like a bell, and it growls on low and loud notes.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'b3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Rhodes('a3 - - c4 - - e4 -')
 * ```
 */
export const Rhodes = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'rhodes', ...pitched(pitch) })

/**
 * An electric piano with more bite, like a Wurlitzer.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'b3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Wurlitzer('a3 - - c4')
 * ```
 */
export const Wurlitzer = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'wurlitzer', ...pitched(pitch) })

/**
 * An organ with drawbars, like a Hammond.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Hammond('am - f -')
 * ```
 */
export const Hammond = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'hammond', ...pitched(pitch) })

/**
 * A funky string keyboard, like a Clavinet.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Clavinet('a2 - a2 c3')
 * ```
 */
export const Clavinet = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'clavinet', ...pitched(pitch) })

/**
 * A hard digital lead, like a DX7.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * DX7Lead('a4 - c5 -')
 * ```
 */
export const DX7Lead = (pitch?: string | DX7LeadProps): ChainablePart =>
  createPart({ instrumentType: 'dx7-lead', ...pitched(pitch) })

/**
 * A wave that slowly turns into others: triangle, saw, square and back in 6 seconds.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * WavetableSynth('a3 - c4 -')
 * ```
 */
export const WavetableSynth = (pitch?: string | WavetableProps): ChainablePart =>
  createPart({ instrumentType: 'wavetable', ...pitched(pitch) })

/**
 * A wide stack of seven saws, for trance and big leads.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * SuperSaw('<am f c g>').hall().vol(0.6)
 * ```
 */
export const SuperSaw = (pitch?: string | SuperSawProps): ChainablePart =>
  createPart({ instrumentType: 'supersaw', ...pitched(pitch) })

/**
 * A bass whose filter goes up and down, twice a beat. `.wobble(4)` makes that four times a bar, and any other movement of the filter takes its place.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * WobbleBass('a1 - c2 d2').wobble(4).vol(0.8)
 * ```
 */
export const WobbleBass = (pitch?: string | WobbleProps): ChainablePart =>
  createPart({ instrumentType: 'wobble', ...pitched(pitch) })

/**
 * A dark bass of two saws that beat against each other, as in jungle and drum and bass. Move it with `.cut()`.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a1'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Reese('a1 - - c2').detune(40).cut(500)
 * ```
 */
export const Reese = (pitch?: string | ReeseProps): ChainablePart =>
  createPart({ instrumentType: 'reese', ...pitched(pitch) })

/**
 * The long, deep bass of an 808 kick, played as notes. `.glide()` slides from one to the next.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a1'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Bass808('a1 - - c2').drive(3).glide(0.1)
 * ```
 */
export const Bass808 = (pitch?: string | Bass808Props): ChainablePart =>
  createPart({ instrumentType: 'bass808', ...pitched(pitch) })

/**
 * A short, hollow knock, like a pipe that is hit. Made for offbeats.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Donk('- a2 - a2').modIndex(6)
 * ```
 */
export const Donk = (pitch?: string | DonkProps): ChainablePart =>
  createPart({ instrumentType: 'donk', ...pitched(pitch) })

/**
 * Noise through a filter, for risers and sweeps: `.cut()` opens it, and higher notes are brighter.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Noise('a3').cut(9000).cut(ramp(8))
 * ```
 */
export const Noise = (pitch?: string | NoiseProps): ChainablePart =>
  createPart({ instrumentType: 'noise', ...pitched(pitch) })

/**
 * The growling lead of early rave, named after what it sounds like: saws with a moving gap over a square, that fall into their note.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a2'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Hoover('a2 - - c3').pitchFrom(12).room(0.3)
 * ```
 */
export const Hoover = (pitch?: string | HooverProps): ChainablePart =>
  createPart({ instrumentType: 'hoover', ...pitched(pitch) })

/**
 * A tearing lead: saws that start again with every wave of the note, so that a sweep moves their overtones and not their pitch.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * SyncLead('a3 - c4 -').sync(8).syncDecay(0.4)
 * ```
 */
export const SyncLead = (pitch?: string | SyncLeadProps): ChainablePart =>
  createPart({ instrumentType: 'synclead', ...pitched(pitch) })

/**
 * A bright, short piano for chords, as in house. Harder notes are brighter.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Piano('c4 - eb4 -').vel('1 .6').room(0.2)
 * ```
 */
export const Piano = (pitch?: string | PianoProps): ChainablePart =>
  createPart({ instrumentType: 'piano', ...pitched(pitch) })

/**
 * A string under a bow, worked out as a real one moves: violin, viola, cello or double bass.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Bowed('d3@2 a3 f3').pressure(0.7).vibrato(5, 0.2)
 * Bowed('d2 - a2 -').sound('cello').position(0.1).room(0.3)
 * ```
 */
export const Bowed = (pitch?: string | BowedProps): ChainablePart =>
  createPart({ instrumentType: 'bowed', ...pitched(pitch) })

/**
 * A pipe that is blown, worked out as the air in a real one moves: a flute or a clarinet.
 *
 * @param pitch - Its notes as text, e.g. `'a4 - - c5'`, or one pitch to play on every 16th, or its options. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Blown('d5@2 a4 f5').breath(0.7).air(0.6)
 * Blown('d3 - a3 -').sound('clarinet').breath(0.2)
 * ```
 */
export const Blown = (pitch?: string | BlownProps): ChainablePart =>
  createPart({ instrumentType: 'blown', ...pitched(pitch) })

/**
 * The strings of a 1970s keyboard: saws an octave apart that swell slowly, and an ensemble that makes them shimmer. Good for chords.
 *
 * @param pitch - Its notes as text, e.g. `'<am f>'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * StringMachine('<am f c g>').release(1.5).room(0.3)
 * StringMachine('a2').cello(0.8).violin(0).ensemble(lfo(0.5))
 * ```
 */
export const StringMachine = (pitch?: string | StringMachineProps): ChainablePart =>
  createPart({ instrumentType: 'stringmachine', ...pitched(pitch) })

/**
 * Rain: drops that fall by chance around a pitch, each a short tone or a click. A note is a shower, and the same song has the same drops every time.
 *
 * @param pitch - Its notes as text, e.g. `'a5 - - c6'`, or one pitch to play on every 16th, or its options. `'a5'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Rain('a5@16').density(0.8).spread(0.7).room(0.4)
 * Rain('e6@8 b5@8').density(0.3).ring(0.8)
 * ```
 */
export const Rain = (pitch?: string | RainProps): ChainablePart =>
  createPart({ instrumentType: 'rain', ...pitched(pitch) })

/**
 * Wind: a rush or a whistle of air that comes in gusts. The same song has the same gusts every time.
 *
 * @param pitch - Its notes as text, e.g. `'a4@16'`, or one pitch to play on every 16th, or its options. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Wind('a4@16').gusts(0.8).pace(0.2)
 * Wind('e5@8 d5@8').whistle(0.95).brightness(0.2).room(0.5)
 * ```
 */
export const Wind = (pitch?: string | WindProps): ChainablePart =>
  createPart({ instrumentType: 'wind', ...pitched(pitch) })

/**
 * A swarm: eight saws that each wander around the pitch, from a chorus to a cloud of bees.
 *
 * @param pitch - Its notes as text, e.g. `'<a2 f2>'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Swarm('<a2 f2>').spread(0.2).pace(0.3)
 * Swarm('a3@16').spread(ramp(4)).release(2)
 * ```
 */
export const Swarm = (pitch?: string | SwarmProps): ChainablePart =>
  createPart({ instrumentType: 'swarm', ...pitched(pitch) })

/**
 * A folded wave: a sine that is pushed so far that it folds back on itself. From round to bright and metallic without a filter.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Folded('a2 - a2 c3').fold(0.7).sweep(0.9)
 * Folded('a1@16').fold(lfo(0.5)).lean(0.6)
 * ```
 */
export const Folded = (pitch?: string | FoldedProps): ChainablePart =>
  createPart({ instrumentType: 'folded', ...pitched(pitch) })

/**
 * A bar that is struck: a marimba, a vibraphone or a glockenspiel. It rings out by itself.
 *
 * @param pitch - Its notes as text, e.g. `'a4 - c5 e5'`, or one pitch to play on every 16th, or its options. `'a3'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Mallet('a3 c4 e4 a4').hardness(0.3)
 * Mallet('<am7 dm7>').sound('vibraphone').motor(0.6).pace(0.5)
 * ```
 */
export const Mallet = (pitch?: string | MalletProps): ChainablePart =>
  createPart({ instrumentType: 'mallet', ...pitched(pitch) })

/**
 * A string plucked in the middle: soft.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * KarplusSynth('a3 - c4 -')
 * ```
 */
export const KarplusSynth = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'karplus', ...pitched(pitch) })

/**
 * An electric guitar.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Guitar('e3 - g3 -')
 * ```
 */
export const Guitar = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'guitar', ...pitched(pitch) })

/**
 * An acoustic guitar: softer than the electric one, and it rings shorter.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * AcousticGuitar('e3 - g3 -')
 * ```
 */
export const AcousticGuitar = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'acoustic-guitar', ...pitched(pitch) })

/**
 * A bass guitar. It stops when the note ends.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'c4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * BassGuitar('e2 - - e2')
 * ```
 */
export const BassGuitar = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'bass-guitar', ...pitched(pitch) })

/**
 * A trumpet. It gets brighter as it gets louder.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Trumpet('c5 - g4 -')
 * ```
 */
export const Trumpet = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'trumpet', ...pitched(pitch) })

/**
 * A trombone.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Trombone('c3 - g3 -')
 * ```
 */
export const Trombone = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'trombone', ...pitched(pitch) })

/**
 * A French horn: round and mellow.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * FrenchHorn('c4 - g3 -')
 * ```
 */
export const FrenchHorn = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'french-horn', ...pitched(pitch) })

/**
 * A flugelhorn: a softer trumpet.
 *
 * @param pitch - Its notes as text, e.g. `'a2 - - c3'`, or one pitch to play on every 16th. `'a4'` in its usual pattern without it.
 * @returns A part, for a song or for more commands.
 *
 * @example
 * ```ts
 * Flugelhorn('c4 - e4 -')
 * ```
 */
export const Flugelhorn = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'flugelhorn', ...pitched(pitch) })
