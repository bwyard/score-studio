// =============================================================================
// @score/dsl — chain types
// PartDescriptor, ChainMethods, and ChainablePart type definitions.
//
// Kept separate from chain.ts (factory implementation) so consumers can import
// types without pulling in the full createPart() factory and all validators.
// =============================================================================

import type { AudioComponent, EffectDescriptor } from '@score/core'
import type { BackendNode }                       from '@score/core'
import type { PatternInput }                       from '@score/pattern'
import type { ModulationDescriptor }               from './modulation.js'

// ── Supporting types ──────────────────────────────────────────────────────────

/** Context passed to `.apply()` and `.mapNotes()` callbacks. Same inputs → same output. */
export type PatternCtx = {
  readonly bar:   number
  readonly bpm:   number
  readonly steps: number
  readonly seed:  number
}

/** A send routing entry — route to a named effect bus at a given amount. */
export type SendDescriptor = {
  readonly bus:    string
  readonly amount: number
}

/** Sidechain / ducking configuration. */
export type SidechainDescriptor = {
  readonly source:  string | ChainablePart
  readonly amount:  number
  readonly attack:  number
  readonly release: number
  readonly mode:    'duck' | 'reverse'
}

/** A change that only some bars play: bar 0 and every `n`th one after it. */
export type Variation = {
  readonly n: number
  readonly change: (part: PartDescriptor) => PartDescriptor
}

// ── PartDescriptor — pure data shape carrying all chain state ─────────────────

/**
 * Pure data record carrying all chain method state for a single instrument part.
 *
 * The engine reads these `_`-prefixed fields at play time and hydrates them into live audio.
 * Every field is optional except `_type`, `_version`, `instrumentType`, `type`, and `id`.
 *
 * Song authors never construct this directly — use the instrument factories
 * (`Kick`, `Synth`, `Arp`, etc.) which return a {@link ChainablePart} with all methods attached.
 *
 * @see {@link ChainablePart} — adds fluent chain methods on top of this descriptor
 * @see {@link createPart}    — factory that produces a `ChainablePart` from a partial descriptor
 */
