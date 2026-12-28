// Effects for the `effects` list of an instrument. They are plain data: the engine makes the sound.

import type { EffectDescriptor } from '@score/core'
import type {
  AutoPanProps, BitCrusherProps, ChorusProps, CompressorProps, DelayProps, DistortionProps, EQProps, FilterProps, FlangerProps, GateProps, LimiterProps, PhaserProps, ReverbProps, RotaryProps, SaturationProps, StereoWidenerProps,
} from './types.js'

const makeDescriptor = (effectType: string, props: Record<string, unknown>): EffectDescriptor => ({
  _type: 'EffectDescriptor',
  effectType,
  props,
})

/**
 * Repeat the sound as an echo. The command is `.delay()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Delay({ time: '8.', feedback: 0.4, mix: 0.3 })] })
 * ```
 */
export const Delay = (props?: DelayProps): EffectDescriptor => makeDescriptor('delay', props ?? {})

/**
 * Put the sound in a room. The command is `.reverb()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Reverb({ decay: 4, mix: 0.4 })] })
 * ```
 */
export const Reverb = (props?: ReverbProps): EffectDescriptor => makeDescriptor('reverb', props ?? {})

/**
 * Keep some frequencies and take the others away. The command is `.filter()`, which only keeps the lows.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Filter({ type: 'highpass', frequency: 800, Q: 2 })] })
 * ```
 */
export const Filter = (props?: FilterProps): EffectDescriptor => makeDescriptor('filter', props ?? {})

/**
 * Turn loud sounds down, so the track is more even. The command is `.compressor()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Snare909({ effects: [Compressor({ threshold: -18, ratio: 4, attack: 0.01 })] })
 * ```
 */
export const Compressor = (props?: CompressorProps): EffectDescriptor => makeDescriptor('compressor', props ?? {})

/**
 * Make lows, mids and highs louder or quieter. The command is `.eq()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [EQ({ low: 2, mid: -4, high: 3 })] })
 * ```
 */
export const EQ = (props?: EQProps): EffectDescriptor => makeDescriptor('eq', props ?? {})

/**
 * Make the sound rough and loud. The command is `.distortion()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Kick({ effects: [Distortion({ amount: 0.3, mode: 'hard', mix: 0.4 })] })
 * ```
 */
export const Distortion = (props?: DistortionProps): EffectDescriptor => makeDescriptor('distortion', props ?? {})

/**
 * Stop the sound from getting louder than a ceiling. It works at once and adds no delay. Put it last. The command is `.limiter()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Limiter({ ceiling: -3, release: 0.1 })] })
 * ```
 */
export const Limiter = (props?: LimiterProps): EffectDescriptor => makeDescriptor('limiter', props ?? {})

/**
 * Store the sound with fewer bits, like an old sampler or game console. The command is `.bit()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Snare909({ effects: [BitCrusher({ bits: 6, mix: 0.6 })] })
 * ```
 */
export const BitCrusher = (props?: BitCrusherProps): EffectDescriptor => makeDescriptor('bitcrusher', props ?? {})

/**
 * Add copies that are a little late and out of tune, like several players at once. The command is `.chorus()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Chorus({ voices: 4, depth: 0.6, mix: 0.5 })] })
 * ```
 */
export const Chorus = (props?: ChorusProps): EffectDescriptor => makeDescriptor('chorus', props ?? {})

/**
 * Sweep gaps up and down through the sound. The command is `.phaser()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Phaser({ stages: 8, feedback: 0.5 })] })
 * ```
 */
export const Phaser = (props?: PhaserProps): EffectDescriptor => makeDescriptor('phaser', props ?? {})

/**
 * Mix the sound with a copy that is a moment late and moves, which sweeps through it like a jet. The command is `.flange()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Flanger({ depth: 0.5, feedback: 0.6, mix: 0.4 })] })
 * ```
 */
export const Flanger = (props?: FlangerProps): EffectDescriptor => makeDescriptor('flanger', props ?? {})

/**
 * Play the sound through a speaker that turns, as in the cabinet of an electric organ. The command is `.rotary()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Rotary({ speed: 0.2, depth: 0.7 })] })
 * ```
 */
export const Rotary = (props?: RotaryProps): EffectDescriptor => makeDescriptor('rotary', props ?? {})

/**
 * Make the sound wider or narrower between left and right. The command is `.widen()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [StereoWidener({ width: 1.8 })] })
 * ```
 */
export const StereoWidener = (props?: StereoWidenerProps): EffectDescriptor => makeDescriptor('stereo-widener', props ?? {})

/**
 * Turn the sound down whenever it gets quiet, which cuts off tails. The command is `.gate()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Snare909({ effects: [Gate({ threshold: -30, attack: 0.002, release: 0.1 })] })
 * ```
 */
export const Gate = (props?: GateProps): EffectDescriptor => makeDescriptor('gate', props ?? {})

/**
 * Make the sound warmer by pushing it gently, softer than {@link Distortion}. The command is `.saturate()`.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [Saturation({ drive: 0.6, mix: 0.5 })] })
 * ```
 */
export const Saturation = (props?: SaturationProps): EffectDescriptor => makeDescriptor('saturation', props ?? {})

/**
 * Move the sound from side to side. The command is `.autopan()`, which counts in times a bar.
 *
 * @param props - Its options. Each has a default.
 * @returns An effect for the `effects` list of an instrument.
 *
 * @example
 * ```ts
 * Synth({ effects: [AutoPan({ rate: 0.5, depth: 0.7, shape: 'triangle' })] })
 * ```
 */
export const AutoPan = (props?: AutoPanProps): EffectDescriptor => makeDescriptor('autopan', props ?? {})
