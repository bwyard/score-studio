// =============================================================================
// @score/dsl — validators
// Runtime input validators for all ChainMethods. Each validator is a pure
// function that throws ScoreError with a fix hint on invalid input.
//
// Grouped by domain — ~10 schema groups covering all ~50 chain methods.
// Zod schemas are used internally; the public API is the validate* functions.
// =============================================================================

import type { ModulationDescriptor } from './modulation.js'
import { z }          from 'zod'
import { ScoreError } from '@score/core'
import { noteName } from './notes.js'
import { inRange, RANGES } from './ranges.js'
import { pitchClasses } from './theory.js'

/** `'8'` and `'8n'` are an eighth note, `'8t'` a triplet eighth and `'8.'` a dotted one. */
const NOTE_LENGTH = /^(1|2|4|8|16|32|64)(n|t|\.)?$/

// ── Internal schema definitions ───────────────────────────────────────────────

/** Past this a bar holds more hits than anyone can hear apart. */
const FASTEST = 64

const schemaTimes           = z.number().min(1 / FASTEST).max(FASTEST)

const schemaSpeedMultiplier = z.number().refine(n => Math.abs(n) >= 1 / FASTEST && Math.abs(n) <= FASTEST, { message: 'That speed is out of range.' })

const schemaProbability     = z.number().min(0).max(1)

const schemaTimingSeconds   = z.number().finite().min(0)

/** As in the options of an envelope. */
const schemaEnvelopeSeconds = z.number().min(0).max(60)

const schemaNudge           = z.number().min(0).max(100)

const schemaBarCount        = z.number().int().min(1)

const schemaBars            = z.number().min(0)

const schemaVolume          = z.number().min(0).max(2)

const schemaPan             = z.number().min(-1).max(1)

const schemaWiden           = z.number().min(0).max(1)

const schemaFrequency       = z.number().min(20).max(20000)

const schemaFilterQ         = z.number().min(0.1).max(30)

const schemaGain            = z.number().min(0).max(2)

const schemaEqBand          = z.number().min(-40).max(40)

const schemaBitDepth        = z.number().int().min(1).max(32)

const schemaSaturation      = z.number().min(0).max(1)

const schemaEuclideanHits   = z.number().int().min(0)

const schemaEuclideanSteps  = z.number().int().min(1).max(128)

const schemaStretchBars     = z.number().min(1 / 16).max(1024)

const schemaShiftSteps      = z.number().int()

const schemaStutterCount    = z.number().int().min(0).max(32)

const schemaRepeatCount     = z.number().int().min(1).max(FASTEST)

const schemaSemitones       = z.number().int().min(-48).max(48)

const schemaOctave          = z.number().int().min(-4).max(4)

const schemaSendAmount      = z.number().min(0).max(1)

const schemaChokeGroup      = z.string().min(1)

/** A setting that can move by itself. */
export type MovingSetting = 'volume' | 'pan' | 'pitch' | 'filter' | 'resonance' | 'modIndex' | 'detune' | 'drive'

/** Settings that can move, by every name a song may use. */
const MOVING = {
  volume: 'volume', vol: 'volume', pan: 'pan', pitch: 'pitch', filter: 'filter', cut: 'filter', cutoff: 'filter',
  resonance: 'resonance', res: 'resonance', modIndex: 'modIndex', detune: 'detune', drive: 'drive',
} as const satisfies Readonly<Record<string, MovingSetting>>

const schemaModulationParam = z.enum(Object.keys(MOVING) as [keyof typeof MOVING, ...(keyof typeof MOVING)[]])

const schemaBend            = z.number().min(0).max(24)

const schemaShape           = z.enum(['sine', 'triangle', 'square', 'sawtooth'])

const schemaLfoRate         = z.number().min(0.01).max(50)

const schemaPerBar          = z.number().min(0.01).max(64)

const schemaLfoDepth        = z.number().min(0).max(1)

const schemaEveryN          = z.number().int().min(1)

const schemaPhaseAmount     = z.number().min(-1).max(1)

const schemaSwellBars       = z.number().min(0).max(10_000)

const schemaHexColor        = z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Color must be a CSS hex value e.g. #ff3366.')

const schemaNoteString      = z.string().min(1)

const schemaNotesArray      = z.array(z.union([z.string(), z.number()])).min(1)