export type PartDescriptor = {
  readonly _type:           'ChainablePart'
  readonly _version:        1
  readonly instrumentType:  string
  /** Alias for instrumentType — satisfies AudioComponent.type contract. */
  readonly type:            string
  readonly id:              string
  /** Human-readable label — GUI mixer name, codePatcher correlation. */
  readonly _name?:          string
  /** Per-part stochastic seed. Overrides song-level seed for this part only. */
  readonly _seed?:          number
  /** Model variant — percussion only: '808' | '909' | 'hard' | 'generic' etc. */
  readonly _model?:         string
  // ── Pattern ────────────────────────────────────────────────────────────────
  readonly _pattern?:       PatternInput
  /** How many times faster than written the pattern plays. Every speed command multiplies it. */
  readonly _speed?:         number
  readonly _degrade?:       number
  readonly _humanize?:      number
  readonly _swing?:         number
  readonly _stutter?:       number
  readonly _mask?:          PatternInput
  readonly _stepProb?:      ReadonlyArray<number>
  readonly _applyFn?:       (p: number[], ctx: PatternCtx) => number[]
  readonly _mapNotesFn?:    (notes: (string | number)[], ctx: PatternCtx) => (string | number)[]
  readonly _every?:         ReadonlyArray<Variation>
  readonly _stretch?:       number
  readonly _phase?:         number
  readonly _fromBar?:       number
  readonly _untilBar?:      number
  readonly _fadeInBars?:    number
  readonly _fadeOutBars?:   number
  // ── Pitch / notes ──────────────────────────────────────────────────────────
  readonly _notes?:         ReadonlyArray<string | number>
  readonly _scale?:         { readonly name: string; readonly root: string }
  readonly _pitchOffset?:   number
  readonly _octave?:        number
  readonly _glide?:         number
  readonly _dur?:           number
  // ── Amplitude ──────────────────────────────────────────────────────────────
  readonly _volume?:        number
  readonly _pan?:           number
  readonly _adsr?: {
    readonly attack?:   number
    readonly decay?:    number
    readonly sustain?:  number
    readonly release?:  number
  }
  readonly _sidechain?:     SidechainDescriptor
  // ── Timbre ─────────────────────────────────────────────────────────────────
  /** Bandpass filter centre frequency in Hz (Hz). Used by Snare, Snare909. */
  readonly _tone?:   number
  // ── Tone ───────────────────────────────────────────────────────────────────
  readonly _filter?: { readonly frequency: number; readonly Q?: number }
  readonly _eq?:     { readonly lo: number; readonly mid: number; readonly hi: number }
  // ── Effects chain ──────────────────────────────────────────────────────────
  readonly _effects?:       ReadonlyArray<EffectDescriptor>
  // ── Routing ────────────────────────────────────────────────────────────────
  readonly _sends?:         ReadonlyArray<SendDescriptor>
  readonly _mute?:          boolean
  readonly _solo?:          boolean
  readonly _chokeGroup?:    string
  readonly _layers?:        ReadonlyArray<PartDescriptor>
  // ── Modulations ────────────────────────────────────────────────────────────
  readonly _modulations?:   ReadonlyArray<{
    readonly param:  string
    readonly source: ModulationDescriptor
  }>
  // ── Visual — per-track visual override ─────────────────────────────────────
  // @score/visuals reads this from TrackVisualState and merges over InstrumentVisualMap defaults.
  readonly _visual?: {
    /** CSS hex color override for Monaco arcs, PunchcardGrid, and PerformanceCanvas. */
    readonly color?:   string
    /** Inline glyph kind for the Monaco editor. */
    readonly glyph?:   string
    /** Human-readable label override (defaults to track variable name). */
    readonly label?:   string
    /** Opacity override 0–1. */
    readonly opacity?: number
  }
  // ── Props — for engine backwards compat during transition ──────────────────
  readonly props: Record<string, unknown>
  // ── AudioComponent stubs — satisfied by createPart(), replaced by engine ───
  readonly connect:    (destination: BackendNode) => AudioComponent
  readonly disconnect: () => AudioComponent
  readonly dispose:    () => void
}

// ── ChainMethods<T> — all fluent chain methods, generic over return type ──────
//
// docs/commands.md is generated from the comments below. Run `pnpm generate` after changing them.

