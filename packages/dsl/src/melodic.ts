// melodic.ts — Melodic instrument factories for @score/dsl
//
// All factories return ChainablePart via createPart().
// Instrument-specific chain extras (cutoff, ratio, etc.) are added via object
// spread on the base part — each returns a new ChainablePart.
//
// Some names here have no engine voice yet. The resolver reports those by name.

import { ScoreError } from '@score/core'
import { createPart } from './chain.js'
import type { ChainablePart, ChainMethods, PartDescriptor } from './chain.js'
import { fromProps } from './fromProps.js'
import { patternFields } from './shape.js'
import { isPitch, namesIn, readPhrase } from './notation.js'
import { validateCut, validateRes } from './validators.js'
import type {
  SynthDSLProps, SubSynthDSLProps, FMSynthDSLProps,
  SampleProps, ThereminDSLProps, SaxDSLProps, ArpDSLProps,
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
 * General-purpose oscillator synth — oscillator + ADSR envelope + optional filter.
 *
 * @param waveOrNotes - `'sine'`, `'triangle'`, `'square'` or `'saw'`, or right away the notes. `'saw'` without it. Or a props object.
 * @param notes - A pitch such as `'c3'`, or a pattern of notes as text.
 * @returns A `ChainablePart` for `'synth'`.
 *
 * @example
 * ```ts
 * Synth('saw', 'a2 - a2 - g2 - e2 -').filter(700, 2)
 * Synth('a4 c5 e5 -').volume(0.4)
 * ```
 *
 * @see {@link SubSynth} — analogue subtractive voice
 * @see {@link FMSynth} — 2-operator FM voice
 */
export const Synth = (waveOrNotes: string | SynthDSLProps = 'sawtooth', notes?: string): ChainablePart => {
  if (typeof waveOrNotes === 'object') return createPart({ instrumentType: 'synth', ...fromProps(waveOrNotes) })
  const isPlayed = notes === undefined && (isPitch(waveOrNotes) || /[^a-z]/i.test(waveOrNotes))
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
   * Set how many detuned oscillators play together.
   *
   * @param n - 1, 2 or 4. 1 without it.
   * @example `SubSynth('a2').unison(4)`
   */
  readonly unison: (n: 1 | 2 | 4) => SubSynthPart
  /**
   * Set how far apart the oscillators of `.unison()` are tuned.
   *
   * @param cents - Hundredths of a semitone. 8 without it.
   * @example `SubSynth('a2').unison(2).detune(15)`
   */
  readonly detune: (cents: number) => SubSynthPart
}

const makeSubSynth = (base: ChainablePart): SubSynthPart => ({
  ...(base as unknown as SubSynthPart),  // chain methods produce SubSynthPart via wrap threading
  unison: (n) => makeSubSynth(createPart({ ...base, props: { ...base.props, unison: n } }, makeSubSynth)),
  detune: (cents) => makeSubSynth(createPart({ ...base, props: { ...base.props, detune: cents } }, makeSubSynth)),
})

/**
 * Analogue subtractive synth voice — detuned oscillators → resonant LP filter → ADSR VCA.
 * Inspired by the Juno-60 and Minimoog. Excellent for bass lines, leads, and pads.
 *
 * @param pitch - A pitch, e.g. `'C2'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A {@link SubSynthPart} with `.unison()` and `.detune()` extras.
 *
 * @example
 * ```ts
 * // Deep house bass — dual oscillator, filter sweep
 * SubSynth('C2').unison(2).detune(8).filter(600, 1.2).wobble(0.5)
 * ```
 *
 * @see {@link Synth} — simpler oscillator voice
 * @see {@link Bass303} — 303-style acid bass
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
   * @param n - Whole numbers sound like a string or an organ, others like metal. 1.273 without it.
   * @example `FMSynth('a3').ratio(2)`
   */
  readonly ratio: (n: number) => FMSynthPart
  /**
   * Set how bright the sound is.
   *
   * @param n - 0 is a plain sine, 10 is harsh. 3 without it.
   * @example `FMSynth('a3').modIndex(6)`
   */
  readonly modIndex: (n: number) => FMSynthPart
  /**
   * Roughen the sound by feeding it back into itself.
   *
   * @param n - From 0 to 1. 0 without it.
   * @example `FMSynth('a3').feedback(0.3)`
   */
  readonly feedback: (n: number) => FMSynthPart
}