const schemaPatternArray    = z.array(z.union([z.number(), z.string()])).min(1)

const schemaScaleName       = z.string().min(1)

const schemaScaleRoot       = z.string().min(1)

const schemaStepProbArray   = z.array(z.number().min(0).max(1)).min(1)

const schemaSeedValue       = z.number().int().min(0)

const schemaNameLabel       = z.string().min(1)

const schemaGlyphKind       = z.string().min(1)

const schemaOpacity         = z.number().min(0).max(1)

const schemaDurTime         = z.number().min(0).max(60)

const schemaGlideTime       = z.number().min(0).max(60)

// ── Internal parse helper ─────────────────────────────────────────────────────

const parse = <T>(
  schema:    z.ZodType<T>,
  value:     unknown,
  method:    string,
  fixHint:   string,
): T => {
  const result = schema.safeParse(value)
  if (!result.success) {
    const [first] = result.error.issues
    const issue = first?.code === 'invalid_enum_value' ? 'there is no such choice.' : first?.message ?? 'Invalid value.'
    throw ScoreError(`${method}() — ${issue} ${fixHint}`, { received: value, fix: fixHint, docs: '' })
  }
  return result.data
}

// =============================================================================
// Public validator functions — one per chain method (or closely related group).
// Each throws ScoreError with a fix hint on invalid input.
// =============================================================================

// ── Pattern ───────────────────────────────────────────────────────────────────

/** `.speed(n)` — non-zero number. */
export const validateSpeed = (n: unknown): number =>
  parse(schemaSpeedMultiplier, n, 'speed', 'Use 1/64 to 64, or negative for backwards, e.g. .speed(0.5) or .speed(-1).')

/** `.slow(n)` / `.augment(n)` — positive number. */
export const validateSlow = (n: unknown, method = 'slow'): number =>
  parse(schemaTimes, n, method, `Use a number from 1/64 to 64 e.g. .${method}(2).`)

/** `.fast(n)` / `.diminish(n)` — positive number. */
export const validateFast = (n: unknown, method = 'fast'): number =>
  parse(schemaTimes, n, method, `Use a number from 1/64 to 64 e.g. .${method}(2).`)

/** `.euclidean(hits, steps)` — hits: non-negative integer, steps: 1–128. */
export const validateEuclidean = (hits: unknown, steps: unknown): { hits: number; steps: number } => ({
  hits:  parse(schemaEuclideanHits,  hits,  'euclidean', 'hits must be a non-negative integer e.g. .euclidean(3, 8).'),
  steps: parse(schemaEuclideanSteps, steps, 'euclidean', 'steps must be 1–128 e.g. .euclidean(3, 8).'),
})

/** `.shift(n)` — integer (positive or negative). */
export const validateShift = (n: unknown): number =>
  parse(schemaShiftSteps, n, 'shift', 'Use an integer e.g. .shift(2) or .shift(-1).')

/** `.stutter(n)` — integer 0–32. */
export const validateStutter = (n: unknown): number =>
  parse(schemaStutterCount, n, 'stutter', 'Use an integer 0–32 e.g. .stutter(3).')

/** `.degrade(p)` — probability 0–1. */
export const validateDegrade = (p: unknown): number =>
  parse(schemaProbability, p, 'degrade', 'Use a number between 0 and 1 e.g. .degrade(0.3).')

/** `.humanize(amt)` — seconds &gt;= 0. */
export const validateHumanize = (amt: unknown): number =>
  parse(schemaTimingSeconds, amt, 'humanize', 'Use a non-negative number in seconds e.g. .humanize(0.01).')

/** `.swing(amount)` — 0–1. */
export const validateSwing = (amount: unknown): number =>
  parse(schemaProbability, amount, 'swing', 'Use a number between 0 and 1 e.g. .swing(0.5).')

/** `.push(ms)` / `.lay(ms)` — 0–100 milliseconds. */
export const validateNudge = (ms: unknown, method: string): number =>
  parse(schemaNudge, ms, method, `Use milliseconds from 0 to 100 e.g. .${method}(20).`)

/** `.every(n, fn)` — n: positive integer. */
export const validateEvery = (n: unknown, method = 'every'): number =>
  parse(schemaEveryN, n, method, `Use a positive integer e.g. .${method}(4, p => p.fast(2)).`)