/** When a part plays. A pattern is a loop of steps, and each step is a 16th note unless the speed is changed. */
export type RhythmMethods<T> = {
  /**
   * Set the steps. `x` is a hit and `-` a rest. Note names need a space on both sides.
   *
   * @param pattern - Text, a list of steps, or a function `(step, bar, seed) => value`.
   * @example `Kick909().pattern('x--- x--- x--- x-x-')`
   * @example `Bass303().pattern('a2 - - a2 - - c3 -')`
   * @example `Kick909().pattern([1, 0, 0, 0])`
   * @example `HiHat().pattern((step, bar) => bar % 4 === 3 ? 1 : step % 2)`
   */
  readonly pattern:     (pattern: string | PatternInput<string | number> | (string | number)[]) => T
  /**
   * Hit on the steps you name. The first step is 0.
   *
   * @param steps - Step numbers, and optionally `{ of }` for the length of the pattern. 16 without it.
   * @example `Snare().hits(4, 12)`
   * @example `HiHat().hits(0, 3, 6, { of: 7 })`
   */
  readonly hits:        (...steps: (number | { of: number })[]) => T
  /**
   * Spread hits as evenly as possible over a number of steps.
   *
   * @param hits - How many hits.
   * @param steps - How many steps. 16 without it.
   * @example `HiHat().euclidean(5, 8)`
   */
  readonly euclidean:   (hits: number, steps?: number) => T
  /**
   * Move the whole pattern later by a number of steps. Steps that fall off the end come back at the start.
   *
   * @param steps - Steps to move. Negative moves earlier.
   * @example `Snare(2).shift(4)`
   */
  readonly shift:       (steps: number) => T
  /**
   * Start part of the way through the pattern.
   *
   * @param amount - From 0 to 1. `0.5` starts halfway.
   * @example `Kick909(3).phase(0.25)`
   */
  readonly phase:       (amount: number) => T
  /**
   * Swap hits and rests.
   *
   * @example `HiHat(4).invert()`
   */
  readonly invert:      () => T
  /**
   * Only let through the hits that fall on a hit of another pattern. The mask is laid over the bar in 16ths.
   *
   * @param pattern - The mask, as text, a list or a function.
   * @example `HiHat(16).mask('xxxx xxxx xxxx ----')`
   */
  readonly mask:        (pattern: string | PatternInput) => T
  /**
   * Split every hit into several fast ones that fill its step.
   *
   * @param times - Hits for each step, up to 32.
   * @example `Snare(2).stutter(3)`
   */
  readonly stutter:     (times: number) => T
  /**
   * Play the pattern backwards. When every hit has its own note, the notes turn round too.
   *
   * @example `Bass303('a2 - c3 e3').rev()`
   */
  readonly rev:         () => T
  /**
   * Another name for `.rev()`.
   *
   * @example `Bass303('a2 - c3 e3').retrograde()`
   */
  readonly retrograde:  () => T
  /**
   * Play the pattern forwards, then backwards. It gets twice as long.
   *
   * @example `Synth('triangle', 'a3 c4 e4 g4').palindrome()`
   */
  readonly palindrome:  () => T
  /**
   * Change the part in one bar of every `n`: the first bar of the song, and every `n`th after it.
   *
   * The function gets the part, so any command works in it. It can also work on the steps as a list,
   * like the functions of `@score/pattern`. Several `.every()` add up.
   *
   * @param n - Bars from one change to the next.
   * @param change - What to do with the part in those bars.
   * @example `Kick909(4).every(4, p => p.fast(2))`
   * @example `Bass303('a2 - - a2 - - c3 -').every(2, p => p.rev().cutoff(1200))`
   * @example `HiHat(8).every(4, rev)`
   */
  readonly every:       (n: number, change: (it: T & number[]) => PartDescriptor | PatternInput) => T
  /**
   * Change the list of steps with your own function. It runs in every bar.
   *
   * @param change - Gets the steps, and `{ bar, bpm, steps, seed }`. Returns the new steps.
   * @example `Kick909(4).apply((steps, { bar }) => bar % 8 === 7 ? steps.map(() => 1) : steps)`
   */
  readonly apply:       (change: (steps: number[], ctx: PatternCtx) => number[]) => T
}

/** How fast the pattern goes by. Speeds multiply: `.fast(2).fast(2)` is four times as fast. */
export type SpeedMethods<T> = {
  /**
   * Play the pattern faster.
   *
   * @param times - `2` doubles the speed, `1.5` makes triplets.
   * @example `HiHat(8).fast(2)`
   */
  readonly fast:        (times: number) => T
  /**
   * Play the pattern slower. A pattern of one bar then takes `times` bars.
   *
   * @param times - `2` is half the speed.
   * @example `Bass303('a2 - - a2 - - c3 -').slow(2)`
   */
  readonly slow:        (times: number) => T
  /**
   * Set how fast the pattern goes by with one number.
   *
   * @param times - `2` is double speed and `0.5` half. Negative plays backwards.
   * @example `Kick909(4).speed(0.5)`
   */
  readonly speed:       (times: number) => T
  /**
   * Half speed. The same as `.slow(2)`.
   *
   * @example `Snare(4).halfTime()`
   */
  readonly halfTime:    () => T
  /**
   * Double speed. The same as `.fast(2)`.
   *
   * @example `HiHat(8).doubleTime()`
   */
  readonly doubleTime:  () => T
  /**
   * Three hits in the time of two. The same as `.fast(1.5)`.
   *
   * @example `HiHat(8).tripletTime()`
   */
  readonly tripletTime: () => T
  /**
   * Play the pattern a whole number of times in the time of one.
   *
   * @param times - How many times.
   * @example `Kick909(3).repeat(2)`
   */
  readonly repeat:      (times: number) => T
  /**
   * Make the pattern last a number of bars, however many steps it has.
   *
   * @param bars - How long one round takes. Less than 1 also works.
   * @example `HiHat('x-x-x').stretch(1)`
   */
  readonly stretch:     (bars: number) => T
  /**
   * Another name for `.slow()`.
   *
   * @param times - Times slower. 2 without it.
   * @example `Synth('triangle', 'a3 c4 e4 g4').augment(4)`
   */
  readonly augment:     (times?: number) => T
  /**
   * Another name for `.fast()`.
   *
   * @param times - Times faster. 2 without it.
   * @example `Synth('triangle', 'a3 - c4 -').diminish()`
   */
  readonly diminish:    (times?: number) => T
}

