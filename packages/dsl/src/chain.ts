// =============================================================================
// @score/dsl — createPart() factory + instrument helpers
//
// ChainablePart is a plain immutable object (zero classes, const + arrow functions only).
// Every method returns a NEW ChainablePart via object spread — never mutation.
//
// Layer 1 (this file): chain/builder — reads as music
// Layer 2 (engine):    pure data descriptors — read at play time
//
// The _ prefix on descriptor fields signals "data field, not chain method" — NOT private.
// All fields are public and accessible directly by song authors.
//
// Types live in chain.types.ts. Validators live in validators.ts.
// =============================================================================

import type { EffectDescriptor }                  from '@score/core'
import type { BackendNode }                       from '@score/core'
import { uid }                                    from '@score/core'
import { hasOwnFilter, STEPS_PER_BAR }            from '@score/instruments'
import { euclidean }                              from '@score/pattern'
import { lfo, sine, ou, ramp }                    from './modulation.js'
import type { ModulationDescriptor }               from './modulation.js'
import { applied, variation }                     from './every.js'
import { copyOf, layersFrom }                     from './layers.js'
import { inverted, isPhrase, onlyHits, readPhrase, stepsWithin } from './notation.js'
import type { Phrase }                            from './notation.js'
import type { PatternInput }                      from '@score/pattern'
import { OPENED, optionCommands, optionFields, OPTIONS, problem, withOptions } from './options.js'
import { forNotes, inTurn, isMovement, moving, setTo, valuesFrom, withoutText, withoutValues } from './setting.js'
import { keptNotes, mirrored, ownPattern, patternFields, reversed, shifted } from './shape.js'
import {
  validateBend,         validateBus,         validateMovement,
  validateSpeed,        validateSlow,         validateFast,         validateSource,
  validateEuclidean,    validateShift,        validateStutter,
  validateDegrade,      validateHumanize,     validateSwing,
  validateEvery,        validateRepeat,
  validateStepProb,     validateStretch,      validatePhase,
  validateBarNumber,    validateFadeBars,
  validateNote,         validateNotes,        validateScale,
  validatePitch,        validateOctave,       validateGlide,
  validateDur,          validateVolume,       validateAdsrTime,  validateTone,
  validateSustain,      validatePan,          validateWiden,
  validateFilter,       validateEq,           validateBit,
  validateSaturate,     validateReverbWet,    validateDelay,
  validateModDepth,     validateLfoRate,      validatePerBar,      validateSwell,
  validateSend, validateSoundAmount,         validateChokeGroup,   validateModulateParam,
  validateColor,        validateGlyph,        validateLabel,
  validateSeed,         validateModel,
  validateCut,          validateRes,          validateNudge,
} from './validators.js'

export type {
  PatternCtx,
  SendDescriptor,
  SidechainDescriptor,
  PartDescriptor,
  ChainMethods,
  ChainablePart,
} from './chain.types.js'

import type { Bars, PartDescriptor, ChainablePart, ChainMethods, SidechainDescriptor, Variation } from './chain.types.js'

// ── Simple effect chain methods — data-driven ─────────────────────────────────
//
// Each entry maps a chain method name to its effect type + argument → props transform.
// Adding a new simple effect: one line here + one declaration in chain.types.ts.
// The generated methods are spread into the `part` object inside createPart().

type SimpleFxEntry = {
  readonly effectType: string
  readonly toProps:    (...args: number[]) => Record<string, unknown>
}

const SIMPLE_FX: ReadonlyArray<SimpleFxEntry & { readonly method: string }> = [
  { method: 'distortion', effectType: 'distortion', toProps: (amount = 0.5)            => ({ amount: Math.max(0, Math.min(1, amount)) }) },
  { method: 'phaser',     effectType: 'phaser',     toProps: (depth = 0.5, rate = 1)   => ({ depth: Math.max(0, Math.min(1, depth)), rate: Math.max(0.1, rate) }) },
  { method: 'compressor', effectType: 'compressor', toProps: (threshold = -24, ratio = 4) => ({ threshold, ratio: Math.max(1, ratio) }) },
  { method: 'limiter',    effectType: 'limiter',    toProps: (ceiling = -1)             => ({ ceiling }) },
  { method: 'gate',       effectType: 'gate',       toProps: (threshold = -40, ratio = 10) => ({ threshold, ratio: Math.max(1, ratio) }) },
]