const makeFMSynth = (base: ChainablePart): FMSynthPart => ({
  ...(base as unknown as FMSynthPart),  // chain methods produce FMSynthPart via wrap threading
  ratio: (n) => makeFMSynth(createPart({ ...base, props: { ...base.props, modRatio: n } }, makeFMSynth)),
  modIndex: (n) => makeFMSynth(createPart({ ...base, props: { ...base.props, modIndex: n } }, makeFMSynth)),
  feedback: (n) => makeFMSynth(createPart({ ...base, props: { ...base.props, feedback: n } }, makeFMSynth)),
})

/**
 * 2-operator FM synthesis voice — DX7 Rhodes / metallic leads / electric piano.
 * Carrier and modulator are both sine oscillators.
 *
 * @param pitch - A pitch, e.g. `'A3'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns An {@link FMSynthPart} with `.ratio()`, `.modIndex()`, `.feedback()` extras.
 *
 * @example
 * ```ts
 * // DX7 Rhodes voicing at A3 — classic deep house chord
 * FMSynth('A3').ratio(1.273).modIndex(3).reverb(0.3).volume(0.6)
 * ```
 *
 * @example
 * ```ts
 * // Metallic FM lead — inharmonic ratio, high modulation index
 * FMSynth('C4').ratio(3.5).modIndex(6).delay(0.375, 0.4)
 * ```
 *
 * @see {@link SubSynth} — analogue subtractive alternative
 * @see {@link Synth} — simpler wavetable voice
 */
export const FMSynth = (pitch?: string | FMSynthDSLProps): FMSynthPart =>
  makeFMSynth(
    createPart({
      instrumentType: 'fmsynth',
      ...pitched(pitch),
    }, makeFMSynth),
  )

// ── Bass303 ───────────────────────────────────────────────────────────────────

/**
 * Extended ChainablePart with Bass303-specific chain methods.
 * Declared as interface so TypeScript resolves the self-referential ChainMethods<Bass303Part>.
 */
export interface Bass303Part extends PartDescriptor, ChainMethods<Bass303Part> {
  /**
   * Set where the filter starts to take away highs.
   *
   * @param freq - In Hz. 400 without it.
   * @example `Bass303('a2 - - a2').cutoff(800)`
   */
  readonly cutoff: (freq: number) => Bass303Part
  /**
   * Set cutoff and resonance together.
   *
   * @param freq - The cutoff in Hz.
   * @param q - The resonance, from 0 to 30.
   * @example `Bass303('a2 - - a2').filter(800, 15)`
   */
  readonly filter: (freq: number, q?: number) => Bass303Part
  /**
   * Set how much the filter squeals at its cutoff.
   *
   * @param q - From 0 to 30. 12 without it.
   * @example `Bass303('a2 - - a2').resonance(18)`
   */
  readonly resonance: (q: number) => Bass303Part
  /**
   * Play some steps louder, with the filter further open.
   *
   * @param steps - Which 16ths of the bar, counted from 0.
   * @example `Bass303('a2 - - a2 - - c3 -').accent([0, 12])`
   */
  readonly accent: (steps: number[]) => Bass303Part
  /**
   * Slide into the notes on some steps, without starting the envelopes again.
   *
   * @param steps - Which 16ths of the bar, counted from 0.
   * @example `Bass303('a2 - - a2 - - c3 -').slide([12])`
   */
  readonly slide: (steps: number[]) => Bass303Part
}