/** Chance and feel. The same seed always gives the same result. */
export type FeelMethods<T> = {
  /**
   * Delay every second 16th note.
   *
   * @param amount - From 0, straight, to 1. At `0.67` the 16ths swing like triplets.
   * @example `HiHat(16).swing(0.3)`
   */
  readonly swing:       (amount: number) => T
  /**
   * Play a little early or late, differently on every hit.
   *
   * @param seconds - The furthest a hit can move. `0.01` is loose, `0.03` is sloppy.
   * @example `HiHat(8).humanize(0.01)`
   */
  readonly humanize:    (seconds: number) => T
  /**
   * Leave out hits at random, differently in every bar.
   *
   * @param chance - From 0, keep all, to 1, drop all.
   * @example `HiHat(16).degrade(0.3)`
   */
  readonly degrade:     (chance: number) => T
  /**
   * Give each step its own chance to play.
   *
   * @param chances - One number from 0 to 1 for each step. A short list starts over.
   * @example `HiHat(16).stepProb([1, 0.3, 0.8, 0.3])`
   */
  readonly stepProb:    (chances: number[]) => T
  /**
   * Give this part a seed of its own, so it stays the same when the seed of the song changes.
   *
   * @param seed - A whole number of 0 or more.
   * @example `HiHat(16).degrade(0.3).seed(7)`
   */
  readonly seed:        (seed: number) => T
}

/** When a part comes in and leaves. Bars are counted from 0. */
export type ArrangementMethods<T> = {
  /**
   * Stay silent before a bar.
   *
   * @param bar - The first bar that plays.
   * @example `HiHat(8).fromBar(8)`
   */
  readonly fromBar:     (bar: number) => T
  /**
   * Stay silent from a bar on.
   *
   * @param bar - The first bar that is silent.
   * @example `Kick909(4).untilBar(32)`
   */
  readonly untilBar:    (bar: number) => T
  /**
   * Get louder from silence, starting at bar 0 or at `.fromBar()`.
   *
   * @param bars - How long it takes.
   * @example `Sax('a3').fromBar(4).fadeIn(8)`
   */
  readonly fadeIn:      (bars: number) => T
  /**
   * Get quieter until silent at `.untilBar()`. Needs `.untilBar()`.
   *
   * @param bars - How long it takes.
   * @example `Sax('a3').untilBar(16).fadeOut(4)`
   */
  readonly fadeOut:     (bars: number) => T
  /**
   * Silence this part.
   *
   * @example `Snare(2).mute()`
   */
  readonly mute:        () => T
  /**
   * Silence every part that is not soloed.
   *
   * @example `Bass303('a2').solo()`
   */
  readonly solo:        () => T
}

