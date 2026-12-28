// =============================================================================
// @score/dsl — validators
// Runtime input validators for all ChainMethods. Each validator is a pure
// function that throws ScoreError with a fix hint on invalid input.
// =============================================================================

import type { ModulationDescriptor } from './modulation.js'
import { ScoreError } from '@score/core'
import { checked, checkedList, isNumber, isOneOf, isText, isWhole } from './checks.js'
import { noteName } from './notes.js'
import { inRange, RANGES } from './ranges.js'
import { pitchClasses } from './theory.js'

/** `'8'` and `'8n'` are an eighth note, `'8t'` a triplet eighth and `'8.'` a dotted one. */
const NOTE_LENGTH = /^(1|2|4|8|16|32|64)(n|t|\.)?$/

// ── What several commands take ─────────────────────────────────────────────────

/** Past this a bar holds more hits than anyone can hear apart. */
const FASTEST = 64

const isSpeed = (n: unknown): n is number => isNumber()(n) && isNumber(1 / FASTEST, FASTEST)(Math.abs(n))

const isShare = isNumber(0, 1)

/** A note or a hit of a list. */
const isStep = (value: unknown): value is string | number => typeof value === 'string' || isNumber()(value)

/** A setting that can move by itself. */
export type MovingSetting = 'volume' | 'pan' | 'pitch' | 'filter' | 'resonance' | 'modIndex' | 'detune' | 'drive'

/** Settings that can move, by every name a song may use. */
const MOVING = {
  volume: 'volume', vol: 'volume', pan: 'pan', pitch: 'pitch', filter: 'filter', cut: 'filter', cutoff: 'filter',
  resonance: 'resonance', res: 'resonance', modIndex: 'modIndex', detune: 'detune', drive: 'drive',
} as const satisfies Readonly<Record<string, MovingSetting>>

const isColor = (hex: unknown): hex is string => isText(hex) && /^#[0-9a-fA-F]{3,8}$/.test(hex)

// =============================================================================
// Public validator functions — one per chain method (or closely related group).
// Each throws ScoreError with a fix hint on invalid input.
// =============================================================================

// ── Pattern ───────────────────────────────────────────────────────────────────

/** `.speed(n)` — non-zero number. */
export const validateSpeed = (n: unknown): number =>
  checked(isSpeed, n, 'speed', 'Use 1/64 to 64, or negative for backwards, e.g. .speed(0.5) or .speed(-1).')

/** `.slow(n)` / `.augment(n)` — positive number. */
export const validateSlow = (n: unknown, method = 'slow'): number =>
  checked(isNumber(1 / FASTEST, FASTEST), n, method, `Use a number from 1/64 to 64 e.g. .${method}(2).`)

/** `.fast(n)` / `.diminish(n)` — positive number. */
export const validateFast = (n: unknown, method = 'fast'): number =>
  checked(isNumber(1 / FASTEST, FASTEST), n, method, `Use a number from 1/64 to 64 e.g. .${method}(2).`)

/** `.euclidean(hits, steps)` — hits: non-negative integer, steps: 1–128. */
export const validateEuclidean = (hits: unknown, steps: unknown): { hits: number; steps: number } => ({
  hits:  checked(isWhole(0), hits,  'euclidean', 'hits must be a non-negative integer e.g. .euclidean(3, 8).'),
  steps: checked(isWhole(1, 128), steps, 'euclidean', 'steps must be 1–128 e.g. .euclidean(3, 8).'),
})

/** `.shift(n)` — integer (positive or negative). */
export const validateShift = (n: unknown): number =>
  checked(isWhole(), n, 'shift', 'Use an integer e.g. .shift(2) or .shift(-1).')

/** `.stutter(n)` — integer 0–32. */
export const validateStutter = (n: unknown): number =>
  checked(isWhole(0, 32), n, 'stutter', 'Use an integer 0–32 e.g. .stutter(3).')

/** `.degrade(p)` — probability 0–1. */
export const validateDegrade = (p: unknown): number =>
  checked(isShare, p, 'degrade', 'Use a number between 0 and 1 e.g. .degrade(0.3).')

/** `.humanize(amt)` — seconds &gt;= 0. */
export const validateHumanize = (amt: unknown): number =>
  checked(isNumber(0, Number.MAX_VALUE), amt, 'humanize', 'Use a non-negative number in seconds e.g. .humanize(0.01).')