const makeBass303 = (base: ChainablePart): Bass303Part => ({
  ...(base as unknown as Bass303Part),  // chain methods produce Bass303Part via wrap threading
  // Override ChainablePart.filter() to map freq→cutoff and q→resonance in props
  // so it stays consistent with .cutoff()/.resonance() when authors use the generic method.
  filter: (freq, q) => makeBass303(createPart({ ...base, props: { ...base.props, cutoff: freq, ...(q !== undefined ? { resonance: q } : {}) } }, makeBass303)),
  cutoff: (freq) => makeBass303(createPart({ ...base, props: { ...base.props, cutoff: freq } }, makeBass303)),
  resonance: (q) => makeBass303(createPart({ ...base, props: { ...base.props, resonance: q } }, makeBass303)),
  cut: (hz) => makeBass303(createPart({ ...base, props: { ...base.props, cutoff: validateCut(hz) } }, makeBass303)),
  res: (amount) => makeBass303(createPart({ ...base, props: { ...base.props, resonance: validateRes(amount) } }, makeBass303)),
  accent: (steps) => makeBass303(createPart({ ...base, props: { ...base.props, accentSteps: steps } }, makeBass303)),
  slide: (steps) => makeBass303(createPart({ ...base, props: { ...base.props, slideSteps: steps } }, makeBass303)),
})

/**
 * Roland TB-303-style acid bass — sawtooth/square oscillator + resonant filter with envelope.
 * The defining voice of acid house, acid techno, and trance. Glide and accent are essential.
 *
 * @param pitch - A pitch, e.g. `'C2'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A {@link Bass303Part} with `.cutoff()`, `.resonance()`, `.accent()`, `.slide()` extras.
 *
 * @example
 * ```ts
 * // Classic acid bassline — open filter + resonance + accent on downbeats
 * Bass303('C2').cutoff(600).resonance(2.0).accent([0, 4, 8]).wobble(0.5)
 * ```
 *
 * @example
 * ```ts
 * // Slide phrase across a scale
 * Bass303('C2').notes(['C2','D2','F2','G2']).slide([1,3]).cutoff(500).resonance(1.5)
 * ```
 *
 * @see {@link SubSynth} — broader analogue voice
 */
export const Bass303 = (pitch?: string): Bass303Part =>
  makeBass303(
    createPart({
      instrumentType: 'bass-303',
      ...pitched(pitch),
    }, makeBass303),
  )

const namesOf = (text: string): string[] => {
  const names = [...namesIn(readPhrase(text))]
  if (names.length > 0) return names
  const fix = "Write its notes first, then what it plays, e.g. arp('c4 e4 g4').play('x*8')."
  throw ScoreError(`arp — there are no notes in "${text}". ${fix}`, { received: text, fix, docs: '' })
}

// ── Arp ───────────────────────────────────────────────────────────────────────

/**
 * Arpeggiator — cycles through `notes` in sequence, up/down/pingpong/random.
 * Each step triggers a note from the sequence at the current synth voice.
 *
 * @param notes - Ordered note names or MIDI pitch numbers to arpeggiate, e.g. `['C3','E3','G3']`.
 * @returns A `ChainablePart` for `'arp'`.
 *
 * @example
 * ```ts
 * // Classic trance arp — up mode, triangle wave
 * Arp(['C4','E4','G4','B4']).euclidean(8, 16).volume(0.5).delay(0.375, 0.3)
 * ```
 *
 * @see {@link Synth} — underlying oscillator voice
 * @see {@link Bass303} — monophonic acid bassline alternative
 */
export const Arp = (notes: string | (string | number)[] | ArpDSLProps): ChainablePart => {
  const chord = typeof notes === 'string' ? namesOf(notes) : notes
  return createPart({
    instrumentType: 'arp',
    ...(Array.isArray(chord) ? { props: { notes: chord }, _notes: chord } : fromProps(chord)),
  })
}

// ── Sample ────────────────────────────────────────────────────────────────────