/** Which notes a part plays. `'a2'` and `'A2'` are the same note. */
export type PitchMethods<T> = {
  /**
   * Play one pitch on every hit.
   *
   * @param pitch - A note name, e.g. `'c3'`, `'f#2'`, `'bb4'`.
   * @example `Synth().note('c3').hits(0, 6, 12)`
   */
  readonly note:        (pitch: string) => T
  /**
   * Take notes in turn, one for each hit. Without a pattern, each note gets a step.
   *
   * @param notes - Note names or frequencies in Hz. `'R'` is a rest.
   * @example `Bass303().notes(['a2', 'c3', 'e3']).hits(0, 3, 6, 10)`
   */
  readonly notes:       (notes: (string | number)[]) => T
  /**
   * Move every note to the nearest one in a scale.
   *
   * @param name - A scale, e.g. `'minor'`, `'dorian'`, `'minor pentatonic'`.
   * @param root - Its first note, without an octave.
   * @example `Synth('triangle', 'a3 b3 c#4 d4').scale('minor', 'a')`
   */
  readonly scale:       (name: string, root: string) => T
  /**
   * Move every note up or down.
   *
   * @param semitones - Semitones. 12 is an octave, negative goes down.
   * @example `Bass303('a2').pitch(-5)`
   */
  readonly pitch:       (semitones: number) => T
  /**
   * Move every note by whole octaves.
   *
   * @param octaves - From -4 to 4.
   * @example `Synth('triangle', 'a3 c4 e4').octave(1)`
   */
  readonly octave:      (octaves: number) => T
  /**
   * Slide from one note to the next.
   *
   * @param seconds - How long a slide takes.
   * @example `Bass303('a2 c3 e3 -').glide(0.08)`
   */
  readonly glide:       (seconds: number) => T
  /**
   * Hold every note for a fixed time, instead of the length of its envelope.
   *
   * @param seconds - How long a note is held.
   * @example `Synth('c3').hits(0, 8).dur(0.6)`
   */
  readonly dur:         (seconds: number) => T
  /**
   * Change the list of notes with your own function. It runs in every bar.
   *
   * @param change - Gets the notes, and `{ bar, bpm, steps, seed }`. Returns the new notes.
   * @example `Synth().notes(['a3', 'c4', 'e4']).mapNotes((notes, { bar }) => bar % 2 ? [...notes].reverse() : notes)`
   */
  readonly mapNotes:    (change: (notes: (string | number)[], ctx: PatternCtx) => (string | number)[]) => T
}

/** Loudness, and how each note starts and ends. */
export type LevelMethods<T> = {
  /**
   * Set how loud the part is.
   *
   * @param level - 0 is silent, 1 is as loud as the instrument is by itself, 2 is the most.
   * @example `HiHat(8).volume(0.4)`
   */
  readonly volume:      (level: number) => T
  /**
   * Place the part between the speakers.
   *
   * @param position - From -1, left, to 1, right.
   * @example `HiHat(8).pan(0.3)`
   */
  readonly pan:         (position: number) => T
  /**
   * Set how long a note takes to reach full level.
   *
   * @param seconds - `0.005` is a sharp start, `0.5` a slow one.
   * @example `Sax('a3').attack(0.8)`
   */
  readonly attack:      (seconds: number) => T
  /**
   * Set how long a note takes to fall from full level to its sustain level.
   *
   * @param seconds - Time in seconds.
   * @example `Synth('c3').decay(0.2)`
   */
  readonly decay:       (seconds: number) => T
  /**
   * Set the level a note stays at while it is held.
   *
   * @param level - From 0 to 1.
   * @example `Synth('c3').sustain(0.4)`
   */
  readonly sustain:     (level: number) => T
  /**
   * Set how long a note takes to fade out after it ends.
   *
   * @param seconds - Time in seconds.
   * @example `Sax('a3').release(2)`
   */
  readonly release:     (seconds: number) => T
  /**
   * Cut off the other parts of a group with every hit, like an open and a closed hi-hat.
   *
   * @param name - Any name. Parts with the same one cut each other off.
   * @example `HihatOpen808().hits(14).chokeGroup('hats')`
   */
  readonly chokeGroup:  (name: string) => T
}