/** `.repeat(n)` — positive integer. */
export const validateRepeat = (n: unknown): number =>
  parse(schemaRepeatCount, n, 'repeat', 'Use a whole number from 1 to 64 e.g. .repeat(2).')

/** `.pattern(pat)` — non-empty array. Text and functions are handled before this. */
export const validatePattern = (pat: unknown): (string | number)[] =>
  parse(schemaPatternArray, pat, 'pattern', 'Write it as text or a list e.g. .pattern("x-x-") or .pattern([1, 0, 1, 0]).')

/** `.stepProb(probs)` — array of probabilities 0–1. */
export const validateStepProb = (probs: unknown): number[] =>
  parse(schemaStepProbArray, probs, 'stepProb', 'Use an array of numbers 0–1 e.g. .stepProb([1, 0.5, 0.8, 1]).')

/** `.stretch(bars)` — positive number of bars. */
export const validateStretch = (bars: unknown): number =>
  parse(schemaStretchBars, bars, 'stretch', 'Use a number of bars from 1/16 to 1024 e.g. .stretch(2).')

/** `.phase(amount)` — -1 to 1. */
export const validatePhase = (amount: unknown): number =>
  parse(schemaPhaseAmount, amount, 'phase', 'Use a number between -1 and 1 e.g. .phase(0.5).')

/** `.fromBar(n)` / `.untilBar(n)` — non-negative integer bar number. */
export const validateBarNumber = (n: unknown, method: string): number =>
  parse(z.number().int().min(0), n, method, `Use a non-negative integer e.g. .${method}(4).`)

/** `.fadeIn(bars)` / `.fadeOut(bars)` — non-negative number of bars. */
export const validateFadeBars = (bars: unknown, method: string): number =>
  parse(schemaBars, bars, method, `Use a non-negative number e.g. .${method}(2).`)

// ── Pitch / notes ─────────────────────────────────────────────────────────────

/** `.note(pitch)` — non-empty note string e.g. "C4". */
export const validateNote = (pitch: unknown): string => {
  const fix = "Use one note, e.g. .note('c4'). For more, write what it plays, e.g. .play('<c4 e4>')."
  const name = parse(schemaNoteString, pitch, 'note', fix)
  if (noteName(name) !== undefined) return name
  throw ScoreError(`note() — '${name}' is not a note. ${fix}`, { received: pitch, fix, docs: '' })
}

/** `.notes(arr)` — non-empty array of note strings or MIDI numbers. */
export const validateNotes = (arr: unknown): (string | number)[] =>
  parse(schemaNotesArray, arr, 'notes', 'Use a non-empty array e.g. .notes(["C4","E4","G4"]).')

/** `.scale(name, root)` — a known scale and a root note. */
export const validateScale = (name: unknown, root: unknown): { name: string; root: string } => {
  const scale = {
    name: parse(schemaScaleName, name, 'scale', 'Use a scale name e.g. .scale("minor", "C").'),
    root: parse(schemaScaleRoot, root, 'scale', 'Use a root note e.g. .scale("minor", "C").'),
  }
  pitchClasses(scale.name, scale.root)
  return scale
}

/** `.pitch(semitones)` — integer -48 to +48. */
export const validatePitch = (semitones: unknown): number =>
  parse(schemaSemitones, semitones, 'pitch', 'Use an integer semitone offset -48 to +48 e.g. .pitch(-12).')

/** `.octave(n)` — integer -4 to +4. */
export const validateOctave = (n: unknown): number =>
  parse(schemaOctave, n, 'octave', 'Use an integer -4 to +4 e.g. .octave(-1).')

/** `.glide(time)` — seconds 0–60. */
export const validateGlide = (time: unknown): number =>
  parse(schemaGlideTime, time, 'glide', 'Use a number in seconds 0–60 e.g. .glide(0.05).')

/** `.dur(time)` — seconds 0–60. */
export const validateDur = (time: unknown): number =>
  parse(schemaDurTime, time, 'dur', 'Use a note duration in seconds 0–60 e.g. .dur(0.25).')

// ── Amplitude ─────────────────────────────────────────────────────────────────

/** `.volume(v)` — 0–2. Values above 1 amplify. */
export const validateVolume = (v: unknown, method = 'volume'): number =>
  parse(schemaVolume, v, method, `Use a number 0–2 e.g. .${method}(0.8). Values above 1 amplify.`)