// ── Internal helpers ──────────────────────────────────────────────────────────

/** Where a mask written as text lets hits through. It can last several bars. */
const maskIn = (phrase: Phrase): PatternInput => {
  const open = stepsWithin(phrase)
  return (step, bar) => open[(bar * STEPS_PER_BAR + step) % open.length] ?? 0
}

/** In a live song `kick` is the instrument itself, and `room` a command. Here they mean the track with that name. */
const trackOf = (source: Parameters<ChainMethods<ChainablePart>['duck']>[0]): string | ChainablePart => {
  if (typeof source !== 'function') return source
  const { trackName, word } = source as { readonly trackName?: string; readonly word?: string }
  return trackName ?? word ?? ''
}

const busOf = (bus: Parameters<ChainMethods<ChainablePart>['to']>[0], method: string): string | ChainablePart =>
  validateBus(trackOf(bus), method)

/** A quarter of a turn further on, a wave starts at its highest. */
const FROM_THE_TOP = 0.25

/** Movement that follows the tempo: `rate` counts per bar. */
const perBar = (rate: number, depth: number, phase = 0): ModulationDescriptor =>
  ({ _type: 'ModulationDescriptor', source: 'lfo', params: { rate, depth, shape: 'sine', phase, per: 'bar' } })

/** How slowly `.drift()` turns back, for each 16th note. */
const LAZY = 0.05

const makeFx = (effectType: string, props: Record<string, unknown>): EffectDescriptor => ({
  _type: 'EffectDescriptor',
  effectType,
  props,
})

const appendFx = (desc: PartDescriptor, effect: EffectDescriptor): Partial<PartDescriptor> => ({
  _effects: [...(desc._effects ?? []), effect],
})

type Ducking = { readonly [Name in Exclude<keyof SidechainDescriptor, 'source'>]?: SidechainDescriptor[Name] | undefined }

/** A filter for each change to the sound. */
type Band = { readonly type: 'peaking' | 'lowshelf' | 'highshelf'; readonly frequency: number; readonly gain: number; readonly Q?: number }

const shaped = (desc: PartDescriptor, bands: ReadonlyArray<Band>): Partial<PartDescriptor> =>
  ({ _effects: [...(desc._effects ?? []), ...bands.map(band => makeFx('filter', band))] })

// What the words mean, after Stables and others (2016). docs/ROADMAP.md has the details.
const warmth = (amount: number): ReadonlyArray<Band> =>
  [{ type: 'peaking', frequency: 500, Q: 0.7, gain: 8 * amount }, { type: 'highshelf', frequency: 4000, gain: -8 * amount }]
const thinness = (amount: number): ReadonlyArray<Band> =>
  [{ type: 'lowshelf', frequency: 300, gain: -16 * amount }, { type: 'peaking', frequency: 5000, Q: 0.7, gain: 6 * amount }]
const brightness = (amount: number): ReadonlyArray<Band> => [{ type: 'highshelf', frequency: 4000, gain: 12 * amount }]

/** Turned up by a share of what it takes from a sound at full level, so that it does not just get quieter. */
const compressor = (share: number, props: { readonly threshold: number; readonly ratio: number } & Readonly<Record<string, number>>): EffectDescriptor =>
  makeFx('compressor', { ...props, makeup: -props.threshold * (1 - 1 / props.ratio) * share })

/** Lets the front of each hit through, then holds the rest down. */
const punchy = (amount: number): EffectDescriptor =>
  compressor(0.5, { threshold: -10 - 8 * amount, ratio: 1 + 3 * amount, attack: 0.01, release: 0.12 })
/** Quick and even. */
const smoothed = (amount: number): EffectDescriptor =>
  compressor(0.85, { threshold: -10 - 10 * amount, ratio: 1 + 3 * amount, attack: 0.0001, release: 0.25 })