/** `.swing(amount)` — 0–1. */
export const validateSwing = (amount: unknown): number =>
  checked(isShare, amount, 'swing', 'Use a number between 0 and 1 e.g. .swing(0.5).')

/** `.push(ms)` / `.lay(ms)` — 0–100 milliseconds. */
export const validateNudge = (ms: unknown, method: string): number =>
  checked(isNumber(0, 100), ms, method, `Use milliseconds from 0 to 100 e.g. .${method}(20).`)

/** `.every(n, fn)` — n: positive integer. */
export const validateEvery = (n: unknown, method = 'every'): number =>
  checked(isWhole(1), n, method, `Use a positive integer e.g. .${method}(4, p => p.fast(2)).`)

/** `.repeat(n)` — positive integer. */
export const validateRepeat = (n: unknown): number =>
  checked(isWhole(1, FASTEST), n, 'repeat', 'Use a whole number from 1 to 64 e.g. .repeat(2).')

/** `.pattern(pat)` — non-empty array. Text and functions are handled before this. */
export const validatePattern = (pat: unknown): (string | number)[] =>
  checkedList(isStep, pat, 'pattern', 'Write it as text or a list e.g. .pattern("x-x-") or .pattern([1, 0, 1, 0]).')

/** `.stepProb(probs)` — array of probabilities 0–1. */
export const validateStepProb = (probs: unknown): number[] =>
  checkedList(isShare, probs, 'stepProb', 'Use an array of numbers 0–1 e.g. .stepProb([1, 0.5, 0.8, 1]).')

/** `.stretch(bars)` — positive number of bars. */
export const validateStretch = (bars: unknown): number =>
  checked(isNumber(1 / 16, 1024), bars, 'stretch', 'Use a number of bars from 1/16 to 1024 e.g. .stretch(2).')

/** `.phase(amount)` — -1 to 1. */
export const validatePhase = (amount: unknown): number =>
  checked(isNumber(-1, 1), amount, 'phase', 'Use a number between -1 and 1 e.g. .phase(0.5).')

/** `.fromBar(n)` / `.untilBar(n)` — non-negative integer bar number. */
export const validateBarNumber = (n: unknown, method: string): number =>
  checked(isWhole(0), n, method, `Use a non-negative integer e.g. .${method}(4).`)

/** `.fadeIn(bars)` / `.fadeOut(bars)` — non-negative number of bars. */
export const validateFadeBars = (bars: unknown, method: string): number =>
  checked(isNumber(0), bars, method, `Use a non-negative number e.g. .${method}(2).`)

// ── Pitch / notes ─────────────────────────────────────────────────────────────

/** `.note(pitch)` — non-empty note string e.g. "C4". */
export const validateNote = (pitch: unknown): string => {
  const fix = "Use one note, e.g. .note('c4'). For more, write what it plays, e.g. .play('<c4 e4>')."
  const name = checked(isText, pitch, 'note', fix)
  if (noteName(name) !== undefined) return name
  throw ScoreError(`note() — '${name}' is not a note. ${fix}`, { received: pitch, fix, docs: '' })
}

/** `.notes(arr)` — non-empty array of note strings or MIDI numbers. */
export const validateNotes = (arr: unknown): (string | number)[] =>
  checkedList(isStep, arr, 'notes', 'Use a non-empty array e.g. .notes(["C4","E4","G4"]).')

/** `.scale(name, root)` — a known scale and a root note. */
export const validateScale = (name: unknown, root: unknown): { name: string; root: string } => {
  const scale = {
    name: checked(isText, name, 'scale', 'Use a scale name e.g. .scale("minor", "C").'),
    root: checked(isText, root, 'scale', 'Use a root note e.g. .scale("minor", "C").'),
  }
  pitchClasses(scale.name, scale.root)
  return scale
}

/** `.pitch(semitones)` — integer -48 to +48. */
export const validatePitch = (semitones: unknown): number =>
  checked(isWhole(-48, 48), semitones, 'pitch', 'Use an integer semitone offset -48 to +48 e.g. .pitch(-12).')

/** `.octave(n)` — integer -4 to +4. */
export const validateOctave = (n: unknown): number =>
  checked(isWhole(-4, 4), n, 'octave', 'Use an integer -4 to +4 e.g. .octave(-1).')

/** `.glide(time)` — seconds 0–60. */
export const validateGlide = (time: unknown): number =>
  checked(isNumber(0, 60), time, 'glide', 'Use a number in seconds 0–60 e.g. .glide(0.05).')