/** `.tone(hz)` — bandpass filter frequency in Hz. */
export const validateTone = (hz: unknown): number =>
  inRange(RANGES.tone, hz, { setting: 'tone', example: '.tone(4000)' })

/** `.attack(s)` / `.decay(s)` / `.release(s)` — seconds &gt;= 0. */
export const validateAdsrTime = (s: unknown, method: string): number =>
  parse(schemaEnvelopeSeconds, s, method, `Use a number of seconds from 0 to 60, e.g. .${method}(0.01).`)

/** `.sustain(v)` — 0–1. */
export const validateSustain = (v: unknown): number =>
  parse(schemaProbability, v, 'sustain', 'Use a number 0–1 e.g. .sustain(0.7).')

/** `.pan(v)` — -1 (left) to 1 (right). */
export const validatePan = (v: unknown): number =>
  parse(schemaPan, v, 'pan', 'Use a number -1 to 1 e.g. .pan(-0.5) for left, .pan(0.5) for right.')

/** `.widen(amt)` — 0–1. */
export const validateWiden = (amt: unknown): number =>
  parse(schemaWiden, amt, 'widen', 'Use a number 0–1 e.g. .widen(0.5).')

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
  parse(schemaFrequency, hz, method, `Use a frequency from 20 to 20000 Hz e.g. .${method}(800).`)

/** `.res(q)` — 0.1–30. */
export const validateRes = (amount: unknown): number =>
  parse(schemaFilterQ, amount, 'res', 'Use a number from 0.1 to 30 e.g. .res(5).')

/** `.filter(freq, q?)` — freq: 20–20000 Hz, Q: 0.1–30. */
export const validateFilter = (freq: unknown, q: unknown): { frequency: number; Q?: number } => {
  const frequency = parse(schemaFrequency, freq, 'filter', 'Use a frequency 20–20000 Hz e.g. .filter(800).')
  const Q         = q === undefined ? undefined : parse(schemaFilterQ, q, 'filter', 'Use a Q value 0.1–30 e.g. .filter(800, 2).')
  return Q === undefined ? { frequency } : { frequency, Q }
}

/** `.eq(low, mid, high)` — each -40 to +40 dB. */
export const validateEq = (low: unknown, mid: unknown, high: unknown): { low: number; mid: number; high: number } => ({
  low:  parse(schemaEqBand, low,  'eq', 'Use dB values -40 to +40 e.g. .eq(3, 0, -2).'),
  mid:  parse(schemaEqBand, mid,  'eq', 'Use dB values -40 to +40 e.g. .eq(3, 0, -2).'),
  high: parse(schemaEqBand, high, 'eq', 'Use dB values -40 to +40 e.g. .eq(3, 0, -2).'),
})

/** `.bit(bits)` — integer 1–32. */
export const validateBit = (bits: unknown): number =>
  parse(schemaBitDepth, bits, 'bit', 'Use an integer 1–32 e.g. .bit(8).')

/** `.warm()`, `.punch()`, `.room()` and the other words for a sound — 0–1. */
export const validateSoundAmount = (amount: unknown, method: string): number =>
  parse(schemaProbability, amount, method, `Use an amount 0–1 e.g. .${method}(0.5).`)

/** `.saturate(amt)` — 0–1. */
export const validateSaturate = (amt: unknown): number =>
  parse(schemaSaturation, amt, 'saturate', 'Use a number 0–1 e.g. .saturate(0.4).')

// ── Effects ───────────────────────────────────────────────────────────────────

/** `.reverb(wet)` — 0–1. */
export const validateReverbWet = (wet: unknown): number =>
  parse(schemaProbability, wet, 'reverb', 'Use a wet amount 0–1 e.g. .reverb(0.3).')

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
  parse(schemaLfoDepth, depth, method, `Use a depth 0–1 e.g. .${method}(0.5).`)

/** `.wobble(perBar)` / `.tremolo(perBar)` / `.autopan(perBar)` / `.breathe(perBar?)` — 0.01–64 times a bar. */
export const validatePerBar = (rate: unknown, method: string): number =>
  parse(schemaPerBar, rate, method, `Use how often it moves in one bar, 0.01–64, e.g. .${method}(4) for every beat.`)