/** So gentle that only the peaks go. */
const softened = (amount: number): EffectDescriptor =>
  compressor(0.7, { threshold: -8 - 8 * amount, ratio: 1 + 1.5 * amount, knee: 12, attack: 0.0001, release: 0.15 })

/** Without an amount the resolver decides: all of it on a bus that tracks send to, else 0.3. */
const wetness = (amount: number | undefined, method: string): number | undefined =>
  amount === undefined ? undefined : validateSoundAmount(amount, method)

const CLOSED: Readonly<Partial<Record<string, string>>> = { hihatopen808: 'hihat808', hihatopen909: 'hihat909' }

// ── createPart ────────────────────────────────────────────────────────────────

/**
 * Create a `ChainablePart` from an initial descriptor.
 *
 * Only `instrumentType` is required. The engine fills in all missing fields with defaults, and plays it only when it
 * is one of its own instruments.
 * Every chain method returns `createPart()` with a new spread descriptor — never mutation.
 *
 * Song authors can call `createPart()` directly to build custom instruments or compose parts
 * with plain functions. The chain is sugar; the descriptor is always accessible.
 *
 * @param init           - `instrumentType`: what the engine calls the instrument, e.g. `'kick808'`. `props`: the options of the instrument, e.g. `{ decay: 0.5 }`. None without it. `id`: what tells the part apart from others while the song changes. A new one without it.
 * @param buildExtensions - Puts your own commands back on after each command, as `extendPart` does. None without it.
 * @returns A `ChainablePart` with all chain methods attached.
 *
 * @example
 * ```ts
 * const myKick = createPart({ instrumentType: 'kick808' })
 * myKick.volume(0.8).reverb(0.1)
 *
 * const kick = Kick(4).volume(0.9)
 * kick._volume  // → 0.9
 * kick._pattern // → euclidean(4, 16) result
 * ```
 *
 * @throws ScoreError when any chain method receives an out-of-range or invalid argument.
 *
 * @see {@link defineInstrument} — define a reusable custom instrument factory
 * @see {@link extendPart}       — add custom chain methods that survive through all chain calls
 */