/** Making room for another part. */
export type DuckingMethods<T> = {
  /**
   * Get quieter whenever another part hits, then come back.
   *
   * @param source - The part to follow, or its name.
   * @param opts - `amount` from 0 to 1, `attack` and `release` in seconds. 0.8, 0.001 and 0.3 without them.
   * @example `Bass303('a2').duckWith('kick', { amount: 0.6, release: 0.2 })`
   */
  readonly duckWith:    (source: string | ChainablePart, opts?: { amount?: number; attack?: number; release?: number }) => T
  /**
   * Duck by 0.8 and set only how long coming back takes.
   *
   * @param source - The part to follow, or its name.
   * @param release - Seconds to come back. 0.3 without it.
   * @example `Sax('a3').pumpWith('kick', 0.4)`
   */
  readonly pumpWith:    (source: string | ChainablePart, release?: number) => T
  /**
   * The opposite of ducking: be quiet, and get louder when another part hits.
   *
   * @param source - The part to follow, or its name.
   * @example `Sax('a3').swellWith('snare')`
   */
  readonly swellWith:   (source: string | ChainablePart) => T
  /**
   * Every setting of ducking at once.
   *
   * @param source - The part to follow, or its name.
   * @param opts - The same as `.duckWith()`, and `mode`: `'duck'` or `'reverse'`.
   * @example `Sax('a3').sidechain('kick', { amount: 0.5, mode: 'reverse' })`
   */
  readonly sidechain:   (source: string | ChainablePart, opts?: Partial<Omit<SidechainDescriptor, 'source'>>) => T
}

/** Tone and effects. Effects work in the order they are written. */
export type SoundMethods<T> = {
  /**
   * Take away everything above a frequency.
   *
   * @param frequency - In Hz, from 20 to 20000.
   * @param q - How much to boost the sound just at that frequency, from 0.1 to 30.
   * @example `Synth('c2').filter(600, 2)`
   */
  readonly filter:      (frequency: number, q?: number) => T
  /**
   * Set the main frequency of a snare's noise.
   *
   * @param frequency - In Hz, from 20 to 20000.
   * @example `Snare(2).tone(4000)`
   */
  readonly tone:        (frequency: number) => T
  /**
   * Make lows, mids and highs louder or quieter.
   *
   * @param low - In dB, from -40 to 40.
   * @param mid - In dB, from -40 to 40.
   * @param high - In dB, from -40 to 40.
   * @example `Sax('a3').eq(-6, 0, 2)`
   */
  readonly eq:          (low: number, mid: number, high: number) => T
  /**
   * Overdrive the sound.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `Bass303('a2').distortion(0.4)`
   */
  readonly distortion:  (amount?: number) => T
  /**
   * Add warmth by overdriving softly.
   *
   * @param amount - From 0 to 1.
   * @example `Bass303('a2').saturate(0.4)`
   */
  readonly saturate:    (amount: number) => T
  /**
   * Make the sound rougher by storing it with fewer bits.
   *
   * @param bits - From 1 to 32. 8 is an old sampler.
   * @example `Snare(2).bit(8)`
   */
  readonly bit:         (bits: number) => T
  /**
   * Repeat the sound as an echo.
   *
   * @param time - A note length, `'8n'`, `'8.'` for dotted or `'8t'` for a triplet, or seconds.
   * @param feedback - How much of each echo is repeated again, from 0 to 0.99.
   * @example `Synth('triangle', 'a3 - c4 -').delay('8.', 0.4)`
   * @example `Synth('triangle', 'a3 - c4 -').delay(0.3)`
   */
  readonly delay:       (time: number | string, feedback?: number) => T
  /**
   * Put the sound in a room.
   *
   * @param wet - How much of the room to hear, from 0 to 1.
   * @param opts - More settings of the reverb, e.g. `{ decay: 4 }`.
   * @example `Sax('a3').reverb(0.4)`
   */
  readonly reverb:      (wet: number, opts?: Record<string, unknown>) => T
  /**
   * Thicken the sound with detuned copies.
   *
   * @param depth - From 0 to 1. 0.5 without it.
   * @example `Sax('a3').chorus(0.6)`
   */
  readonly chorus:      (depth?: number) => T
  /**
   * Sweep a comb filter through the sound, like a jet.
   *
   * @param depth - From 0 to 1. 0.5 without it.
   * @example `Sax('a3').flange(0.5)`
   */
  readonly flange:      (depth?: number) => T
  /**
   * Sweep notches through the sound.
   *
   * @param depth - From 0 to 1. 0.5 without it.
   * @param rate - Sweeps a second. 1 without it.
   * @example `Sax('a3').phaser(0.5, 0.3)`
   */
  readonly phaser:      (depth?: number, rate?: number) => T
  /**
   * Make the loud parts quieter.
   *
   * @param threshold - The level in dB above which it works. -24 without it.
   * @param ratio - How strongly. 4 without it.
   * @example `Snare(2).compressor(-20, 4)`
   */
  readonly compressor:  (threshold?: number, ratio?: number) => T
  /**
   * Never let the sound get louder than a level.
   *
   * @param ceiling - In dB. -1 without it.
   * @example `Bass303('a2').limiter(-3)`
   */
  readonly limiter:     (ceiling?: number) => T
  /**
   * Silence the sound while it is quieter than a level.
   *
   * @param threshold - In dB. -40 without it.
   * @param ratio - How strongly. 10 without it.
   * @example `Snare(2).gate(-30)`
   */
  readonly gate:        (threshold?: number, ratio?: number) => T
  /**
   * Widen the sound between the speakers.
   *
   * @param amount - From 0 to 1.
   * @example `Sax('a3').widen(0.8)`
   */
  readonly widen:       (amount: number) => T
  /**
   * Send some of the sound to an effect that parts share.
   *
   * @param bus - The name of the shared effect.
   * @param amount - From 0 to 1. 1 without it.
   * @example `Snare(2).send('room', 0.3)`
   */
  readonly send:        (bus: string, amount?: number) => T
  /**
   * Play other parts along with this one, as one instrument.
   *
   * @param parts - The other parts.
   * @example `Kick909(4).layer(Snare(2).volume(0.5))`
   */
  readonly layer:       (...parts: ChainablePart[]) => T
}