/**
 * Sample playback — load and trigger an audio file on each pattern hit.
 *
 * @param path - Absolute or relative path to the audio file (WAV, AIFF, FLAC, MP3, OGG).
 * @returns A `ChainablePart` for `'sample'`.
 *
 * @example
 * ```ts
 * // One-shot clap on beats 2 and 4
 * Sample('./samples/clap.wav').hits(4, 12).volume(0.7)
 * ```
 *
 * @see {@link Arp} — pitched sequence without sample files
 */
export const Sample = (path: string | SampleProps): ChainablePart =>
  createPart({
    instrumentType: 'sample',
    ...(typeof path === 'string' ? { props: { path } } : fromProps(path)),
  })

// ── Theremin ──────────────────────────────────────────────────────────────────

/**
 * Theremin — continuous pitch/volume control, sine oscillator with LFO vibrato.
 * Plays continuously; use `.note()` to set pitch and `.volume()` for amplitude.
 *
 * @param pitch - A pitch, e.g. `'A4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'theremin'`.
 *
 * @example
 * ```ts
 * Theremin('A4').vibrato(5, 8).volume(0.4)
 * ```
 */
export const Theremin = (pitch?: string | ThereminDSLProps): ChainablePart =>
  createPart({
    instrumentType: 'theremin',
    ...pitched(pitch),
  })

// ── Sax ───────────────────────────────────────────────────────────────────────

/**
 * Saxophone — sawtooth oscillator through bandpass filter with ADSR envelope.
 * Breathy, reedy character. Use for jazz, house, or melodic leads.
 *
 * @param pitch - A pitch, e.g. `'A4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'sax'`.
 *
 * @example
 * ```ts
 * Sax('A4').notes(['A4','B4','C5','D5']).dur(0.35)
 * ```
 */
export const Sax = (pitch?: string | SaxDSLProps): ChainablePart =>
  createPart({
    instrumentType: 'sax',
    ...pitched(pitch),
  })

// ── Keys, strings and brass ───────────────────────────────────────────────────

/**
 * Soft pad voice — long attack, sustained, gentle filter.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'pad'`.
 *
 * @example `Pad('a3').fadeIn(8)`
 */
export const Pad = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'pad', ...pitched(pitch) })

/**
 * Plucked string envelope — fast attack, fast decay.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'pluck'`.
 *
 * @example `Pluck('a3 - c4 - e4 - c4 -').delay('8.', 0.4)`
 */
export const Pluck = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'pluck', ...pitched(pitch) })

/**
 * Short stab voice — percussive attack, no sustain. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'stab'`.
 *
 * @example `Stab('a3').hits(2, 10)`
 */
export const Stab = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'stab', ...pitched(pitch) })

/**
 * Fender Rhodes electric piano — FM voice with tine character.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'rhodes'`.
 *
 * @example `Rhodes('a3 - - c4 - - e4 -')`
 */
export const Rhodes = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'rhodes', ...pitched(pitch) })

/**
 * Wurlitzer electric piano — reedy, slightly overdriven. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'wurlitzer'`.
 *
 * @example `Wurlitzer('a3 - - c4')`
 */
export const Wurlitzer = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'wurlitzer', ...pitched(pitch) })

/**
 * Hammond B3-style tonewheel organ. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'hammond'`.
 *
 * @example `Hammond('a3 - c4 -')`
 */
export const Hammond = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'hammond', ...pitched(pitch) })

/**
 * Hohner Clavinet — percussive clavichord, used in funk. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'clavinet'`.
 *
 * @example `Clavinet('a2 - a2 c3')`
 */
export const Clavinet = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'clavinet', ...pitched(pitch) })

/**
 * DX7-style FM lead — bright, cutting, metallic. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'dx7-lead'`.
 *
 * @example `DX7Lead('a4 - c5 -')`
 */
export const DX7Lead = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'dx7-lead', ...pitched(pitch) })

/**
 * Wavetable synth — cycles through waveform tables. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'wavetable'`.
 *
 * @example `WavetableSynth('a3 - c4 -')`
 */
