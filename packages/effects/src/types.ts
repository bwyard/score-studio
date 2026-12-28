// The comments here are the options in docs/functions.md. Tests play every default and both ends of every range.

/** What a filter keeps of the sound. */
export type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'allpass' | 'peaking' | 'lowshelf' | 'highshelf'

/** Options of {@link Filter}. */
export type FilterProps = {
  /**
   * What it keeps: `'lowpass'` the lows, `'highpass'` the highs, `'bandpass'` only what is around the frequency, and
   * `'notch'` everything else. `'peaking'`, `'lowshelf'` and `'highshelf'` make a part of the sound louder or quieter by `gain`.
   * `'allpass'` keeps everything and only delays some of it, for use next to the plain sound.
   *
   * @defaultValue 'lowpass'
   */
  readonly type?: FilterType
  /**
   * Where it works, in Hz. From 20 to 20000.
   *
   * @defaultValue 1000
   */
  readonly frequency?: number
  /**
   * How much it boosts the sound just at the frequency, in decibels, for `'lowpass'` and `'highpass'`. For the others, how
   * narrow it is, and 1 without it. The shelves do not use it. From 0 to 30. No boost without it.
   */
  readonly Q?: number
  /**
   * How much louder, in decibels, for `'peaking'` and the shelves. From -40 to 40.
   *
   * @defaultValue 0
   */
  readonly gain?: number
}