/** Settings that move by themselves. Speeds follow the tempo and count per bar, except where they are in Hz. */
export type MovementMethods<T> = {
  /**
   * Sweep the filter up and down.
   *
   * @param perBar - Sweeps in one bar. `4` is one every beat, `0.25` one every four bars.
   * @param depth - From 0 to 1. 1 without it.
   * @example `Bass303('a2').wobble(4)`
   */
  readonly wobble:      (perBar: number, depth?: number) => T
  /**
   * Move the volume down and up.
   *
   * @param perBar - Times in one bar. `8` is every 8th note.
   * @param depth - From 0 to 1, where it goes down to silence. 0.8 without it.
   * @example `Sax('a3').tremolo(8)`
   */
  readonly tremolo:     (perBar: number, depth?: number) => T
  /**
   * Move the part from left to right and back.
   *
   * @param perBar - Times in one bar.
   * @param depth - From 0 to 1, fully left and right. 0.8 without it.
   * @example `HiHat(16).autopan(0.5)`
   */
  readonly autopan:     (perBar: number, depth?: number) => T
  /**
   * Move the volume slowly, like breathing.
   *
   * @param perBar - Breaths in one bar. 0.5 without it: one every two bars.
   * @example `Sax('a3').breathe()`
   */
  readonly breathe:     (perBar?: number) => T
  /**
   * Bend the pitch up and down quickly, as a singer does. It does not follow the tempo.
   *
   * @param rate - Times a second. 5 sounds natural.
   * @param depth - How far to bend, in Hz. 8 without it.
   * @example `Synth('c4').vibrato(5, 6)`
   */
  readonly vibrato:     (rate: number, depth?: number) => T
  /**
   * Move the volume very quickly, like a flute played with a rolling tongue. It does not follow the tempo.
   *
   * @param rate - Times a second. 12 without it.
   * @example `Synth('c4').flutter()`
   */
  readonly flutter:     (rate?: number) => T
  /**
   * Let the pitch wander a little, as old analogue synths do.
   *
   * @param amount - How much it wanders. 0.3 without it.
   * @example `Synth('c3').drift(0.2)`
   */
  readonly drift:       (amount?: number) => T
  /**
   * Get louder from silence over a number of bars, then stay there.
   *
   * @param bars - How long it takes.
   * @example `Sax('a3').swell(8)`
   */
  readonly swell:       (bars: number) => T
  /**
   * Move any setting with any source of movement.
   *
   * @param param - `'volume'`, `'pan'`, `'pitch'` or `'filter'`.
   * @param source - What moves it: `lfo`, `sine`, `ramp`, `lorenz`, `ou` or `logistic`.
   * @example `Bass303('a2').modulate('filter', lorenz({ speed: 0.02 }))`
   */
  readonly modulate:    (param: string, source: ModulationDescriptor) => T
}

