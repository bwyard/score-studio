/** Filter shapes. */
export type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'allpass' | 'peaking' | 'lowshelf' | 'highshelf'

/**
 * Configuration props for {@link createFilter}.
 *
 * Controls the filter type and key parameters. The biquad filter covers
 * everything from tone-shaping EQ to resonant synthesis filtering.
 */
export type FilterProps = {
  /** Filter topology. `'lowpass'` cuts highs, `'highpass'` cuts lows, etc. Default `'lowpass'`. */
  readonly type?: FilterType
  /** Cutoff or center frequency in Hz. Default `1000`. */
  readonly frequency?: number
  /** Resonance (Q factor). Higher values create a resonant peak at the cutoff. Default `1`. */
  readonly Q?: number
  /** Gain in dB for peaking and shelf filters. Default `0`. */
  readonly gain?: number
}

/**
 * Configuration props for {@link createDelay}.
 *
 * Controls the delay time, feedback loop amount, and dry/wet blend.
 * Quarter-note delay at 120 BPM = `0.5s`, eighth-note = `0.25s`.
 */
export type DelayProps = {
  /** Delay time in seconds. Default `0.25` (quarter note at 120 BPM). Max `5`. */
  readonly time?: number
  /** Feedback amount `0–0.95`. Higher values create longer echo tails. Clamped to `0.95` to prevent runaway. Default `0.3`. */
  readonly feedback?: number
  /** Wet/dry mix `0–1`. `0` = dry, `1` = fully wet. Default `0.5`. */
  readonly mix?: number
}

/**
 * Configuration props for {@link createReverb}.
 *
 * Controls the reverb tail length and wet/dry blend.
 * Longer decay creates larger perceived spaces — from tight rooms to vast halls.
 */
export type ReverbProps = {
  /** Seconds until the sound is 60 dB quieter. Follows from `size` by default. */
  readonly decay?: number
  /** Size of the room, `0–1`. */
  readonly size?: number
  /** How much faster the highs fade, `0–1`. */
  readonly damp?: number
  /** Wet/dry mix `0–1`. `0` = dry, `1` = fully wet. Default `0.3`. */
  readonly mix?: number
  /**
   * Pre-delay before the reverb tail begins, in seconds. Default `0`.
   * Adds space between the dry signal and the first reflection — 20–40 ms is
   * the sweet spot for deep house and ambient. Range: `0–0.1`.
   */
  readonly preDelay?: number
}

/**
 * Configuration props for {@link createCompressor}.
 *
 * A dynamics compressor reduces the dynamic range of a signal —
 * loud parts are turned down, giving headroom to push the overall level higher.
 */
export type CompressorProps = {
  /** Threshold in dBFS. Compression starts above this level. Default `-24`. */
  readonly threshold?: number
  /** Compression ratio. `4` means 4:1 — 4dB above threshold produces only 1dB output increase. Default `4`. */
  readonly ratio?: number
  /** Knee width in dB. Larger values create a softer, more gradual onset. Default `6`. */
  readonly knee?: number
  /** How much louder it gets afterwards, in dB. Default `0`. */
  readonly makeup?: number
  /** Attack time in seconds. How quickly compression engages. Default `0.003` (3ms). */
  readonly attack?: number
  /** Release time in seconds. How quickly compression disengages. Default `0.25`. */
  readonly release?: number
}

/**
 * Configuration props for {@link createEQ}.
 *
 * Three-band EQ with fixed crossover points — suitable for broad tone-shaping
 * on tracks and buses. Boost to add presence, cut to clean up mud.
 */
export type EQProps = {
  /** Low shelf gain in dB at 320 Hz. Positive = bass boost, negative = bass cut. Default `0`. */
  readonly low?: number
  /** Mid peak gain in dB at 1000 Hz (Q=1). Controls presence and body. Default `0`. */
  readonly mid?: number
  /** High shelf gain in dB at 3200 Hz. Positive = air/brightness, negative = de-essing. Default `0`. */
  readonly high?: number
}

/**
 * Distortion algorithm character.
 *
 * - `'soft'` — smooth, rounded clipping — tube amplifier warmth
 * - `'hard'` — abrupt hard clipping — solid-state grit
 * - `'foldback'` — signal folds back on itself — harsh, aliased industrial character
 */
export type DistortionMode = 'soft' | 'hard' | 'foldback'

/**
 * Configuration props for {@link createDistortion}.
 *
 * Wave-shaping distortion adds harmonic content via nonlinear transfer curves.
 * Low amounts add warmth; high amounts go from crunch to full saturation.
 */
export type DistortionProps = {
  /** Distortion amount `0–1`. `0` = clean, `1` = maximum harmonic content. Default `0.5`. */
  readonly amount?: number
  /** Distortion character — soft tube warmth, hard clip grit, or foldback chaos. Default `'soft'`. */
  readonly mode?: DistortionMode
  /** Wet/dry mix `0–1`. Default `0.5`. */
  readonly mix?: number
}

/**
 * Configuration props for {@link createLimiter}.
 *
 * A true look-ahead limiter prevents any signal from exceeding the ceiling
 * level via gain reduction — no waveform clipping or distortion.
 * Essential on master buses to prevent intersample peaks during playback.
 */
export type LimiterProps = {
  /** Output ceiling in dBFS. Default `-0.3` (leaves -0.3dB headroom for inter-sample peaks). */
  readonly ceiling?: number
  /** Release time in seconds. Default `0.1` (100ms). */
  readonly release?: number
}

/**
 * Configuration props for {@link createStereoWidener}.
 *
 * Controls the stereo width via mid/side gain balance.
 * `0` = mono (center only), `1` = normal stereo, `2` = extra wide (boosted sides).
 */