/** `.vibrato(rate, depth?)` / `.flutter(rate?)` — rate: 0.01–50 Hz. */
export const validateLfoRate = (rate: unknown, method: string): number =>
  parse(schemaLfoRate, rate, method, `Use a rate 0.01–50 Hz e.g. .${method}(4).`)

/** `.swell(bars)` — non-negative number of bars. */
export const validateSwell = (bars: unknown): number =>
  parse(schemaSwellBars, bars, 'swell', 'Use a number of bars, 0–10000, e.g. .swell(8).')

// ── Routing ───────────────────────────────────────────────────────────────────

/** `.send(bus, amount?)` — bus: non-empty string, amount: 0–1. */
export const validateSend = <T>(bus: T, amount: unknown): { bus: T; amount: number } => ({
  bus,
  amount: parse(schemaSendAmount, amount, 'send', 'Use an amount 0–1 e.g. .send("room", 0.3).'),
})

/** `.chokeGroup(name)` — non-empty string. */
export const validateChokeGroup = (name: unknown): string =>
  parse(schemaChokeGroup, name, 'chokeGroup', 'Use a group name string e.g. .chokeGroup("hats").')

// ── Modulation ────────────────────────────────────────────────────────────────

/** `.modulate(param, source)` — param: a {@link MovingSetting}. */
export const validateModulateParam = (param: unknown): MovingSetting =>
  MOVING[parse(schemaModulationParam, param, 'modulate', 'Use volume, pan, pitch, cut, res, modIndex, detune or drive, e.g. .modulate("filter", lfo(2)).')]

/** `.vibrato(rate, depth?)` / `.drift(amount?)` — 0–24 semitones. */
export const validateBend = (depth: unknown, method: string, example: string): number =>
  parse(schemaBend, depth, method, `Use semitones, 0–24, e.g. ${example}.`)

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
  parse(schemaShape, shape, 'lfo', "Use 'sine', 'triangle', 'square' or 'sawtooth', e.g. lfo(2, 1, 'square').")

/** `lorenz({ axis })` — x, y or z. */
export const validateAxis = (axis: unknown): 'x' | 'y' | 'z' =>
  parse(z.enum(['x', 'y', 'z']), axis, 'lorenz', "Use 'x', 'y' or 'z', e.g. lorenz({ axis: 'y' }).")

/** A number that a source of movement needs, from `least` to `most`. */
export const validateWithin = (name: string, value: unknown, [least, most]: readonly [number, number]): number =>
  parse(z.number().min(least).max(most), value, name, `Use a number from ${String(least)} to ${String(most)}.`)

// ── Visual / metadata ─────────────────────────────────────────────────────────

/** `.color(hex)` — CSS hex color. */
export const validateColor = (hex: unknown): string =>
  parse(schemaHexColor, hex, 'color', 'Use a CSS hex color e.g. .color("#ff3366").')

/** `.glyph(kind)` — non-empty string. */
export const validateGlyph = (kind: unknown): string =>
  parse(schemaGlyphKind, kind, 'glyph', 'Use a glyph kind string e.g. .glyph("kick").')

/** `.label(text)` / `.name(label)` — non-empty string. */
export const validateLabel = (text: unknown, method: string): string =>
  parse(schemaNameLabel, text, method, `Use a non-empty string e.g. .${method}("kick").`)

/** `.seed(n)` — non-negative integer. */
export const validateSeed = (n: unknown): number =>
  parse(schemaSeedValue, n, 'seed', 'Use a non-negative integer e.g. .seed(42).')

/** Visual `.opacity(v)` override — 0–1. */
export const validateOpacity = (v: unknown): number =>
  parse(schemaOpacity, v, 'opacity', 'Use a number 0–1 e.g. .opacity(0.8).')

/** `.gain(v)` on effects — 0–2. */
export const validateGain = (v: unknown): number =>
  parse(schemaGain, v, 'gain', 'Use a number 0–2 e.g. .gain(0.8).')

/** `.model(variant)` — non-empty string. */
export const validateModel = (variant: unknown): string =>
  parse(z.string().min(1), variant, 'model', 'Use a variant string e.g. .model("909").')

/** `.stretch(bars)` bar count for integer bar counts — positive integer. */
export const validateBarCount = (n: unknown): number =>
  parse(schemaBarCount, n, 'bars', 'Use a positive integer e.g. 4.')