/** Options of {@link Delay}. */
export type DelayProps = {
  /**
   * Time between the echoes: seconds, or a note length such as `'8n'`, `'8.'` for dotted or `'8t'` for a triplet. From 0 to 5.
   *
   * @defaultValue 0.25
   */
  readonly time?: number | string
  /**
   * How much of each echo is repeated again. From 0 to 0.95.
   *
   * @defaultValue 0.3
   */
  readonly feedback?: number
  /**
   * How much of the echo to hear. 0 is only the plain sound, 1 only the echo. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly mix?: number
}

/** Options of {@link Reverb}. */
export type ReverbProps = {
  /** Seconds until the room is silent. From 0.05 to 30. Without it, a larger `size` rings for longer. */
  readonly decay?: number
  /**
   * How large the room is. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly size?: number
  /**
   * How much faster the highs fade than the lows, as with carpet and curtains. From 0 to 1.
   *
   * @defaultValue 0.4
   */
  readonly damp?: number
  /**
   * How much of the room to hear. 0 is only the plain sound, 1 only the room. From 0 to 1.
   *
   * @defaultValue 0.3
   */
  readonly mix?: number
  /**
   * Seconds before the room answers. A little keeps the sound itself clear. From 0 to 0.5.
   *
   * @defaultValue 0
   */
  readonly preDelay?: number
}

/** Options of {@link Compressor}. */
export type CompressorProps = {
  /**
   * The level it starts at, in decibels. From -120 to 0.
   *
   * @defaultValue -24
   */
  readonly threshold?: number
  /**
   * How strong it is. With 4, a sound 4 dB above the threshold comes out 1 dB above it. From 1 to 100.
   *
   * @defaultValue 4
   */
  readonly ratio?: number
  /**
   * How gradually it starts around the threshold, in decibels. From 0 to 40.
   *
   * @defaultValue 6
   */
  readonly knee?: number
  /**
   * How much louder everything gets afterwards, in decibels. From 0 to 40.
   *
   * @defaultValue 0
   */
  readonly makeup?: number
  /**
   * Seconds it takes to turn a loud sound down. A longer one lets the start of a hit through. From 0 to 5.
   *
   * @defaultValue 0.003
   */
  readonly attack?: number
  /**
   * Seconds it takes to let go again. From 0 to 5.
   *
   * @defaultValue 0.25
   */
  readonly release?: number
}

/** Options of {@link EQ}. */
export type EQProps = {
  /**
   * How much louder the lows get, below about 320 Hz, in decibels. From -40 to 40.
   *
   * @defaultValue 0
   */
  readonly low?: number
  /**
   * How much louder the mids get, around 1000 Hz, in decibels. From -40 to 40.
   *
   * @defaultValue 0
   */
  readonly mid?: number
  /**
   * How much louder the highs get, above about 3200 Hz, in decibels. From -40 to 40.
   *
   * @defaultValue 0
   */
  readonly high?: number
}

/** How a distortion bends the sound. */
export type DistortionMode = 'soft' | 'hard' | 'foldback'

/** Options of {@link Distortion}. */
export type DistortionProps = {
  /**
   * How much. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly amount?: number
  /**
   * `'soft'` rounds the peaks like a tube, `'hard'` cuts them off, and `'foldback'` folds them back, which is harsh and metallic.
   *
   * @defaultValue 'soft'
   */
  readonly mode?: DistortionMode
  /**
   * How much of the distorted sound to hear. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly mix?: number
}

/** Options of {@link Limiter}. */
export type LimiterProps = {
  /**
   * The loudest it can get, in decibels. From -60 to 0.
   *
   * @defaultValue -0.3
   */
  readonly ceiling?: number
  /**
   * Seconds it takes to let go again. From 0 to 5.
   *
   * @defaultValue 0.1
   */
  readonly release?: number
}

/** Options of {@link StereoWidener}. */
export type StereoWidenerProps = {
  /**
   * How wide. 0 puts everything in the middle, 1 changes nothing, 2 is as wide as it gets. From 0 to 2.
   *
   * @defaultValue 1
   */
  readonly width?: number
}

/** Options of {@link Gate}. */
export type GateProps = {
  /**
   * Sound below this level is turned down, in decibels. From -120 to 0.
   *
   * @defaultValue -40
   */
  readonly threshold?: number
  /**
   * How strongly. With 10, a sound 1 dB below the threshold comes out 10 dB below it. From 1 to 100.
   *
   * @defaultValue 10
   */
  readonly ratio?: number
  /**
   * Seconds it takes to open when the sound gets loud. From 0 to 5.
   *
   * @defaultValue 0.001
   */
  readonly attack?: number
  /**
   * Seconds it takes to close afterwards. From 0 to 5.
   *
   * @defaultValue 0.05
   */
  readonly release?: number
}

/** Options of {@link Chorus}. */
export type ChorusProps = {
  /**
   * How often the voices go back and forth, in times a second. From 0 to 50.
   *
   * @defaultValue 0.8
   */
  readonly rate?: number
  /**
   * How far they drift out of tune. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly depth?: number
  /**
   * How much of the voices to hear. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly mix?: number
  /**
   * How many voices. More is thicker. From 2 to 4.
   *
   * @defaultValue 3
   */
  readonly voices?: number
}

/** Options of {@link Flanger}. */
export type FlangerProps = {
  /**
   * How often it goes back and forth, in times a second. From 0 to 50.
   *
   * @defaultValue 0.25
   */
  readonly rate?: number
  /**
   * How far the copy drifts. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly depth?: number
  /**
   * How metallic it sounds. From 0 to 0.95.
   *
   * @defaultValue 0.5
   */
  readonly feedback?: number
  /**
   * How much of the copy to hear. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly mix?: number
}

/** Options of {@link Rotary}. */
export type RotaryProps = {
  /**
   * How fast the speaker turns. From 0 to 1. 0 is 48 turns a minute, 1 is 400.
   *
   * @defaultValue 1
   */
  readonly speed?: number
  /**
   * How much softer and duller it gets when it points away. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly depth?: number
  /**
   * How much of the speaker to hear. From 0 to 1.
   *
   * @defaultValue 1
   */
  readonly mix?: number
}

/** Options of {@link Phaser}. */
export type PhaserProps = {
  /**
   * How often it goes back and forth, in times a second. From 0 to 50.
   *
   * @defaultValue 1
   */
  readonly rate?: number
  /**
   * How far it moves. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly depth?: number
  /**
   * How many filters it has. More of them take more out of the sound. From 2 to 12.
   *
   * @defaultValue 4
   */
  readonly stages?: number
  /**
   * How much the sweep whistles. From 0 to 0.95.
   *
   * @defaultValue 0.3
   */
  readonly feedback?: number
  /**
   * How much of the moved sound to hear. The sweep is strongest at 0.5. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly mix?: number
}

/** Options of {@link BitCrusher}. */
export type BitCrusherProps = {
  /**
   * How many bits are left. 8 is an old sampler, 4 hardly holds together. From 1 to 32.
   *
   * @defaultValue 8
   */
  readonly bits?: number
  /**
   * How much of the crushed sound to hear. From 0 to 1.
   *
   * @defaultValue 1
   */
  readonly mix?: number
}

/** Options of {@link Saturation}. */
export type SaturationProps = {
  /**
   * How hard it is pushed. From 0 to 1.
   *
   * @defaultValue 0.3
   */
  readonly drive?: number
  /**
   * How much of the saturated sound to hear. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly mix?: number
}

/** How a sound moves from side to side: `'sine'` slows down at the ends, `'triangle'` does not. */
export type AutoPanShape = 'sine' | 'triangle'

/** Options of {@link AutoPan}. */
export type AutoPanProps = {
  /**
   * How often it goes from side to side and back, in times a second. From 0 to 50.
   *
   * @defaultValue 1
   */
  readonly rate?: number
  /**
   * How far it goes. 1 reaches both sides. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly depth?: number
  /**
   * `'sine'` slows down at the sides, `'triangle'` moves evenly.
   *
   * @defaultValue 'sine'
   */
  readonly shape?: AutoPanShape
}