/** `.dur(time)` — seconds 0–60. */
export const validateDur = (time: unknown): number =>
  checked(isNumber(0, 60), time, 'dur', 'Use a note duration in seconds 0–60 e.g. .dur(0.25).')

// ── Amplitude ─────────────────────────────────────────────────────────────────

/** `.volume(v)` — 0–2. Values above 1 amplify. */
export const validateVolume = (v: unknown, method = 'volume'): number =>
  checked(isNumber(0, 2), v, method, `Use a number 0–2 e.g. .${method}(0.8). Values above 1 amplify.`)

/** `.tone(hz)` — bandpass filter frequency in Hz. */
export const validateTone = (hz: unknown): number =>
  inRange(RANGES.tone, hz, { setting: 'tone', example: '.tone(4000)' })

/** `.attack(s)` / `.decay(s)` / `.release(s)` — seconds &gt;= 0. */
export const validateAdsrTime = (s: unknown, method: string): number =>
  checked(isNumber(0, 60), s, method, `Use a number of seconds from 0 to 60, e.g. .${method}(0.01).`)

/** `.sustain(v)` — 0–1. */
export const validateSustain = (v: unknown): number =>
  checked(isShare, v, 'sustain', 'Use a number 0–1 e.g. .sustain(0.7).')

/** `.pan(v)` — -1 (left) to 1 (right). */
export const validatePan = (v: unknown): number =>
  checked(isNumber(-1, 1), v, 'pan', 'Use a number -1 to 1 e.g. .pan(-0.5) for left, .pan(0.5) for right.')

/** `.widen(amt)` — 0–1. */
export const validateWiden = (amt: unknown): number =>
  checked(isShare, amt, 'widen', 'Use a number 0–1 e.g. .widen(0.5).')

const isNameOrPart = (value: unknown): boolean => typeof value === 'string'
  ? value !== ''
  : typeof value === 'object' && value !== null && (value as { _type?: unknown })._type === 'ChainablePart'

/** The bus that `.to()` and `.send()` go to, or its name. */
export const validateBus = <T>(bus: T, method: string): T => {
  if (isNameOrPart(bus)) return bus
  const fix = `Pass a bus, or its name, e.g. .${method}('room'). A bus of your own has to be defined above this line.`
  throw ScoreError(`${method}() — there is no bus to go to. ${fix}`, { received: bus, fix, docs: '' })
}

/** The part `.duckWith()` and its relatives listen to: another part, or its name. */
export const validateSource = <T>(source: T, method: string): T => {
  if (isNameOrPart(source)) return source
  const fix = `Pass another part, or its name, e.g. .${method}(kick). The part has to be defined above this line.`
  throw ScoreError(`${method}() — there is no part to follow. ${fix}`, { received: source, fix, docs: '' })
}

// ── Tone / filter ─────────────────────────────────────────────────────────────

/** `.cut(hz)` and `.lowcut(hz)` — 20–20000 Hz. */
export const validateCut = (hz: unknown, method = 'cut'): number =>
  checked(isNumber(20, 20000), hz, method, `Use a frequency from 20 to 20000 Hz e.g. .${method}(800).`)

/** `.res(q)` — 0.1–30. */
export const validateRes = (amount: unknown): number =>
  checked(isNumber(0.1, 30), amount, 'res', 'Use a number from 0.1 to 30 e.g. .res(5).')

/** `.filter(freq, q?)` — freq: 20–20000 Hz, Q: 0.1–30. */
export const validateFilter = (freq: unknown, q: unknown): { frequency: number; Q?: number } => {
  const frequency = checked(isNumber(20, 20000), freq, 'filter', 'Use a frequency 20–20000 Hz e.g. .filter(800).')
  const Q         = q === undefined ? undefined : checked(isNumber(0.1, 30), q, 'filter', 'Use a Q value 0.1–30 e.g. .filter(800, 2).')
  return Q === undefined ? { frequency } : { frequency, Q }
}

/** `.eq(low, mid, high)` — each -40 to +40 dB. */
export const validateEq = (low: unknown, mid: unknown, high: unknown): { low: number; mid: number; high: number } => ({
  low:  checked(isNumber(-40, 40), low,  'eq', 'Use dB values -40 to +40 e.g. .eq(3, 0, -2).'),
  mid:  checked(isNumber(-40, 40), mid,  'eq', 'Use dB values -40 to +40 e.g. .eq(3, 0, -2).'),
  high: checked(isNumber(-40, 40), high, 'eq', 'Use dB values -40 to +40 e.g. .eq(3, 0, -2).'),
})