export const createPart = (
  init: Partial<PartDescriptor> & { readonly instrumentType: string },
  // Sub-type makers (makeBass303, makeFMSynth, makeSubSynth) and extendPart() pass themselves
  // here so their extra methods survive any base chain call. Default: identity.
  buildExtensions: (p: ChainablePart) => ChainablePart = (p) => p,
): ChainablePart => {
  const desc: PartDescriptor = {
    _type:    'ChainablePart',
    _version: 1,
    id:       init.id ?? uid(init.instrumentType),
    type:     init.instrumentType,
    props:    init.props ?? {},
    ...init,
    // Stubs are always re-bound to `part` via closure below
    connect:    undefined as unknown as PartDescriptor['connect'],
    disconnect: undefined as unknown as PartDescriptor['disconnect'],
    dispose:    undefined as unknown as PartDescriptor['dispose'],
  }

  // Shorthand: build a new part from updated descriptor and re-apply buildExtensions.
  const cp = (next: Partial<PartDescriptor> & { readonly instrumentType: string }): ChainablePart =>
    buildExtensions(createPart(next, buildExtensions))

  const changing = (method: string, change: unknown): Variation['change'] =>
    variation(change, buildExtensions(part), { rebuild: cp, method })

  const ducking = (method: string, source: string | ChainablePart, { amount = 0.8, attack = 0.001, release = 0.3, mode = 'duck' }: Ducking = {}): ChainablePart =>
    cp({ ...desc, _sidechain: { source: validateSource(source, method), amount, attack, release, mode } })

  const inBars = (method: string, bars: Bars, change: unknown): ChainablePart =>
    cp({ ...desc, _every: [...(desc._every ?? []), { bars, change: changing(method, change) }] })

  const repeating = (echo: ReturnType<typeof validateDelay>): ChainablePart => cp({ ...desc, ...appendFx(desc, makeFx('delay', echo)) })

  const faster = (times: number): Partial<PartDescriptor> => ({ _speed: (desc._speed ?? 1) * times })

  // New notes replace those written in the text, and keep its rhythm.
  const rhythmOnly: Partial<PartDescriptor> = isPhrase(desc._pattern) ? { _pattern: onlyHits(desc._pattern) } : {}

  /** A setting with one value, or one for each piece of the bar. */
  const setting = (command: string, given: unknown, fields: (part: PartDescriptor, value: unknown) => Partial<PartDescriptor>): ChainablePart =>
    cp({ ...desc, ...(command === 'res' && !hasOwnFilter(desc.instrumentType) ? inTurn : forNotes)(desc, command, given, fields) })

  const envelope = (command: keyof NonNullable<PartDescriptor['_adsr']>, given: unknown, check = (value: unknown) => validateAdsrTime(value, command)): ChainablePart =>
    setting(command, given, ({ _adsr }, value) => ({ _adsr: { ..._adsr, [command]: check(value) } }))

  const part: ChainablePart = {
    ...desc,
    ...Object.fromEntries(optionCommands(desc.instrumentType).map(([command, path]) => [command, (given: unknown) => cp({ ...desc, ...optionFields(desc, path, given) })])),
    set: (...options) => (options.length === 0 ? [undefined] : options).reduce(withOptions, buildExtensions(part)),
    connect:    (_dest: BackendNode) => part,
    disconnect: () => part,
    dispose:    () => undefined,

    _as: fields => cp({ ...desc, ...fields }),

    // ── Short names ──────────────────────────────────────────────────────────
    play:   what => typeof what === 'number' ? part.euclidean(what) : part.pattern(what),
    vol:    level => part.volume(level),
    cut:    hz => {
      const fixed = (frequency: number): Partial<PartDescriptor> => ({ _filter: { ...desc._filter, frequency } })
      const changed = setTo(desc, hz, { setting: 'filter', check: validateCut, fixed })
      // Notes without a value have the filter where it was, else at the first one.
      const first = typeof hz === 'string' ? changed._values?.filter?.events[0]?.value : undefined
      return cp({ ...desc, ...changed, ...(typeof first === 'number' && desc._filter?.frequency === undefined ? fixed(first) : {}) })
    },
    vel:    level => {
      const check = (value: unknown): number => validateVolume(value, 'vel')
      const text = typeof level === 'string' ? level : String(check(level))
      return cp({ ...desc, ...valuesFrom(desc, 'velocity', text, check).fields })
    },
    res:    amount => isMovement(amount) ? part.modulate('res', amount) : setting('res', amount, ({ _filter }, value) => ({ _filter: { ..._filter, Q: validateRes(value) } })),
    oct:    octaves => part.octave(octaves),
    echo:   (time = '8.', feedback = 0.4) => repeating(validateDelay(time, feedback, 'echo')),
    crunch: amount => part.distortion(amount),
    crush:  (bits = 8) => part.bit(bits),
    room:   amount => cp({ ...desc, ...appendFx(desc, makeFx('reverb', { mix: wetness(amount, 'room'), size: 0.4 })) }),
    hall:   amount => cp({ ...desc, ...appendFx(desc, makeFx('reverb', { mix: wetness(amount, 'hall'), size: 1, decay: 4 })) }),
    warm:   (amount = 0.5) => cp({ ...desc, ...shaped(desc, warmth(validateSoundAmount(amount, 'warm'))) }),
    thin:   (amount = 0.5) => cp({ ...desc, ...shaped(desc, thinness(validateSoundAmount(amount, 'thin'))) }),
    bright: (amount = 0.5) => cp({ ...desc, ...shaped(desc, brightness(validateSoundAmount(amount, 'bright'))) }),
    punch:  (amount = 0.5) => cp({ ...desc, ...appendFx(desc, punchy(validateSoundAmount(amount, 'punch'))) }),
    smooth: (amount = 0.5) => cp({ ...desc, ...appendFx(desc, smoothed(validateSoundAmount(amount, 'smooth'))) }),
    soft:   (amount = 0.5) => cp({ ...desc, ...appendFx(desc, softened(validateSoundAmount(amount, 'soft'))) }),
    wide:   (amount = 0.5) => part.widen(amount),
    duck:   (source, amount = 0.8) => part.duckWith(trackOf(source), { amount }),
    push:   (ms = 20) => cp({ ...desc, _nudge: -validateNudge(ms, 'push') }),
    lay:    (ms = 20) => cp({ ...desc, _nudge: validateNudge(ms, 'lay') }),
    use:    change => applied(change, buildExtensions(part)),

    // ── Pattern ──────────────────────────────────────────────────────────────
    speed: (n) => {
      const times = validateSpeed(n)
      return cp({ ...desc, ...(times < 0 ? reversed(desc) : {}), ...faster(Math.abs(times)) })
    },
    slow:        (n)     => cp({ ...desc, ...faster(1 / validateSlow(n)) }),
    fast:        (n)     => cp({ ...desc, ...faster(validateFast(n)) }),
    halfTime:    ()      => cp({ ...desc, ...faster(1 / 2) }),
    doubleTime:  ()      => cp({ ...desc, ...faster(2) }),
    tripletTime: ()      => cp({ ...desc, ...faster(3 / 2) }),
    augment:     (n = 2) => cp({ ...desc, ...faster(1 / validateSlow(n, 'augment')) }),
    diminish:    (n = 2) => cp({ ...desc, ...faster(validateFast(n, 'diminish')) }),
    repeat:      (n)     => cp({ ...desc, ...faster(validateRepeat(n)) }),
    rev:         ()      => cp({ ...desc, ...reversed(desc) }),
    retrograde:  ()      => part.rev(),
    euclidean: (hits, steps = 16) => {
      const validated = validateEuclidean(hits, steps)
      return cp({ ...desc, ...keptNotes(desc), _pattern: euclidean(validated.hits, validated.steps) })
    },
    shift: (n) => cp({ ...desc, ...shifted(desc, validateShift(n)) }),
    invert: () => {
      const base = desc._pattern ?? ownPattern(desc.instrumentType)
      if (isPhrase(base)) return cp({ ...desc, ...keptNotes(desc), _pattern: inverted(base) })
      return cp({ ...desc, _pattern: Array.isArray(base)
        ? base.map(v => v ? 0 : 1)
        : (step, bar, seed) => base(step, bar, seed) ? 0 : 1 })
    },
    mask:       (pattern) => cp({ ...desc, _mask: typeof pattern === 'string' ? maskIn(readPhrase(pattern)) : pattern }),
    stutter: (n) => {
      const validated = validateStutter(n)
      if (validated === 0) return cp({ ...desc })
      return cp({ ...desc, _stutter: validated })
    },
    palindrome: () => cp({ ...desc, ...mirrored(desc) }),
    degrade:    (p) => cp({ ...desc, _degrade:   validateDegrade(p) }),
    humanize:   (amt) => cp({ ...desc, _humanize: validateHumanize(amt) }),
    swing:      (amount) => cp({ ...desc, _swing:   validateSwing(amount) }),
    every:      (n, change) => inBars('every', { n: validateEvery(n) }, change),
    fill:       (n, change) => inBars('fill', { n: validateEvery(n, 'fill'), last: true }, change),
    often:      change => inBars('often', { chance: 0.75 }, change),
    sometimes:  change => inBars('sometimes', { chance: 0.5 }, change),
    rarely:     change => inBars('rarely', { chance: 0.25 }, change),
    chunk:      (pieces, change) => cp({ ...desc, _chunks: [...(desc._chunks ?? []), { n: validateEvery(pieces, 'chunk'), change: changing('chunk', change) }] }),
    apply:      (fn) => cp({ ...desc, _applyFn: fn }),
    hits: (...args) => {
      const opts  = args.find((a): a is { of: number } => typeof a === 'object' && 'of' in (a as object))
      const steps = args.filter((a): a is number => typeof a === 'number')
      const total = opts?.of ?? 16
      return cp({ ...desc, ...keptNotes(desc), _pattern: Array.from({ length: total }, (_, i) => steps.includes(i) ? 1 : 0) })
    },
    pattern: (pat) => cp({ ...desc, ...keptNotes(desc), ...patternFields(pat, desc.instrumentType) }),
    stepProb:   (probs)  => cp({ ...desc, _stepProb: validateStepProb(probs) }),
    stretch:    (bars)   => cp({ ...desc, _stretch:  validateStretch(bars) }),
    phase:      (amount) => cp({ ...desc, _phase:    validatePhase(amount) }),
    fromBar:    (n)      => cp({ ...desc, _fromBar:  validateBarNumber(n, 'fromBar') }),
    untilBar:   (n)      => cp({ ...desc, _untilBar: validateBarNumber(n, 'untilBar') }),
    fadeIn:     (bars)   => cp({ ...desc, _fadeInBars:  validateFadeBars(bars, 'fadeIn') }),
    fadeOut:    (bars)   => cp({ ...desc, _fadeOutBars: validateFadeBars(bars, 'fadeOut') }),

    // ── Pitch / notes ─────────────────────────────────────────────────────────
    note:       (pitch)      => cp({ ...desc, ...rhythmOnly, _notes: [validateNote(pitch)] }),
    notes:      (arr)        => cp({ ...desc, ...rhythmOnly, _notes: validateNotes(arr) }),
    scale:      (name, root) => cp({ ...desc, _scale:       validateScale(name, root) }),
    pitch:      semitones    => cp({ ...desc, ...setTo(desc, semitones, { setting: 'pitch', check: validatePitch, fixed: _pitchOffset => ({ _pitchOffset }) }) }),
    octave:     (n)          => cp({ ...desc, _octave:      validateOctave(n) }),
    glide:      time         => setting('glide', time, (_, value) => ({ _glide: validateGlide(value) })),
    dur:        time         => setting('dur', time, (_, value) => ({ _dur: validateDur(value) })),
    mapNotes:   (fn)         => cp({ ...desc, _mapNotesFn:  fn }),

    // ── Timbre ────────────────────────────────────────────────────────────────
    // tone: set the bandpass filter centre frequency (Hz) on instruments that
    // support it (Snare, Snare909). Silently ignored on other instruments.
    tone:    hz => setting('tone', hz, (_, value) => ({ _tone: validateTone(value) })),

    // ── Amplitude ─────────────────────────────────────────────────────────────
    volume:  level => cp({ ...desc, ...setTo(desc, level, { setting: 'volume', check: validateVolume, fixed: _volume => ({ _volume }) }) }),
    attack:  s => envelope('attack', s),
    decay:   s => envelope('decay', s),
    sustain: v => envelope('sustain', v, validateSustain),
    release: s => envelope('release', s),
    duckWith:  (source, { amount, attack, release } = {}) => ducking('duckWith', source, { amount, attack, release }),
    pumpWith:  (source, release) => ducking('pumpWith', source, { release }),
    swellWith: source => ducking('swellWith', source, { mode: 'reverse' }),
    sidechain: (source, opts) => ducking('sidechain', source, opts),

    // ── Tone ──────────────────────────────────────────────────────────────────
    filter:   (freq, q)          => cp({ ...desc, ...withoutValues(desc, 'filter'), ...(q === undefined ? {} : withoutText(desc, 'res')), _filter: { ...desc._filter, ...validateFilter(freq, q) } }),
    lowcut:   hz                 => cp({ ...desc, ...appendFx(desc, makeFx('filter', { type: 'highpass', frequency: validateCut(hz, 'lowcut') })) }),
    eq:       (low, mid, high)   => cp({ ...desc, ...appendFx(desc, makeFx('eq', validateEq(low, mid, high))) }),
    bit:      (bits)             => cp({ ...desc, ...appendFx(desc, makeFx('bitcrusher',  { bits:  validateBit(bits) })) }),
    saturate: (amt)              => cp({ ...desc, ...appendFx(desc, makeFx('saturation',  { drive: validateSaturate(amt) })) }),

    // ── Space ─────────────────────────────────────────────────────────────────
    pan:    position     => cp({ ...desc, ...setTo(desc, position, { setting: 'pan', check: validatePan, fixed: _pan => ({ _pan }) }) }),
    widen:  (amt)        => cp({ ...desc, ...appendFx(desc, makeFx('stereo-widener', { width: 1 + validateWiden(amt) })) }),
    reverb: (wet, opts = {}) => cp({ ...desc, ...appendFx(desc, makeFx('reverb', { mix: validateReverbWet(wet), ...opts })) }),
    delay:  (time, feedback) => repeating(validateDelay(time, feedback)),
    chorus: (depth = 0.5) => cp({ ...desc, ...appendFx(desc, makeFx('chorus',  { depth: validateModDepth(depth,  'chorus') })) }),
    flange: (depth = 0.5) => cp({ ...desc, ...appendFx(desc, makeFx('flanger', { depth: validateModDepth(depth,  'flange') })) }),

    rotary: (speed = 1, depth = 0.5) => cp({ ...desc, ...appendFx(desc, makeFx('rotary', { speed: validateModDepth(speed, 'rotary'), depth: validateModDepth(depth, 'rotary') })) }),

    // Generated from SIMPLE_FX table — distortion, phaser, compressor, limiter, gate.
    // Type-asserted because TypeScript cannot infer individual signatures from the table.
    ...Object.fromEntries(SIMPLE_FX.map(({ method, effectType, toProps }) => [
      method,
      (...args: number[]) => cp({ ...desc, ...appendFx(desc, makeFx(effectType, toProps(...args))) }),
    ])) as Pick<ChainMethods<ChainablePart>, 'distortion' | 'phaser' | 'compressor' | 'limiter' | 'gate'>,

    // ── Routing ───────────────────────────────────────────────────────────────
    send: (bus, amount = 1) => {
      const validated = validateSend(busOf(bus, 'send'), amount)
      return cp({ ...desc, _sends: [...(desc._sends ?? []), validated] })
    },
    to:         bus => cp({ ...desc, _out: busOf(bus, 'to') }),
    mute:       () => cp({ ...desc, _mute:       true }),
    solo:       () => cp({ ...desc, _solo:       true }),
    chokeGroup: (name)       => cp({ ...desc, _chokeGroup: validateChokeGroup(name) }),
    layer:      (...layers) => cp({ ...desc, _layers: [...(desc._layers ?? []), ...layersFrom(desc, layers, () => cp(copyOf(desc)))] }),

    // ── Modulation ────────────────────────────────────────────────────────────
    tremolo: (rate, depth = 0.8) => cp({ ...desc, ...moving(desc, 'volume', perBar(validatePerBar(rate, 'tremolo'), validateModDepth(depth, 'tremolo'), FROM_THE_TOP)) }),
    vibrato: (rate, depth = 0.3) => cp({ ...desc, ...moving(desc, 'pitch',  lfo(validateLfoRate(rate, 'vibrato'), validateBend(depth, 'vibrato', '.vibrato(5, 0.3)'))) }),
    wobble:  (rate, depth = 1)   => cp({ ...desc, ...moving(desc, 'filter', perBar(validatePerBar(rate, 'wobble'),  validateModDepth(depth, 'wobble'))) }),
    autopan: (rate, depth = 0.8) => cp({ ...desc, ...moving(desc, 'pan',    perBar(validatePerBar(rate, 'autopan'), validateModDepth(depth, 'autopan'))) }),
    flutter: (rate = 12)         => cp({ ...desc, ...moving(desc, 'volume', sine(validateLfoRate(rate, 'flutter'), 0.5, FROM_THE_TOP * 2 * Math.PI)) }),
    breathe: (rate = 0.5)        => cp({ ...desc, ...moving(desc, 'volume', perBar(validatePerBar(rate, 'breathe'), 0.4, FROM_THE_TOP)) }),
    drift:   (amt = 0.3)         => cp({ ...desc, ...moving(desc, 'pitch',  ou(LAZY, validateBend(amt, 'drift', '.drift(0.3)'))) }),
    swell:   (bars)              => cp({ ...desc, ...moving(desc, 'volume', ramp(validateSwell(bars))) }),
    modulate: (param, source) => {
      const validatedParam = validateModulateParam(param)
      return cp({ ...desc, ...moving(desc, validatedParam, validateMovement(validatedParam, source)) })
    },

    // ── Meta ──────────────────────────────────────────────────────────────────
    seed:  (n)       => cp({ ...desc, _seed:  validateSeed(n) }),
    name:  (label)   => cp({
      ...desc,
      // A second name makes a second track.
      ...(desc._name === undefined ? {} : { id: uid(desc.instrumentType) }),
      _name: validateLabel(label, 'name'),
    }),
    model: (variant) => {
      const v = validateModel(variant)
      const newType = `${desc.instrumentType}${v}`
      return cp({ ...desc, instrumentType: newType, type: newType, _model: v })
    },
    open: (isOpen = true) => {
      const type = (isOpen === true ? OPENED : CLOSED)[desc.instrumentType] ?? desc.instrumentType
      const changed = { ...desc, instrumentType: type, type }
      if (OPTIONS[type]?.['open'] !== undefined) return cp({ ...changed, ...optionFields(changed, 'open', isOpen) })
      return typeof isOpen === 'boolean' ? cp(changed) : problem('open', isOpen, 'Use true or false.')
    },

    // ── Visual ────────────────────────────────────────────────────────────────
    visual: (override) => cp({ ...desc, _visual: { ...desc._visual, ...override } }),
    color:  (hex)  => cp({ ...desc, _visual: { ...desc._visual, color: validateColor(hex) } }),
    glyph:  (kind) => cp({ ...desc, _visual: { ...desc._visual, glyph: validateGlyph(kind) } }),
    label:  (text) => cp({ ...desc, _visual: { ...desc._visual, label: validateLabel(text, 'label') } }),
  }

  return part
}