/** Which model an instrument is, and how it looks on screen. */
export type NamingMethods<T> = {
  /**
   * Name the part. The name shows up in messages, and other parts can follow it.
   *
   * @param name - Any text.
   * @example `Kick909(4).name('low kick')`
   */
  readonly name:        (name: string) => T
  /**
   * Choose the model of a drum. `Kick(4).model('909')` is `Kick909(4)`.
   *
   * @param variant - `'808'` or `'909'`.
   * @example `Kick(4).model('909')`
   */
  readonly model:       (variant: string) => T
  /**
   * Open a closed hi-hat. Works on the 808.
   *
   * @example `HiHat(4).model('808').open()`
   */
  readonly open:        () => T
  /**
   * Set everything about how the part looks.
   *
   * @param look - Any of `color`, `glyph`, `label` and `opacity`.
   * @example `Kick909(4).visual({ color: '#ff3366', label: 'boom' })`
   */
  readonly visual:      (look: NonNullable<PartDescriptor['_visual']>) => T
  /**
   * Set the colour of the part.
   *
   * @param hex - A CSS colour, e.g. `'#ff3366'`.
   * @example `Kick909(4).color('#ff3366')`
   */
  readonly color:       (hex: string) => T
  /**
   * Set the symbol of the part.
   *
   * @param kind - The name of a symbol.
   * @example `Kick909(4).glyph('kick')`
   */
  readonly glyph:       (kind: string) => T
  /**
   * Set the text shown for the part.
   *
   * @param text - Any text.
   * @example `Kick909(4).label('boom')`
   */
  readonly label:       (text: string) => T
}

/**
 * All fluent chain methods for a part — generic over `T`, the return type of every method.
 *
 * `ChainablePart` uses `ChainMethods<ChainablePart>`.
 * Sub-types declare `PartDescriptor & ChainMethods<Self> & Extras`
 * so every chain method preserves the sub-type through composition.
 *
 * Thesis: functional composition preserves identity.
 * A `Bass303Part` through `.volume()` is still a `Bass303Part`.
 */
export type ChainMethods<T> =
  & RhythmMethods<T>
  & SpeedMethods<T>
  & FeelMethods<T>
  & ArrangementMethods<T>
  & PitchMethods<T>
  & LevelMethods<T>
  & DuckingMethods<T>
  & SoundMethods<T>
  & MovementMethods<T>
  & NamingMethods<T>

// ── ChainablePart — PartDescriptor + all chain methods ───────────────────────

/**
 * Immutable fluent builder for a single instrument part.
 *
 * Every chain method returns a **new** `ChainablePart` — the original is never mutated.
 * The `_` prefixed fields are data from {@link PartDescriptor}; the named methods
 * are fluent sugar that produce new instances via `createPart`.
 *
 * Declared as an interface (not a type alias) so that TypeScript can resolve the
 * self-referential generic `ChainMethods<ChainablePart>` without a circular type error.
 *
 * @example
 * ```ts
 * const kick = Kick909(4).volume(0.9)
 * const bass = Bass303('a2 - - a2 - - c3 -').cutoff(600).resonance(8)
 * export default Song({ bpm: 128, tracks: [kick, bass] })
 * ```
 *
 * @see {@link PartDescriptor} — the underlying data shape read by the engine
 * @see {@link createPart}    — factory used internally by all chain methods
 */
export interface ChainablePart extends PartDescriptor, ChainMethods<ChainablePart> {}