/** `.bit(bits)` — integer 1–32. */
export const validateBit = (bits: unknown): number =>
  checked(isWhole(1, 32), bits, 'bit', 'Use an integer 1–32 e.g. .bit(8).')

/** `.warm()`, `.punch()`, `.room()` and the other words for a sound — 0–1. */
export const validateSoundAmount = (amount: unknown, method: string): number =>
  checked(isShare, amount, method, `Use an amount 0–1 e.g. .${method}(0.5).`)

/** `.saturate(amt)` — 0–1. */
export const validateSaturate = (amt: unknown): number =>
  checked(isShare, amt, 'saturate', 'Use a number 0–1 e.g. .saturate(0.4).')

// ── Effects ───────────────────────────────────────────────────────────────────

/** `.reverb(wet)` — 0–1. */
export const validateReverbWet = (wet: unknown): number =>
  checked(isShare, wet, 'reverb', 'Use a wet amount 0–1 e.g. .reverb(0.3).')

const isNoteLength = (time: unknown): time is string => typeof time === 'string' && NOTE_LENGTH.test(time)

const LENGTHS = 'a note length: 1, 2, 4, 8, 16, 32 or 64, then n, t for a triplet or . for dotted'

/** `.delay(time, feedback?)` / `.echo(time?, feedback?)` — time: seconds or note value string. */
export const validateDelay = (time: unknown, feedback: unknown, method = 'delay'): { time: string | number; feedback?: number } => ({
  time: isNoteLength(time) ? time : inRange(RANGES.echoTime, time, { setting: `${method} time`, or: LENGTHS, example: `.${method}('8.')` }),
  ...(feedback !== undefined
    ? { feedback: inRange(RANGES.feedback, feedback, { setting: `${method} feedback`, example: `.${method}('8.', 0.4)` }) }
    : {}),
})

/** `.chorus(depth?)` / `.flange(depth?)` / `.wobble(depth)` — 0–1. */
export const validateModDepth = (depth: unknown, method: string): number =>
  checked(isShare, depth, method, `Use a number 0–1 e.g. .${method}(0.5).`)

/** `.wobble(perBar)` / `.tremolo(perBar)` / `.autopan(perBar)` / `.breathe(perBar?)` — 0.01–64 times a bar. */
export const validatePerBar = (rate: unknown, method: string): number =>
  checked(isNumber(0.01, 64), rate, method, `Use how often it moves in one bar, 0.01–64, e.g. .${method}(4) for every beat.`)

/** `.vibrato(rate, depth?)` / `.flutter(rate?)` — rate: 0.01–50 Hz. */
export const validateLfoRate = (rate: unknown, method: string): number =>
  checked(isNumber(0.01, 50), rate, method, `Use a rate 0.01–50 Hz e.g. .${method}(4).`)

/** `.swell(bars)` — non-negative number of bars. */
export const validateSwell = (bars: unknown): number =>
  checked(isNumber(0, 10_000), bars, 'swell', 'Use a number of bars, 0–10000, e.g. .swell(8).')

// ── Routing ───────────────────────────────────────────────────────────────────

/** `.send(bus, amount?)` — bus: non-empty string, amount: 0–1. */
export const validateSend = <T>(bus: T, amount: unknown): { bus: T; amount: number } => ({
  bus,
  amount: checked(isShare, amount, 'send', 'Use an amount 0–1 e.g. .send("room", 0.3).'),
})

/** `.chokeGroup(name)` — non-empty string. */
export const validateChokeGroup = (name: unknown): string =>
  checked(isText, name, 'chokeGroup', 'Use a group name string e.g. .chokeGroup("hats").')

// ── Modulation ────────────────────────────────────────────────────────────────

/** `.modulate(param, source)` — param: a {@link MovingSetting}. */
export const validateModulateParam = (param: unknown): MovingSetting =>
  MOVING[checked(isOneOf(Object.keys(MOVING) as ReadonlyArray<keyof typeof MOVING>), param, 'modulate', 'Use volume, pan, pitch, cut, res, modIndex, detune or drive, e.g. .modulate("filter", lfo(2)).')]

