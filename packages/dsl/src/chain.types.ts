// =============================================================================
// @score/dsl — chain types
// PartDescriptor, ChainMethods, and ChainablePart type definitions.
//
// Kept separate from chain.ts (factory implementation) so consumers can import
// types without pulling in the full createPart() factory and all validators.
// =============================================================================

import type { Movable, NoteSetting, Values } from './setting.js'
import type { AudioComponent, EffectDescriptor } from '@score/core'
import type { BackendNode }                       from '@score/core'
import type { PatternInput }                       from '@score/pattern'
import type { ModulationDescriptor }               from './modulation.js'
import type { MovingSetting }                      from './validators.js'
import type { Phrase }                             from './notation.js'

// ── Supporting types ──────────────────────────────────────────────────────────

/** Context passed to `.apply()` and `.mapNotes()` callbacks. Same inputs → same output. */
export type PatternCtx = {
  readonly bar:   number
  readonly bpm:   number
  readonly steps: number
  readonly seed:  number
}

/** Some of the sound of a part, for a bus. */
export type SendDescriptor = {
  readonly bus:    string | ChainablePart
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

/** Which bars a change is for: the first or the last of every `n`, or any bar with some chance. */
export type Bars =
  | { readonly n: number; readonly last?: boolean }
  | { readonly chance: number }

/** A change that only some bars play. */
export type Variation = {
  readonly bars: Bars
  readonly change: (part: PartDescriptor) => PartDescriptor
}

/** A setting with one value for each bar. After the last one the first comes again. */
export type Turns = {
  readonly values: ReadonlyArray<string | number>
  /** What one value changes. */
  readonly fields: (part: PartDescriptor, value: unknown) => Partial<PartDescriptor>
}

/** A setting with a value for each piece of the bar. A note takes the one where it is written, and keeps it. */
export type PerNote = {
  readonly phrase: Phrase
  /** What one value changes. */
  readonly fields: (part: PartDescriptor, value: unknown) => Partial<PartDescriptor>
}

/** A change that plays in one of `n` pieces of the bar, and in the next piece in the next bar. */
export type Chunk = {
  readonly n: number
  readonly change: Variation['change']
}

/** A change for `.every()` and the like: a function of the part, or of its steps. */
export type Change<T> = (it: T & number[]) => PartDescriptor | PatternInput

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
  /** What the engine calls the instrument, e.g. `'kick808'`. */
  readonly instrumentType:  string
  /** Alias for instrumentType — satisfies AudioComponent.type contract. */
  readonly type:            string
  /** What tells the part apart from others while the song changes. A new one without it. */
  readonly id:              string
  /** Human-readable label — GUI mixer name, codePatcher correlation. */
  readonly _name?:          string
  /** Per-part stochastic seed. Overrides song-level seed for this part only. */
  readonly _seed?:          number
  /** Model variant — percussion only: '808' | '909' | 'hard' | 'generic' etc. */
  readonly _model?:         string
  // ── Pattern ────────────────────────────────────────────────────────────────
  /** A list or function of 16ths, or a phrase when it was written as text. */
  readonly _pattern?:       PatternInput | Phrase
  /** How many times faster than written the pattern plays. Every speed command multiplies it. */
  readonly _speed?:         number
  readonly _degrade?:       number
  readonly _humanize?:      number
  readonly _swing?:         number
  readonly _stutter?:       number
  readonly _mask?:          PatternInput
  /** Milliseconds later than written. Negative is earlier. */
  readonly _nudge?:         number
  readonly _stepProb?:      ReadonlyArray<number>
  readonly _applyFn?:       (p: number[], ctx: PatternCtx) => number[]
  readonly _mapNotesFn?:    (notes: (string | number)[], ctx: PatternCtx) => (string | number)[]
  readonly _every?:         ReadonlyArray<Variation>
  /** Settings with a value for each bar, by their command. */
  readonly _turns?:         Readonly<Record<string, Turns>>
  /** Settings of the instrument with a value for each piece of the bar, by their command. */
  readonly _perNote?:       Readonly<Record<string, PerNote>>
  readonly _chunks?:        ReadonlyArray<Chunk>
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
  /** Settings written as text, with a value for each piece of the bar. */
  readonly _values?:        Readonly<Partial<Record<NoteSetting, Phrase>>>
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
  readonly _filter?: { readonly frequency?: number; readonly Q?: number }
  // ── Effects chain ──────────────────────────────────────────────────────────
  readonly _effects?:       ReadonlyArray<EffectDescriptor>
  // ── Routing ────────────────────────────────────────────────────────────────
  readonly _sends?:         ReadonlyArray<SendDescriptor>
  /** The bus it plays into, instead of the output. */
  readonly _out?:           string | ChainablePart
  /** On a bus: the tracks that play into it. */
  readonly _members?:       ReadonlyArray<string | PartDescriptor>
  readonly _mute?:          boolean
  readonly _solo?:          boolean
  readonly _chokeGroup?:    string
  /** Set on a copy that `.layer()` made: it has what it plays, also when that is what its instrument plays by itself. */
  readonly _isCopy?:        boolean
  /** On a layer that only some bars have: which change adds it. */
  readonly _origin?:        string
  /** Parts that play along, as one instrument with this one. */
  readonly _layers?:        ReadonlyArray<PartDescriptor>
  // ── Modulations ────────────────────────────────────────────────────────────
  readonly _modulations?:   ReadonlyArray<{
    readonly param:  MovingSetting
    readonly source: ModulationDescriptor
    /** Set on one that only the layers of this part take. */
    readonly isForLayers?: boolean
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
  /** The options of the instrument, e.g. `{ decay: 0.5 }`. None without it. */
  readonly props: Record<string, unknown>
  /** The same part with some fields replaced, and its commands working on those. */
  readonly _as?: (fields: Partial<PartDescriptor>) => PartDescriptor
  // ── AudioComponent stubs — satisfied by createPart(), replaced by engine ───
  readonly connect:    (destination: BackendNode) => AudioComponent
  readonly disconnect: () => AudioComponent
  readonly dispose:    () => void
}

// ── ChainMethods<T> — all fluent chain methods, generic over return type ──────
//
// docs/commands.md is generated from the comments below. Run `pnpm generate` after changing them.

/** The commands you type most, with short names. They do the same as the long ones further down. */
export type ShortMethods<T> = {
  /**
   * Set what the part plays. Text fills one bar, however many steps it has.
   *
   * @param what - Text, how many hits to spread evenly (a whole number of 0 or more), a list of 16ths, or a function `(step, bar, seed) => value`.
   * @example `kick().play('x x x [x x]')`
   * @example `bass().play('a2 ~ c3 [a2 e3]')`
   * @example `arp('a3 ~ e4').play('x*8')`
   * @example `hat().play((step, bar) => bar % 4 === 3 ? 1 : step % 2)`
   */
  readonly play:        (what: string | number | PatternInput<string | number> | (string | number)[]) => T
  /**
   * Set how loud it is. Text gives every note the level of its place in the bar.
   *
   * @param level - From 0, which is silent, to 2. 1 is full level. Without this command it plays at its usual volume, which is often far below 1: a `hat` has 0.25. Or text such as `'.8 .3'`, or a movement such as `lfo(1)`.
   * @example `hat('x*8').vol(0.3)`
   * @example `hat('x*16').vol('.8 .3 .5 .3')`
   */
  readonly vol:         (level: Movable) => T
  /**
   * Set how hard notes are played, on top of the volume. On `fm`, `fm6` and `lead` a soft note is also less bright, unless
   * they have `.touch(0)`.
   *
   * @param level - From 0 to 2. 1 changes nothing. Or text, as for `.vol()`. A movement does not work here.
   * @example `hat('x*8').vol(0.5).vel('[1 .6]*4')`
   */
  readonly vel:         (level: Values) => T
  /**
   * Set the cutoff: how much of the highs the filter lets through. The resonance stays as it is.
   *
   * @param hz - Low is dark, high is open. From 20 to 20000. Or text such as `'400 900'`, or a movement such as `lfo(1)`.
   * @example `bass('a2*8').cut(500)`
   * @example `bass('a2*8').cut('<400 900> 1500')`
   * @example `bass('a2*8').cut(500).cut(lfo(1))`
   */
  readonly cut:         (hz: Movable) => T
  /**
   * Set the resonance: how much the filter sings at its cutoff.
   *
   * @param amount - From 0.1 to 30. Or text: `'5 20'` has one for each half of the bar, and `'<5 20>'` one for each bar. Where the filter is on the whole track, as on drums, `fm` and `sample`, a bar has one resonance. Or a movement such as `lfo(1)`, which takes it down from there and back.
   * @example `bass('a2*8').cut(500).res(15)`
   */
  readonly res:         (amount: Movable) => T
  /**
   * Move the notes by octaves.
   *
   * @param octaves - Whole octaves, from -4 to 4. Negative goes down.
   * @example `synth('a2 c3 e3 g3').oct(1)`
   */
  readonly oct:         (octaves: number) => T
  /**
   * Add echoes.
   *
   * @param time - Note length such as `'8'` or `'8.'` (dotted), or seconds, from 0 to 10. More than 5 sounds the same. A dotted 8th without it.
   * @param feedback - How much of each echo comes back, from 0 to 0.99. More than 0.95 sounds the same. 0.4 without it.
   * @example `synth('a4 ~ ~ ~').echo('8.', 0.5)`
   */
  readonly echo:        (time?: number | string, feedback?: number) => T
  /**
   * Overdrive the sound.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `kick('x*4').crunch(0.4)`
   */
  readonly crunch:      (amount?: number) => T
  /**
   * Make the sound rough by keeping fewer digits of it.
   *
   * @param bits - A whole number from 1 to 32. 16 is clean, 4 is harsh. 8 without it.
   * @example `hat('x*8').crush(6)`
   */
  readonly crush:       (bits?: number) => T
  /**
   * Put the sound in a small room.
   *
   * @param amount - How much of the room to hear, from 0 to 1. 0.3 without it, or all of it on a bus that tracks send to.
   * @example `snare(2).room(0.4)`
   */
  readonly room:        (amount?: number) => T
  /**
   * Put the sound in a large hall.
   *
   * @param amount - How much of the hall to hear, from 0 to 1. 0.3 without it, or all of it on a bus that tracks send to.
   * @example `sax('a3').hall(0.4)`
   */
  readonly hall:        (amount?: number) => T
  /**
   * More body and less of the highs.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `synth('c3').warm()`
   */
  readonly warm:        (amount?: number) => T
  /**
   * Less body.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `synth('c3').thin()`
   */
  readonly thin:        (amount?: number) => T
  /**
   * More highs.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `hat(8).bright()`
   */
  readonly bright:      (amount?: number) => T
  /**
   * Make every hit stand out, by holding down what comes after its front.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `snare(2).punch()`
   */
  readonly punch:       (amount?: number) => T
  /**
   * Even out loud and quiet notes.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `bass('a2*8').smooth()`
   */
  readonly smooth:      (amount?: number) => T
  /**
   * Take only the peaks down, gently.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `snare(2).soft()`
   */
  readonly soft:        (amount?: number) => T
  /**
   * Spread the sound over left and right.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `synth('a3').wide(0.7)`
   */
  readonly wide:        (amount?: number) => T
  /**
   * Get out of the way whenever another track hits.
   *
   * @param source - The track to follow, or its name.
   * @param amount - From 0 to 1, where 1 is down to silence. 0.8 without it.
   * @example
   * ```js
   * kick('x*4')
   * bass('a2*8').duck('kick')
   * ```
   */
  readonly duck:        (source: string | ChainablePart | ((...args: never[]) => unknown), amount?: number) => T
  /**
   * Play ahead of the beat, for drive.
   *
   * Drummers who play pushed or laid back move by up to about 50 ms.
   *
   * @param ms - Milliseconds, from 0 to 100. 20 without it.
   * @example
   * ```js
   * kick('x*4')
   * hat('x*8').push(10)
   * ```
   */
  readonly push:        (ms?: number) => T
  /**
   * Play behind the beat, for a laid-back feel.
   *
   * @param ms - Milliseconds, from 0 to 100. 20 without it.
   * @example `snare('~ x ~ x').lay(15)`
   */
  readonly lay:         (ms?: number) => T
  /**
   * Put a sound of your own on the part.
   *
   * @param change - Commands without an instrument in a live song, e.g. `dark = cut(400).res(5)`, or any function that changes a part.
   * @example `bass('a2*8').use(it => it.cut(400).res(5))`
   */
  readonly use:         (change: (it: T) => PartDescriptor) => T
  /**
   * Set options of the instrument: the ones in its table. Each of them is also a command, which the table names.
   *
   * @param options - Names and values. These commands work as names too: `vol`, `vel`, `cut`, `res`, `pan`, `dur`, `glide`, `pitch`, `oct`, `octave`, `swing`, `humanize`, `degrade`, `attack`, `decay`, `sustain` and `release`. A value can be text: `'1000 5000'` has one for each half of the bar, and `'<1000 5000>'` one for each bar.
   * @example `bass('a2*8').set({ wave: 'square', envDepth: 5000 })`
   * @example `fm('a2*4').set({ modIndex: '1 4 8 2' })`
   */
  readonly set:         (...options: ReadonlyArray<Readonly<Record<string, unknown>>>) => T
}

/** When a part plays. Text fills one bar. In a list, each step is a 16th note unless the speed is changed. */
export type RhythmMethods<T> = {
  /**
   * Set the steps.
   *
   * @param pattern - Text that fills one bar, a list of 16ths, or a function `(step, bar, seed) => value`.
   * @example `kick909().pattern('x--- x--- x--- x-x-')`
   * @example `bass().pattern('a2 - - a2 - - c3 -')`
   * @example `kick909().pattern([1, 0, 0, 0])`
   * @example `hat().pattern((step, bar) => bar % 4 === 3 ? 1 : step % 2)`
   */
  readonly pattern:     (pattern: string | PatternInput<string | number> | (string | number)[]) => T
  /**
   * Hit on the steps you name. The first step is 0.
   *
   * @param steps - Step numbers, and optionally `{ of }` for the length of the pattern. 16 without it.
   * @example `snare().hits(4, 12, 15)`
   * @example `hat().hits(0, 3, 6, { of: 7 })`
   */
  readonly hits:        (...steps: (number | { of: number })[]) => T
  /**
   * Spread hits as evenly as possible over a number of steps.
   *
   * @param hits - How many hits: a whole number of 0 or more.
   * @param steps - How many steps: a whole number from 1 to 128. 16 without it.
   * @example `hat().euclidean(5, 8)`
   */
  readonly euclidean:   (hits: number, steps?: number) => T
  /**
   * Move the whole pattern later by a number of 16ths. Steps that fall off the end come back at the start.
   *
   * @param steps - A whole number of 16ths to move. Negative moves earlier.
   * @example `snare(2).shift(4)`
   */
  readonly shift:       (steps: number) => T
  /**
   * Start part of the way through the pattern.
   *
   * @param amount - From -1 to 1. `0.5` starts halfway, and `-0.25` a quarter before the end.
   * @example `kick909(3).phase(0.25)`
   */
  readonly phase:       (amount: number) => T
  /**
   * Swap hits and rests. In text, every 16th where nothing starts becomes a hit.
   *
   * @example `hat(4).invert()`
   */
  readonly invert:      () => T
  /**
   * Only let through the hits that fall on a hit of another pattern. In a list, each step is a 16th. In text, `x` lets
   * hits through for as long as it lasts, so `'x ~'` is the first half of the bar and `'<x ~>'` every other bar.
   *
   * @param pattern - The mask, as text, a list or a function.
   * @example `hat(16).mask('xxxx xxxx xxxx ----')`
   */
  readonly mask:        (pattern: string | PatternInput) => T
  /**
   * Split every hit into several fast ones that fill its step.
   *
   * @param times - Hits for each step: a whole number from 0 to 32.
   * @example `snare(2).stutter(3)`
   */
  readonly stutter:     (times: number) => T
  /**
   * Play the pattern backwards. When every hit has its own note, the notes turn round too.
   *
   * @example `bass('a2 - c3 e3').rev()`
   */
  readonly rev:         () => T
  /**
   * Another name for `.rev()`.
   *
   * @example `bass('a2 - c3 e3').retrograde()`
   */
  readonly retrograde:  () => T
  /**
   * Play the pattern forwards, then backwards. It gets twice as long.
   *
   * @example `tri('a3 c4 e4 g4').palindrome()`
   */
  readonly palindrome:  () => T
  /**
   * Change the part in one bar of every `n`: the first bar of the song, and every `n`th after it.
   *
   * The function gets the part, so any command works in it. It can also work on the steps as a list,
   * like the functions of `@score/pattern`, but text then loses its chords, held notes and `?`. Several `.every()` add up.
   *
   * @param n - Bars from one change to the next: a whole number of 1 or more.
   * @param change - What to do with the part in those bars.
   * @example `kick909(4).every(4, p => p.fast(2))`
   * @example `bass('a2 - - a2 - - c3 -').every(2, p => p.rev().cutoff(1200))`
   * @example `hat(8).every(4, rev)`
   */
  readonly every:       (n: number, change: Change<T>) => T
  /**
   * Change the part in the last bar of every `n`, to lead into the next ones. Otherwise the same as `.every()`.
   *
   * @param n - Bars from one fill to the next: a whole number of 1 or more.
   * @param change - What to do with the part in those bars.
   * @example `snare('- x - x').fill(4, p => p.fast(2))`
   */
  readonly fill:        (n: number, change: Change<T>) => T
  /**
   * Change the part in about three of four bars, picked at random. The seed decides which.
   *
   * @param change - What to do with the part in those bars.
   * @example `hat('x*8').often(p => p.fast(2))`
   */
  readonly often:       (change: Change<T>) => T
  /**
   * Change the part in about half of the bars.
   *
   * @param change - What to do with the part in those bars.
   * @example `synth('a4 c5 e5').sometimes(rev)`
   */
  readonly sometimes:   (change: Change<T>) => T
  /**
   * Change the part in about one of four bars.
   *
   * @param change - What to do with the part in those bars.
   * @example `kick('x*4').rarely(p => p.stutter(2))`
   */
  readonly rarely:      (change: Change<T>) => T
  /**
   * Change one piece of the bar: the first in the first bar, the next in the bar after it, and so on, round and round.
   *
   * It changes the notes and every setting of the instrument. Where the filter is on the whole track, as on drums, `fm`
   * and `sample`, `.cut()` in it needs one on the part itself as well, and `.res()` does nothing. Effects belong to the
   * whole bar, so they do nothing here.
   *
   * @param pieces - How many pieces the bar has: a whole number of 1 or more.
   * @param change - What to do with the part in that piece.
   * @example `hat('x*8').chunk(4, p => p.fast(2))`
   * @example `synth('a3 c4 e4 g4').chunk(4, p => p.octave(1))`
   */
  readonly chunk:       (pieces: number, change: Change<T>) => T
  /**
   * Change the list of steps with your own function. It runs in every bar.
   *
   * A list has no chords, held notes or `?`, so text loses them in the bars the function changes.
   *
   * @param change - Gets the steps, and `{ bar, bpm, steps, seed }`. Returns the new steps.
   * @example `kick909(4).apply((steps, { bar }) => bar % 8 === 7 ? steps.map(() => 1) : steps)`
   */
  readonly apply:       (change: (steps: number[], ctx: PatternCtx) => number[]) => T
}

/** How fast the pattern goes by. Speeds multiply: `.fast(2).fast(2)` is four times as fast. */
export type SpeedMethods<T> = {
  /**
   * Play the pattern faster.
   *
   * @param times - From 1/64 to 64. `2` doubles the speed, `1.5` makes triplets.
   * @example `hat(8).fast(2)`
   */
  readonly fast:        (times: number) => T
  /**
   * Play the pattern slower. A pattern of one bar then takes `times` bars.
   *
   * @param times - From 1/64 to 64. `2` is half the speed.
   * @example `bass('a2 - - a2 - - c3 -').slow(2)`
   */
  readonly slow:        (times: number) => T
  /**
   * Set how fast the pattern goes by with one number.
   *
   * @param times - From -64 to 64, but not closer to 0 than 1/64. `2` is double speed and `0.5` half. Negative plays backwards.
   * @example `kick909(4).speed(0.5)`
   */
  readonly speed:       (times: number) => T
  /**
   * Half speed. The same as `.slow(2)`.
   *
   * @example `snare(4).halfTime()`
   */
  readonly halfTime:    () => T
  /**
   * Double speed. The same as `.fast(2)`.
   *
   * @example `hat(8).doubleTime()`
   */
  readonly doubleTime:  () => T
  /**
   * Three hits in the time of two. The same as `.fast(1.5)`.
   *
   * @example `hat(8).tripletTime()`
   */
  readonly tripletTime: () => T
  /**
   * Play the pattern a whole number of times in the time of one.
   *
   * @param times - How many times: a whole number from 1 to 64.
   * @example `kick909(3).repeat(2)`
   */
  readonly repeat:      (times: number) => T
  /**
   * Make the pattern last a number of bars, however many steps it has.
   *
   * @param bars - How long one round takes, from 1/16 to 1024.
   * @example `hat('x-x-x').stretch(2)`
   */
  readonly stretch:     (bars: number) => T
  /**
   * Another name for `.slow()`.
   *
   * @param times - Times slower, from 1/64 to 64. 2 without it.
   * @example `tri('a3 c4 e4 g4').augment(4)`
   */
  readonly augment:     (times?: number) => T
  /**
   * Another name for `.fast()`.
   *
   * @param times - Times faster, from 1/64 to 64. 2 without it.
   * @example `tri('a3 - c4 -').diminish()`
   */
  readonly diminish:    (times?: number) => T
}

/** Chance and feel. The same seed always gives the same result. */
export type FeelMethods<T> = {
  /**
   * Delay every second 16th note, or every second 8th when text has nothing faster.
   *
   * @param amount - From 0, straight, to 1. At `0.67` the 16ths swing like triplets.
   * @example `hat(16).swing(0.3)`
   */
  readonly swing:       (amount: number) => T
  /**
   * Play a little early or late, differently on every hit.
   *
   * @param seconds - The furthest a hit can move, 0 or more. `0.01` is loose, `0.03` is sloppy.
   * @example `hat(8).humanize(0.01)`
   */
  readonly humanize:    (seconds: number) => T
  /**
   * Leave out hits at random, differently in every bar.
   *
   * @param chance - From 0, keep all, to 1, drop all.
   * @example `hat(16).degrade(0.3)`
   */
  readonly degrade:     (chance: number) => T
  /**
   * Give each step its own chance to play.
   *
   * @param chances - One number from 0 to 1 for each step. A short list starts over.
   * @example `hat(16).stepProb([1, 0.3, 0.8, 0.3])`
   */
  readonly stepProb:    (chances: number[]) => T
  /**
   * Give this part a seed of its own, so it stays the same when the seed of the song changes.
   *
   * @param seed - A whole number of 0 or more.
   * @example `hat(16).degrade(0.3).seed(7)`
   */
  readonly seed:        (seed: number) => T
}

/** When a part comes in and leaves. Bars are counted from 0. */
export type ArrangementMethods<T> = {
  /**
   * Stay silent before a bar.
   *
   * @param bar - The first bar that plays: a whole number of 0 or more.
   * @example `hat(8).fromBar(8)`
   */
  readonly fromBar:     (bar: number) => T
  /**
   * Stay silent from a bar on.
   *
   * @param bar - The first bar that is silent: a whole number of 0 or more.
   * @example `kick909(4).untilBar(8)`
   */
  readonly untilBar:    (bar: number) => T
  /**
   * Get louder from silence, starting at bar 0 or at `.fromBar()`.
   *
   * @param bars - How long it takes, 0 or more.
   * @example `sax('a3').fromBar(4).fadeIn(8)`
   */
  readonly fadeIn:      (bars: number) => T
  /**
   * Get quieter until silent at `.untilBar()`. Needs `.untilBar()`.
   *
   * @param bars - How long it takes, 0 or more.
   * @example `sax('a3').untilBar(16).fadeOut(4)`
   */
  readonly fadeOut:     (bars: number) => T
  /**
   * Silence this part.
   *
   * @example `snare(2).mute()`
   */
  readonly mute:        () => T
  /**
   * Silence every part that is not soloed.
   *
   * @example `bass('a2').solo()`
   */
  readonly solo:        () => T
}

/** Which notes a part plays. `'a2'` and `'A2'` are the same note. */
export type PitchMethods<T> = {
  /**
   * Play one pitch on every hit. It also tunes a drum or a sound file: a hi-hat, clap or file is as it always is at `c4`.
   *
   * @param pitch - A note name, e.g. `'c3'`, `'f#2'`, `'bb4'`.
   * @example `synth().note('c3').hits(0, 6, 12)`
   */
  readonly note:        (pitch: string) => T
  /**
   * Take notes in turn, one for each hit. Without a pattern, each note gets a step.
   *
   * @param notes - Note names or frequencies in Hz. `'R'` is a rest.
   * @example `bass().notes(['a2', 'c3', 'e3']).hits(0, 3, 6, 10)`
   */
  readonly notes:       (notes: (string | number)[]) => T
  /**
   * Move every note to the nearest one in a scale.
   *
   * @param name - A scale, e.g. `'minor'`, `'dorian'`, `'minor pentatonic'`.
   * @param root - Its first note, without an octave.
   * @example `tri('a3 b3 c#4 d4').scale('minor', 'a')`
   */
  readonly scale:       (name: string, root: string) => T
  /**
   * Move every note up or down. A drum keeps its length, and a sound file plays faster when it is higher, as a record does,
   * unless it has `.fit()` or `.keyLock()`.
   * A hi-hat or a cowbell gets quieter far above its own pitch, because most of it is then too high to hear.
   *
   * @param semitones - Whole semitones, from -48 to 48. 12 is an octave, negative goes down. Or text such as `'<0 5>'`, or a movement such as `lfo(1)`.
   * @example `bass('a2').pitch(-5)`
   * @example `bass('a2*8').pitch('<0 0 5 7>')`
   * @example `kick808('x*4').pitch('0 0 3 5')`
   */
  readonly pitch:       (semitones: Movable) => T
  /**
   * Move every note by whole octaves.
   *
   * @param octaves - Whole octaves, from -4 to 4.
   * @example `tri('a3 c4 e4').octave(1)`
   */
  readonly octave:      (octaves: number) => T
  /**
   * Set how long it takes to slide from the pitch of the last note to the next one. A `bass` only slides to the steps you give to `.slide()`.
   * A slide that is cut short goes on from where it was. After a rest, the next note slides from the last one before it. A track that is taken out and put back starts without a slide, and so does one that changes to another kind of instrument, such as from a synth to a drum.
   *
   * @param seconds - How long a slide takes, from 0 to 60. A `bass` has 0.06 and a `theremin` 0.05 without this command, and the others do not slide. Or text: `'.05 .2'` has one for each half of the bar, and `'<.05 .2>'` one for each bar. A slide on a `bass` takes the time of the note it comes from.
   * @example `bass('a2 c3 e3 -').slide([4, 8]).glide(0.1)`
   * @example `kick808('c1*3 g1').glide(0.1)`
   */
  readonly glide:       (seconds: Values) => T
  /**
   * Hold every note for a fixed time, instead of the length of its envelope.
   *
   * @param seconds - How long a note is held, from 0 to 60. Or text: `'.1 .6'` has one for each half of the bar, and `'<.1 .6>'` one for each bar.
   * @example `synth('c3').hits(0, 8).dur(0.6)`
   */
  readonly dur:         (seconds: Values) => T
  /**
   * Change the list of notes with your own function. It runs in every bar.
   *
   * @param change - Gets the notes, and `{ bar, bpm, steps, seed }`. Returns the new notes. No notes is a rest, also for layers that play along.
   * @example `synth().notes(['a3', 'c4', 'e4']).mapNotes((notes, { bar }) => bar % 2 ? [...notes].reverse() : notes)`
   */
  readonly mapNotes:    (change: (notes: (string | number)[], ctx: PatternCtx) => (string | number)[]) => T
}

/** Loudness, and how each note starts and ends. */
export type LevelMethods<T> = {
  /**
   * Set how loud the part is.
   *
   * @param level - From 0, which is silent, to 2. 1 is full level. Without this command it plays at its usual volume. Or text or a movement, as in `.vol()`.
   * @example `hat(8).volume(0.4)`
   */
  readonly volume:      (level: Movable) => T
  /**
   * Place the part between the speakers.
   *
   * @param position - From -1, left, to 1, right. Or text such as `'-1 1'`, or a movement such as `lfo(1)`.
   * @example `hat(8).pan(0.3)`
   * @example `hat('x*8').pan('-.5 .5')`
   */
  readonly pan:         (position: Movable) => T
  /**
   * Set how long a note takes to reach full level.
   *
   * @param seconds - From 0 to 60. `0.005` is a sharp start, `0.5` a slow one. Or text: `'0 .5'` has one for each half of the bar, and `'<0 .5>'` one for each bar.
   * @example `sax('a3').attack(0.8)`
   */
  readonly attack:      (seconds: Values) => T
  /**
   * Set how long a note takes to fall from full level to its sustain level.
   *
   * @param seconds - Time in seconds, from 0 to 60. Or text: `'.1 .4'` has one for each half of the bar, and `'<.1 .4>'` one for each bar.
   * @example `synth('c3').decay(0.2)`
   */
  readonly decay:       (seconds: Values) => T
  /**
   * Set the level a note stays at while it is held.
   *
   * @param level - From 0 to 1. Or text: `'.2 .8'` has one for each half of the bar, and `'<.2 .8>'` one for each bar.
   * @example `synth('c3').sustain(0.4)`
   */
  readonly sustain:     (level: Values) => T
  /**
   * Set how long a note takes to fade out after it ends.
   *
   * @param seconds - Time in seconds, from 0 to 60. Or text: `'.1 2'` has one for each half of the bar, and `'<.1 2>'` one for each bar.
   * @example `sax('a3').release(2)`
   */
  readonly release:     (seconds: Values) => T
  /**
   * Cut off the other parts of a group with every hit, like an open and a closed hi-hat. Parts that hit at the same
   * moment sound together. On a part with layers it is about its own sound only, so give it to the layers as well.
   *
   * @param name - Any name. Parts with the same one cut each other off.
   * @example `ohat().hits(14).chokeGroup('hats')`
   */
  readonly chokeGroup:  (name: string) => T
}

/** Making room for another part. */
export type DuckingMethods<T> = {
  /**
   * Get quieter whenever another part hits, then come back.
   *
   * @param source - The part to follow, or its name.
   * @param opts - `amount`: how much quieter, from 0 to 1, where 1 is silence. 0.8 without it. `attack`: seconds to get quieter, from 0 to 60. 0.001 without it. `release`: seconds to come back, from 0 to 60. 0.3 without it.
   * @example
   * ```js
   * kick('x*4')
   * bass('a2').duckWith('kick', { amount: 0.6, release: 0.2 })
   * ```
   */
  readonly duckWith:    (source: string | ChainablePart, opts?: { amount?: number; attack?: number; release?: number }) => T
  /**
   * Duck by 0.8 and set only how long coming back takes.
   *
   * @param source - The part to follow, or its name.
   * @param release - Seconds to come back, from 0 to 60. 0.3 without it.
   * @example
   * ```js
   * kick('x*4')
   * sax('a3').pumpWith('kick', 0.4)
   * ```
   */
  readonly pumpWith:    (source: string | ChainablePart, release?: number) => T
  /**
   * The opposite of ducking: be quiet, and get louder when another part hits.
   *
   * @param source - The part to follow, or its name.
   * @example
   * ```js
   * snare('x*4')
   * sax('a3').swellWith('snare')
   * ```
   */
  readonly swellWith:   (source: string | ChainablePart) => T
  /**
   * Every setting of ducking at once.
   *
   * @param source - The part to follow, or its name.
   * @param opts - `mode`: `'duck'`, or `'reverse'` as `.swellWith()`. `'duck'` without it. `amount`: from 0 to 1. 0.8 without it. `attack`: seconds, from 0 to 60. 0.001 without it. `release`: seconds, from 0 to 60. 0.3 without it. They mean the same as in `.duckWith()`.
   * @example
   * ```js
   * kick('x*4')
   * sax('a3').sidechain('kick', { amount: 0.5, mode: 'reverse' })
   * ```
   */
  readonly sidechain:   (source: string | ChainablePart, opts?: Partial<Omit<SidechainDescriptor, 'source'>>) => T
}

/** Tone and effects. Effects work in the order they are written. */
export type SoundMethods<T> = {
  /**
   * Take away everything above a frequency.
   *
   * @param frequency - In Hz, from 20 to 20000.
   * @param q - How much to boost the sound just at that frequency, in decibels from 0.1 to 30. It stays as it was without it.
   * @example `synth('c2').filter(600, 2)`
   */
  readonly filter:      (frequency: number, q?: number) => T
  /**
   * Set how bright the noise of a snare or clap is, or the sound of a cowbell.
   *
   * @param frequency - In Hz, from 20 to 20000. On `clap` and `cowbell`, less than 100 sounds like 100. Or text: `'2000 8000'` has one for each half of the bar, and `'<2000 8000>'` one for each bar.
   * @example `snare(2).tone(4000)`
   */
  readonly tone:        (frequency: Values) => T
  /**
   * Take away everything below a frequency, to make room for a bass or kick.
   *
   * @param hz - In Hz, from 20 to 20000.
   * @example `synth('c3').lowcut(200)`
   */
  readonly lowcut:      (hz: number) => T
  /**
   * Make lows (below 320 Hz), mids (around 1000 Hz) and highs (above 3200 Hz) louder or quieter.
   *
   * @param low - In dB, from -40 to 40.
   * @param mid - In dB, from -40 to 40.
   * @param high - In dB, from -40 to 40.
   * @example `sax('a3').eq(-6, 0, 2)`
   */
  readonly eq:          (low: number, mid: number, high: number) => T
  /**
   * Overdrive the sound.
   *
   * @param amount - From 0 to 1. 0.5 without it.
   * @example `bass('a2').distortion(0.4)`
   */
  readonly distortion:  (amount?: number) => T
  /**
   * Add warmth by overdriving softly.
   *
   * @param amount - From 0 to 1.
   * @example `bass('a2').saturate(0.4)`
   */
  readonly saturate:    (amount: number) => T
  /**
   * Make the sound rougher by storing it with fewer bits.
   *
   * @param bits - A whole number from 1 to 32. 8 is an old sampler.
   * @example `snare(2).bit(8)`
   */
  readonly bit:         (bits: number) => T
  /**
   * Repeat the sound as an echo.
   *
   * @param time - A note length, `'8n'`, `'8.'` for dotted or `'8t'` for a triplet, or seconds, from 0 to 10. More than 5 sounds the same.
   * @param feedback - How much of each echo is repeated again, from 0 to 0.99. More than 0.95 sounds the same. 0.3 without it.
   * @example `tri('a3 - c4 -').delay('8.', 0.4)`
   * @example `tri('a3 - c4 -').delay(0.3)`
   */
  readonly delay:       (time: number | string, feedback?: number) => T
  /**
   * Put the sound in a room of any size.
   *
   * @param wet - How much of the room to hear, from 0 to 1.
   * @param opts - `size`: from 0 to 1. 0.5 without it. `damp`: how much faster the highs fade, from 0 to 1, 0.4 without it. `decay`: seconds until it is silent, from 0.05 to 30. They follow from the size without it. `preDelay`: seconds before it answers, from 0 to 0.5. 0 without it.
   * @example `sax('a3').reverb(0.4)`
   */
  readonly reverb:      (wet: number, opts?: Record<string, unknown>) => T
  /**
   * Thicken and widen the sound with slightly detuned copies.
   *
   * @param depth - From 0 to 1. 0.5 without it.
   * @example `sax('a3').chorus(0.6)`
   */
  readonly chorus:      (depth?: number) => T
  /**
   * Sweep a comb filter through the sound, like a jet.
   *
   * @param depth - From 0 to 1. 0.5 without it.
   * @example `sax('a3').flange(0.5)`
   */
  readonly flange:      (depth?: number) => T
  /**
   * Play the sound through a speaker that turns, as in the cabinet of an electric organ.
   *
   * @param speed - From 0, slow, to 1, fast. 1 without it.
   * @param depth - How much softer and duller it gets when it points away, from 0 to 1. 0.5 without it.
   * @example `organ('a3 c4 e4').rotary(0.2)`
   */
  readonly rotary:      (speed?: number, depth?: number) => T
  /**
   * Sweep notches through the sound.
   *
   * @param depth - From 0 to 1. 0.5 without it.
   * @param rate - Sweeps a second, from 0.1 to 50. 1 without it.
   * @example `sax('a3').phaser(0.5, 0.3)`
   */
  readonly phaser:      (depth?: number, rate?: number) => T
  /**
   * Make the loud parts quieter.
   *
   * @param threshold - The level in dB above which it works, from -120 to 0. -24 without it.
   * @param ratio - How strongly, from 1 to 100. 4 without it.
   * @example `snare(2).compressor(-20, 4)`
   */
  readonly compressor:  (threshold?: number, ratio?: number) => T
  /**
   * Never let the sound get louder than a level.
   *
   * @param ceiling - In dB, from -60 to 0. -1 without it.
   * @example `bass('a2').limiter(-3)`
   */
  readonly limiter:     (ceiling?: number) => T
  /**
   * Silence the sound while it is quieter than a level.
   *
   * @param threshold - In dB, from -120 to 0. -40 without it.
   * @param ratio - How strongly, from 1 to 100. 10 without it.
   * @example `snare(2).gate(-30)`
   */
  readonly gate:        (threshold?: number, ratio?: number) => T
  /**
   * Widen the sound between the speakers. In mono it stays the same.
   *
   * @param amount - From 0, as it is, to 1, as wide as it gets.
   * @example `sax('a3').widen(0.8)`
   */
  readonly widen:       (amount: number) => T
  /**
   * Also send some of the sound to a bus, to share its effects. `room`, `hall` and `echo` are always there. Others are
   * lines of their own, such as `space = bus().hall()`.
   *
   * @param bus - The bus, or its name.
   * @param amount - From 0 to 1. 1 without it.
   * @example `snare(2).send('room', 0.3)`
   */
  readonly send:        (bus: string | ChainablePart | ((...args: never[]) => unknown), amount?: number) => T
  /**
   * Play into a bus instead of straight to the output.
   *
   * @param bus - The bus, or its name.
   * @example
   * ```js
   * drums = bus().punch()
   * snare(2).to('drums')
   * ```
   */
  readonly to:          (bus: string | ChainablePart | ((...args: never[]) => unknown)) => T
  /**
   * Play other sounds along with this one, as one instrument. The volume, pan, effects, ducking and bars of the part
   * then work on all of them together, wherever they are written.
   *
   * A layer that is given nothing to play plays the same notes, with `.octave()` and `.pitch()` counted from there, and
   * the same filter unless it has its own. A drum or a sound file keeps the pitch it has by itself. One with only `.note()` or `.notes()` takes the rhythm. All of these are silent where the part is. One with a rhythm of its own, such as `clap('~ x')`, goes on. A function gets a
   * copy of the part as it is so far. Every layer takes one of the 128 tracks of a song, and so does the whole.
   *
   * @param layers - Other parts, or functions that change a copy of this one.
   * @example `supersaw('a3 c4 e4 c4').layer(sub().octave(-1))`
   * @example `kick909(4).layer(snare(2).volume(0.5))`
   * @example `arp('a3 c4 e4').layer(clap('~ x ~ x'))`
   * @example `synth('a3 c4').layer(p => p.octave(1).pan(0.5))`
   */
  readonly layer:       (...layers: ReadonlyArray<PartDescriptor | ((copy: T) => PartDescriptor)>) => T
}

/**
 * Settings that move by themselves, around the value they were given. Speeds follow the tempo and count per bar, except
 * where they are in Hz. Several movements add up, and those of the volume, resonance, FM, detune, drive, pressure,
 * breath, density, gusts, spread, ensemble and folds multiply. So `.pressure(lfo(1))` goes from 0 to the pressure that was set, and
 * never above it.
 */
export type MovementMethods<T> = {
  /**
   * Sweep the filter up and down, two octaves each way from where `cut` puts it.
   *
   * @param perBar - Sweeps in one bar, from 0.01 to 64. `4` is one every beat, `0.25` one every four bars.
   * @param depth - From 0 to 1. 1 without it.
   * @example `bass('a2').wobble(4)`
   */
  readonly wobble:      (perBar: number, depth?: number) => T
  /**
   * Move the volume down and up. It starts loud.
   *
   * @param perBar - Times in one bar, from 0.01 to 64. `8` is every 8th note.
   * @param depth - From 0 to 1, where it goes down to silence. 0.8 without it.
   * @example `sax('a3').tremolo(8)`
   */
  readonly tremolo:     (perBar: number, depth?: number) => T
  /**
   * Move the part from side to side, starting in the middle.
   *
   * @param perBar - Times in one bar, from 0.01 to 64.
   * @param depth - From 0 to 1, fully left and right. 0.8 without it.
   * @example `hat(16).autopan(0.5)`
   */
  readonly autopan:     (perBar: number, depth?: number) => T
  /**
   * Move the volume slowly, like breathing.
   *
   * @param perBar - Breaths in one bar, from 0.01 to 64. 0.5 without it: one every two bars.
   * @example `sax('a3').breathe()`
   */
  readonly breathe:     (perBar?: number) => T
  /**
   * Bend the pitch up and down quickly, as a singer does. It does not follow the tempo.
   *
   * @param rate - Times a second, from 0.01 to 50. 5 sounds natural.
   * @param depth - How far to bend each way, in semitones from 0 to 24. 0.3 without it.
   * @example `synth('c4').vibrato(5, 0.5)`
   */
  readonly vibrato:     (rate: number, depth?: number) => T
  /**
   * Move the volume very quickly, like a flute played with a rolling tongue. It does not follow the tempo.
   *
   * @param rate - Times a second, from 0.01 to 50. 12 without it.
   * @example `synth('c4').flutter()`
   */
  readonly flutter:     (rate?: number) => T
  /**
   * Let the pitch wander a little, as old analogue synths do.
   *
   * @param amount - The furthest it goes, in semitones from 0 to 24. 0.3 without it.
   * @example `synth('c3').drift(0.2)`
   */
  readonly drift:       (amount?: number) => T
  /**
   * Get louder from silence over a number of bars, then stay there. It counts from the bar where the part comes in: the
   * start of the song, `.fromBar()`, or its section. Added while the song plays, it starts with the edit.
   *
   * @param bars - How long it takes, from 0 to 10000.
   * @example `sax('a3').swell(8)`
   */
  readonly swell:       (bars: number) => T
  /**
   * Move a setting with any source of movement.
   *
   * @param param - `'volume'` or `'vol'`, `'pan'`, `'pitch'`, `'filter'` or `'cut'`, `'resonance'` or `'res'`, `'modIndex'`, `'detune'` or `'drive'`.
   * @param source - What moves it: `lfo(rate, depth)`, `ramp(bars)`, `lorenz()`, `ou()` or `logistic()`.
   * @example `bass('a2').modulate('filter', lorenz({ speed: 0.02 }))`
   */
  readonly modulate:    (param: MovingSetting | 'vol' | 'cut' | 'cutoff' | 'res', source: ModulationDescriptor) => T
}

/** Which model an instrument is, and how it looks on screen. */
export type NamingMethods<T> = {
  /**
   * Name the part. The name shows up in messages, and other parts can follow it.
   *
   * @param name - Any text.
   * @example `kick909(4).name('low kick')`
   */
  readonly name:        (name: string) => T
  /**
   * Choose the model of a drum. `Kick(4).model('909')` is `Kick909(4)`.
   *
   * @param variant - `'808'` for a kick or hat, `'909'` for a kick or snare.
   * @example `kick(4).model('909')`
   */
  readonly model:       (variant: string) => T
  /**
   * Let a closed hi-hat ring, as an open one does.
   *
   * @param isOpen - `true` without it. Or text: `'false true'` has one for each half of the bar, and `'<false true>'` one for each bar.
   * @example `hat(4).open()`
   */
  readonly open:        (isOpen?: boolean | string) => T
  /**
   * Set everything about how the part looks. Does nothing yet.
   *
   * @param look - Any of `color`, `glyph`, `label` and `opacity`.
   * @example `kick909(4).visual({ color: '#ff3366', label: 'boom' })`
   */
  readonly visual:      (look: NonNullable<PartDescriptor['_visual']>) => T
  /**
   * Set the colour of the part. Does nothing yet.
   *
   * @param hex - The colour in hex, e.g. `'#ff3366'`. Names such as `red` do not work.
   * @example `kick909(4).color('#ff3366')`
   */
  readonly color:       (hex: string) => T
  /**
   * Set the symbol of the part. Does nothing yet.
   *
   * @param kind - The name of a symbol.
   * @example `kick909(4).glyph('kick')`
   */
  readonly glyph:       (kind: string) => T
  /**
   * Set the text shown for the part. Does nothing yet.
   *
   * @param text - Any text.
   * @example `kick909(4).label('boom')`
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
  & ShortMethods<T>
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