export const WavetableSynth = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'wavetable', ...pitched(pitch) })

/**
 * Supersaw — 7 detuned sawtooth oscillators (trance, big room, synthwave).
 * JP-8080-style unison stack: 1 centre osc + 3 symmetric pairs.
 *
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'supersaw'`.
 *
 * @example
 * ```ts
 * SuperSaw('C4').notes(['C4','E4','G4']).reverb(0.4).volume(0.6)
 * ```
 */
export const SuperSaw = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'supersaw', ...pitched(pitch) })

/**
 * Wobble bass — resonant sawtooth with an internal LFO sweeping the filter cutoff.
 * Canonical dubstep/brostep voice. Sync `lfoRateHz` to BPM: `bpm / 60 * noteValue`.
 *
 * @param pitch - A pitch, e.g. `'A1'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'wobble'`.
 *
 * @example
 * ```ts
 * // 140 BPM quarter-note wobble (2.33 Hz LFO)
 * WobbleBass('A1').notes(['A1','C2','D2']).volume(0.8)
 * ```
 */
export const WobbleBass = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'wobble', ...pitched(pitch) })

/**
 * Karplus-Strong plucked string synthesis. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'C4'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'karplus'`.
 *
 * @example `KarplusSynth('a3 - c4 -')`
 */
export const KarplusSynth = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'karplus', ...pitched(pitch) })

/**
 * Electric guitar — Karplus-Strong with pick model. Planned: a song that uses it does not play yet.
 * @param pitch - A pitch, e.g. `'E2'`, or a pattern of notes as text, e.g. `'a2 - - c3'`.
 * @returns A `ChainablePart` for `'guitar'`.
 *
 * @example `Guitar('e3 - g3 -')`
 */
export const Guitar = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'guitar', ...pitched(pitch) })

/**
 * Acoustic guitar — Karplus with body resonance. Planned: a song that uses it does not play yet.
 *
 * @param pitch - A pitch such as `'c3'`, or a pattern of notes as text.
 *
 * @example `AcousticGuitar('e3 - g3 -')`
 */
export const AcousticGuitar = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'acoustic-guitar', ...pitched(pitch) })

/**
 * Bass guitar — Karplus with low-frequency body. Planned: a song that uses it does not play yet.
 *
 * @param pitch - A pitch such as `'c3'`, or a pattern of notes as text.
 *
 * @example `BassGuitar('e2 - - e2')`
 */
export const BassGuitar = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'bass-guitar', ...pitched(pitch) })

/**
 * Trumpet — bright brass with mute options. Planned: a song that uses it does not play yet.
 *
 * @param pitch - A pitch such as `'c3'`, or a pattern of notes as text.
 *
 * @example `Trumpet('c5 - g4 -')`
 */
export const Trumpet = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'trumpet', ...pitched(pitch) })

/**
 * Trombone — warm, sliding brass. Planned: a song that uses it does not play yet.
 *
 * @param pitch - A pitch such as `'c3'`, or a pattern of notes as text.
 *
 * @example `Trombone('c3 - g3 -')`
 */
export const Trombone = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'trombone', ...pitched(pitch) })

/**
 * French horn — rich, mellow brass. Planned: a song that uses it does not play yet.
 *
 * @param pitch - A pitch such as `'c3'`, or a pattern of notes as text.
 *
 * @example `FrenchHorn('c4 - g3 -')`
 */
export const FrenchHorn = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'french-horn', ...pitched(pitch) })

/**
 * Flugelhorn — darker, softer trumpet variant. Planned: a song that uses it does not play yet.
 *
 * @param pitch - A pitch such as `'c3'`, or a pattern of notes as text.
 *
 * @example `Flugelhorn('c4 - e4 -')`
 */
export const Flugelhorn = (pitch?: string): ChainablePart =>
  createPart({ instrumentType: 'flugelhorn', ...pitched(pitch) })