export type StereoWidenerProps = {
  /** Stereo width `0–2`. `0` = mono, `1` = unity, `2` = maximum width. Default `1.0`. */
  readonly width?: number
}

/**
 * Configuration props for {@link createGate}.
 *
 * A noise gate silences the signal when it falls below the threshold —
 * letting through loud hits while cutting background noise in the gaps.
 * Implemented via extreme-ratio compression as a gate approximation.
 */
export type GateProps = {
  /** Gate threshold in dBFS. Sound below this level is turned down. Default `-40`. */
  readonly threshold?: number
  /** How many dB quieter for each dB below the threshold. Default `10`. */
  readonly ratio?: number
  /** Attack time in seconds — how quickly the gate opens when signal exceeds threshold. Default `0.001` (1ms). */
  readonly attack?: number
  /** Release time in seconds — how quickly the gate closes after the signal drops. Default `0.05`. */
  readonly release?: number
}

/**
 * Configuration props for {@link createChorus}.
 *
 * Chorus thickens a signal by layering slightly delayed, pitch-shifted copies.
 * The result ranges from subtle widening to lush ensemble character.
 *
 * @remarks
 * This implementation uses static delay offsets per voice.
 * Phase 8b will upgrade to true LFO-modulated chorus.
 */
export type ChorusProps = {
  /** How often it goes back and forth, in Hz. Default `0.8`. */
  readonly rate?: number
  /** How far the voices drift, `0–1`. Default `0.5`. */
  readonly depth?: number
  /** Wet/dry mix `0–1`. Default `0.5`. */
  readonly mix?: number
  /** Number of chorus voices `2–4`. More voices = richer, denser texture. Default `3`. */
  readonly voices?: number
}

/**
 * Configuration props for {@link createFlanger}.
 *
 * A flanger mixes a very short delayed copy of the signal with the original,
 * creating comb-filter sweeps with a metallic, jet-plane character.
 *
 * @remarks
 * This implementation uses a fixed delay time.
 * Phase 8b will introduce LFO modulation for the classic time-varying sweep.
 */
export type FlangerProps = {
  /** How often it goes back and forth, in Hz. Default `0.25`. */
  readonly rate?: number
  /** How far the copy drifts, `0–1`. Default `0.5`. */
  readonly depth?: number
  /** Feedback amount `0–0.95`. Higher values = sharper, more metallic resonance. Default `0.5`. */
  readonly feedback?: number
  /** Wet/dry mix `0–1`. Default `0.5`. */
  readonly mix?: number
}

/**
 * Configuration props for {@link createPhaser}.
 *
 * A phaser uses allpass filters to shift the phase of frequency bands,
 * creating sweeping comb-filter notches. Classic on synths, guitars, and pads.
 *
 * @remarks
 * This implementation uses fixed logarithmically-spaced filter frequencies.
 * Phase 8b will introduce true LFO modulation for the classic swooping sweep.
 */
export type PhaserProps = {
  /** How often it goes back and forth, in Hz. Default `1`. */
  readonly rate?: number
  /** How far the notches move, `0–1`. Default `0.5`. */
  readonly depth?: number
  /** Number of allpass filter stages `2–12`. More stages = deeper notches. Default `4`. */
  readonly stages?: number
  /** Feedback amount `0–0.95`. Higher values create more resonant, intense sweeps. Default `0.3`. */
  readonly feedback?: number
}

/**
 * Configuration props for {@link createBitCrusher}.
 *
 * Bit depth reduction creates aliasing and quantization noise —
 * the characteristic crunch of early samplers, game consoles, and lo-fi genres.
 * Lower bit values = more aggressive degradation.
 *
 * @remarks
 * True sample-rate reduction requires an AudioWorklet (Phase 12g).
 * This implementation performs bit-depth reduction via gain-scaling quantization.
 */
export type BitCrusherProps = {
  /** Bit depth `1–16`. `8` = classic 8-bit, `4` = extreme lo-fi crunch. Default `8`. */
  readonly bits?: number
  /** Wet/dry mix `0–1`. `0` = clean, `1` = fully crushed. Default `1.0`. */
  readonly mix?: number
}

/**
 * Configuration props for {@link createSaturation}.
 *
 * Saturation adds harmonic overtones to the signal — higher drive produces
 * more overtones, increasing warmth and perceived loudness.
 */
export type SaturationProps = {
  /** Saturation drive amount `0–1`. `0` = clean, `1` = heavily saturated. Default `0.3`. */
  readonly drive?: number
  /** Wet/dry mix `0–1`. `0` = dry signal only, `1` = fully saturated. Default `0.5`. */
  readonly mix?: number
}

/**
 * LFO waveform shape for the auto-pan modulation.
 *
 * - `'sine'` — smooth sinusoidal sweep, classic panning effect
 * - `'triangle'` — linear ramp between left/right, sharper transitions
 */
export type AutoPanShape = 'sine' | 'triangle'

/**
 * Configuration props for {@link createAutoPan}.
 *
 * AutoPan creates rhythmic stereo movement by scheduling a series of
 * pan position ramps that approximate a continuous LFO modulation.
 */
export type AutoPanProps = {
  /** LFO rate in Hz. `0.5` = one full cycle per 2 seconds. Default `0.5`. */
  readonly rate?: number
  /** Pan depth `0–1`. `0` = no movement, `1` = full left-to-right swing. Default `0.8`. */
  readonly depth?: number
  /** LFO waveform shape. Default `'sine'`. */
  readonly shape?: AutoPanShape
}