// ── defineInstrument ──────────────────────────────────────────────────────────

/**
 * Define a reusable custom instrument factory.
 *
 * Returns a factory function whose output is a `ChainablePart` — fully compatible
 * with `Song` and all chain methods. This is the extensibility contract:
 * third-party packages publish custom instruments that work identically to built-ins.
 *
 * @param _typeName - Stable kebab-case instrument type identifier, e.g. `'reese-bass'`.
 * @param factory   - Function that creates the initial `ChainablePart`.
 * @returns A factory function producing `ChainablePart`.
 *
 * @example
 * ```ts
 * const ReeseBass = defineInstrument('reese-bass', pitch =>
 *   SubSynth(pitch).unison(4).detune(30).volume(0.7)
 * )
 * Song(128, [ReeseBass('C2').wobble(0.5)])
 * ```
 */
export const defineInstrument = <Args extends unknown[], T extends ChainablePart = ChainablePart>(
  _typeName: string,
  factory:   (...args: Args) => T,
): ((...args: Args) => T) => factory

// ── extendPart ────────────────────────────────────────────────────────────────

/**
 * Create a part factory with custom chain methods that survive through all base chain calls.
 *
 * `extendPart` is the public API for the extension pattern used internally by sub-type
 * factories (`SubSynthPart`, `FMSynthPart`, `Bass303Part`). After every base chain method
 * call (`.volume()`, `.reverb()`, etc.) the extensions are re-attached via spread — the
 * custom methods are always present on the result.
 *
 * **Extension contract:**
 * - `buildExtensions` receives the *current* `ChainablePart` and returns plain methods.
 * - Each call to a base chain method produces a new part and re-calls `buildExtensions`.
 * - Extensions compose via spread — no `Object.assign`, no mutation.
 *
 * @param instrumentType  - The instrument type identifier (e.g. `'kick'`, `'reese-bass'`)
 * @param buildExtensions - Called with the current part; returns extra methods to spread
 * @returns A no-arg factory function returning `ChainablePart & Ext`
 *
 * @example
 * ```ts
 * const MyKick = extendPart('kick', (part) => ({
 *   quiet: () => part.volume(0.2),
 *   loud:  () => part.volume(0.95),
 * }))
 *
 * const k = MyKick().quiet().swing(0.1)
 * k.loud   // still present after .swing() ✓
 * ```
 *
 * @see {@link defineInstrument} — define a reusable custom instrument factory
 * @see {@link createPart}       — low-level factory used internally
 */
export const extendPart = <Ext extends Record<string, unknown>>(
  instrumentType:  string,
  buildExtensions: (part: ChainablePart) => Ext,
): (() => ChainablePart & Ext) => {
  const attachExtensions = (base: ChainablePart): ChainablePart & Ext => ({
    ...base,
    ...buildExtensions(base),
  })
  return () => attachExtensions(createPart({ instrumentType }, attachExtensions))
}