/** `.vibrato(rate, depth?)` / `.drift(amount?)` — 0–24 semitones. */
export const validateBend = (depth: unknown, method: string, example: string): number =>
  checked(isNumber(0, 24), depth, method, `Use semitones, 0–24, e.g. ${example}.`)

const SOURCES = 'Use lfo, ramp, lorenz, ou or logistic, e.g. .modulate("cut", lfo(2)).'

/** Only pitch goes further than 1, because it counts in semitones. */
const depthOf = ({ params }: ModulationDescriptor): number => {
  if ('depth' in params) return params.depth
  return 'theta' in params ? params.sigma : 1
}

const nameOf = (source: unknown): string => typeof source === 'function' && source.name !== '' ? source.name : 'that'

/** `.modulate(param, source)` — source: made by `lfo()`, `ramp()` and the like, and not deeper than its setting goes. */
export const validateMovement = (setting: MovingSetting, source: unknown): ModulationDescriptor => {
  const made = source as ModulationDescriptor | null | undefined
  if (typeof source !== 'object' || made?._type !== 'ModulationDescriptor') {
    const problem = SOURCE_NAMES.includes(nameOf(source)) ? `${nameOf(source)} needs brackets.` : 'it needs a source of movement.'
    throw ScoreError(`modulate() — ${problem} ${SOURCES}`, { received: source, fix: SOURCES, docs: '' })
  }
  const depth = depthOf(made)
  if (setting === 'pitch' || depth <= 1) return made
  const fix = `Only pitch goes further than 1. For ${setting} use 0–1.`
  throw ScoreError(`modulate() — a depth of ${String(depth)} is too much. ${fix}`, { received: depth, fix, docs: '' })
}

const SOURCE_NAMES: ReadonlyArray<string> = ['lfo', 'sine', 'ramp', 'lorenz', 'ou', 'logistic']

/** `lfo(rate, depth, shape)` — the shape of the wave. */
export const validateShape = (shape: unknown): 'sine' | 'triangle' | 'square' | 'sawtooth' =>
  checked(isOneOf(['sine', 'triangle', 'square', 'sawtooth']), shape, 'lfo', "Use 'sine', 'triangle', 'square' or 'sawtooth', e.g. lfo(2, 1, 'square').")

/** `lorenz({ axis })` — x, y or z. */
export const validateAxis = (axis: unknown): 'x' | 'y' | 'z' =>
  checked(isOneOf(['x', 'y', 'z']), axis, 'lorenz', "Use 'x', 'y' or 'z', e.g. lorenz({ axis: 'y' }).")

/** A number that a source of movement needs, from `least` to `most`. */
export const validateWithin = (name: string, value: unknown, [least, most]: readonly [number, number]): number =>
  checked(isNumber(least, most), value, name, `Use a number from ${String(least)} to ${String(most)}.`)

// ── Visual / metadata ─────────────────────────────────────────────────────────

/** `.color(hex)` — CSS hex color. */
export const validateColor = (hex: unknown): string =>
  checked(isColor, hex, 'color', 'Use a CSS hex color e.g. .color("#ff3366").')

/** `.glyph(kind)` — non-empty string. */
export const validateGlyph = (kind: unknown): string =>
  checked(isText, kind, 'glyph', 'Use a glyph kind string e.g. .glyph("kick").')

/** `.label(text)` / `.name(label)` — non-empty string. */
export const validateLabel = (text: unknown, method: string): string =>
  checked(isText, text, method, `Use a non-empty string e.g. .${method}("kick").`)

/** `.seed(n)` — non-negative integer. */
export const validateSeed = (n: unknown): number =>
  checked(isWhole(0), n, 'seed', 'Use a non-negative integer e.g. .seed(42).')

/** Visual `.opacity(v)` override — 0–1. */
export const validateOpacity = (v: unknown): number =>
  checked(isShare, v, 'opacity', 'Use a number 0–1 e.g. .opacity(0.8).')

/** `.gain(v)` on effects — 0–2. */
export const validateGain = (v: unknown): number =>
  checked(isNumber(0, 2), v, 'gain', 'Use a number 0–2 e.g. .gain(0.8).')

/** `.model(variant)` — non-empty string. */
export const validateModel = (variant: unknown): string =>
  checked(isText, variant, 'model', 'Use a variant string e.g. .model("909").')

/** `.stretch(bars)` bar count for integer bar counts — positive integer. */
export const validateBarCount = (n: unknown): number =>
  checked(isWhole(1), n, 'bars', 'Use a positive integer e.g. 4.')
