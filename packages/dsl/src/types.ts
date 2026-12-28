import type { AudioComponent, EffectDescriptor } from '@score/core'
import type { InstrumentType } from '@score/instruments'

// ── Options of instruments ────────────────────────────────────────────────────
// The comments here are the options in docs/commands.md. Tests play the defaults and ranges of all that shape the sound.

/** What every instrument takes. */
type Common = {
  /** How loud, as in `.vol()`. Live songs and `.set()` take 0 to 2. Its usual volume without it. */
  readonly volume?: number
  /** Effects, in the order they work, e.g. `[Delay(), Reverb({ mix: 0.2 })]`. A live song has commands for them, such as `.room()`. None without it. */
  readonly effects?: ReadonlyArray<EffectDescriptor>
}

type Drum = Common & {
  /** Its hits, one number for each 16th: 1 is a hit and 0 a rest. A shorter list repeats. Its usual pattern without it. */
  readonly pattern?: number[]
}

type Melodic = Common & {
  /** Its notes, one for each 16th: a name such as `'c3'`, 1 for its usual note and 0 for a rest. A shorter list repeats. Its usual pattern without it. */
  readonly pattern?: (number | string)[]
}

/** The four plain waves. */
type Waveform = 'sine' | 'triangle' | 'square' | 'sawtooth'

/** Options of {@link Kick}. */
export type KickProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60. Without it that is 0.25 more than `pitchDrop`.
   *
   * @defaultValue 0.35
   */
  readonly decay?: number
  /** The sound of the drum itself. */
  readonly synth?: {
    /**
     * The pitch it falls to, in Hz. From 1 to 20000.
     *
     * @defaultValue 50
     */
    readonly frequency?: number
    /**
     * Seconds it takes to fall there. From 0 to 60.
     *
     * @defaultValue 0.1
     */
    readonly pitchDrop?: number
  }
}

/** Options of {@link Snare}. */
export type SnareProps = Drum & {
  /**
   * Seconds the rattle lasts. From 0 to 60.
   *
   * @defaultValue 0.12
   */
  readonly decay?: number
  /**
   * How bright the rattle is, in Hz. From 20 to 20000.
   *
   * @defaultValue 5000
   */
  readonly tone?: number
}

/** Options of {@link HiHat}. */
export type HiHatProps = Drum & {
  /**
   * `true` lets it ring.
   *
   * @defaultValue false
   */
  readonly open?: boolean
  /**
   * Seconds it lasts. From 0 to 60. An open one has 0.3 without it.
   *
   * @defaultValue 0.08
   */
  readonly decay?: number
}

/** How a sound swells and dies away. */
type Envelope = {
  /** Seconds until it is at its highest. From 0 to 60. */
  readonly attack?: number
  /** Seconds until it has fallen to `sustain`. From 0 to 60. */
  readonly decay?: number
  /** Where it stays while the note is held, next to its highest. From 0 to 1. */
  readonly sustain?: number
  /** Seconds it takes to end after the note. From 0 to 60. */
  readonly release?: number
}

/** Options of {@link Kick808}. */
export type Kick808DSLProps = Drum & {
  /**
   * The pitch it starts at, in Hz. From 0 to 20000.
   *
   * @defaultValue 70
   */
  readonly startFreq?: number
  /**
   * The pitch it falls to, in Hz. From 0 to 20000.
   *
   * @defaultValue 49.6
   */
  readonly endFreq?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.1
   */
  readonly pitchFall?: number
  /**
   * Seconds it rings. From 0 to 60.
   *
   * @defaultValue 1.4
   */
  readonly decay?: number
  /**
   * How hard it is distorted. From 0 to 50.
   *
   * @defaultValue 0
   */
  readonly drive?: number
}

/** Options of {@link Kick909}. */
export type Kick909DSLProps = Drum & {
  /**
   * The pitch it starts at, in Hz. From 0 to 20000.
   *
   * @defaultValue 290
   */
  readonly startFreq?: number
  /**
   * The pitch it falls to, in Hz. From 0 to 20000.
   *
   * @defaultValue 56
   */
  readonly endFreq?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.15
   */
  readonly pitchFall?: number
  /**
   * Seconds it rings. From 0 to 60.
   *
   * @defaultValue 0.65
   */
  readonly decay?: number
  /**
   * How loud the click at the start is. From 0 to 4.
   *
   * @defaultValue 0.25
   */
  readonly clickLevel?: number
  /**
   * Seconds the click lasts. From 0 to 60.
   *
   * @defaultValue 0.01
   */
  readonly clickDecay?: number
}

/** Options of {@link KickHardstyle}. */
export type KickHardstyleProps = Drum & {
  /**
   * The pitch it starts at, in Hz. From 0 to 20000.
   *
   * @defaultValue 420
   */
  readonly startFreq?: number
  /**
   * The pitch it falls to, in Hz. From 0 to 20000.
   *
   * @defaultValue 52
   */
  readonly endFreq?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.12
   */
  readonly pitchFall?: number
  /**
   * Seconds it rings. From 0 to 60.
   *
   * @defaultValue 0.42
   */
  readonly decay?: number
  /**
   * How hard it is distorted. From 0 to 50.
   *
   * @defaultValue 5
   */
  readonly drive?: number
}

/** Options of {@link KickHardcore}. */
export type KickHardcoreProps = Drum & {
  /**
   * The pitch it starts at, in Hz. From 0 to 20000.
   *
   * @defaultValue 900
   */
  readonly startFreq?: number
  /**
   * The pitch it falls to, in Hz. From 0 to 20000.
   *
   * @defaultValue 58
   */
  readonly endFreq?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.09
   */
  readonly pitchFall?: number
  /**
   * Seconds it rings. From 0 to 60.
   *
   * @defaultValue 0.32
   */
  readonly decay?: number
  /**
   * How hard it is distorted. From 0 to 50.
   *
   * @defaultValue 14
   */
  readonly drive?: number
}

/** Options of {@link Hihat808}. */
export type Hihat808DSLProps = Drum & {
  /**
   * `true` lets it ring.
   *
   * @defaultValue false
   */
  readonly open?: boolean
  /**
   * Seconds it lasts. From 0 to 60. An open one has 0.3 without it.
   *
   * @defaultValue 0.08
   */
  readonly decay?: number
}

/** Options of {@link HihatOpen808}. */
export type HihatOpen808DSLProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.3
   */
  readonly decay?: number
}

/** Options of {@link Snare909}. */
export type Snare909DSLProps = Drum & {
  /**
   * Seconds the drum itself lasts. From 0 to 60.
   *
   * @defaultValue 0.18
   */
  readonly toneDecay?: number
  /**
   * Seconds the rattle lasts. From 0 to 60.
   *
   * @defaultValue 0.28
   */
  readonly noiseDecay?: number
  /**
   * How much of the drum to hear next to the rattle. 1 is only the drum. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly toneNoiseRatio?: number
  /**
   * How bright the rattle is, in Hz. From 20 to 20000.
   *
   * @defaultValue 6500
   */
  readonly tone?: number
}

/** Options of {@link Clap909}. */
export type Clap909Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.6
   */
  readonly decay?: number
  /**
   * How bright it is, in Hz. From 100 to 20000. Live songs and `.set()` take 20 to 20000. Less than 100 sounds the same.
   *
   * @defaultValue 1150
   */
  readonly tone?: number
}

/** Options of {@link Hihat909}. */
export type Hihat909Props = Drum & {
  /**
   * `true` lets it ring.
   *
   * @defaultValue false
   */
  readonly open?: boolean
  /**
   * Seconds it lasts. From 0 to 60. An open one has 0.6 without it.
   *
   * @defaultValue 0.12
   */
  readonly decay?: number
}

/** Options of {@link HihatOpen909}. */
export type HihatOpen909Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.6
   */
  readonly decay?: number
}

/** Options of {@link Crash}. */
export type CrashProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 1.2
   */
  readonly decay?: number
}

/** Options of {@link Ride}. */
export type RideProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 1.3
   */
  readonly decay?: number
  /**
   * How much of its tones to hear next to the hiss. 1 is only the tones. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly bell?: number
}

/** Options of {@link Tom}. */
export type TomProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.5
   */
  readonly decay?: number
  /**
   * How many semitones above its pitch it starts. From -48 to 48.
   *
   * @defaultValue 5
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.2
   */
  readonly pitchFall?: number
}

/** Options of {@link Conga}. */
export type CongaProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.21
   */
  readonly decay?: number
  /**
   * How many semitones above its pitch it starts. From -48 to 48.
   *
   * @defaultValue 4
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.012
   */
  readonly pitchFall?: number
}

/** Options of {@link Rimshot}. */
export type RimshotProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.1
   */
  readonly decay?: number
}

/** Options of {@link Shaker}. */
export type ShakerProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.08
   */
  readonly decay?: number
}

/** Options of {@link Tambourine}. */
export type TambourineProps = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.17
   */
  readonly decay?: number
}

/** Options of {@link Snare808}. */
export type Snare808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.23
   */
  readonly decay?: number
  /**
   * Which of its two tones is louder. From 0 to 1. 0 is the low one, 1 the high one.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
  /**
   * How loud the rattle is. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly snappy?: number
}

/** Options of {@link Clap808}. */
export type Clap808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.7
   */
  readonly decay?: number
  /**
   * How bright it is, in Hz. From 100 to 20000. Live songs and `.set()` take 20 to 20000. Less than 100 sounds the same.
   *
   * @defaultValue 1250
   */
  readonly tone?: number
}

/** Options of {@link Tom808}. */
export type Tom808Props = Drum & {
  /**
   * Which of the three toms.
   *
   * @defaultValue 'mid'
   */
  readonly sound?: 'low' | 'mid' | 'high'
  /**
   * Seconds it lasts. From 0 to 60. A low one has 0.6 without it, and a high one 0.3.
   *
   * @defaultValue 0.4
   */
  readonly decay?: number
  /**
   * How many semitones above its pitch it starts. From -48 to 48.
   *
   * @defaultValue 0.5
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.25
   */
  readonly pitchFall?: number
}

/** Options of {@link Conga808}. */
export type Conga808Props = Drum & {
  /**
   * Which of the three congas.
   *
   * @defaultValue 'mid'
   */
  readonly sound?: 'low' | 'mid' | 'high'
  /**
   * Seconds it lasts. From 0 to 60. A low one has 0.53 without it, and a high one 0.24.
   *
   * @defaultValue 0.27
   */
  readonly decay?: number
  /**
   * How many semitones above its pitch it starts. From -48 to 48.
   *
   * @defaultValue 0.05
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to fall there. From 0 to 60.
   *
   * @defaultValue 0.1
   */
  readonly pitchFall?: number
}

/** Options of {@link Rimshot808}. */
export type Rimshot808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.013
   */
  readonly decay?: number
}

/** Options of {@link Claves808}. */
export type Claves808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.036
   */
  readonly decay?: number
}

/** Options of {@link Maracas808}. */
export type Maracas808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.03
   */
  readonly decay?: number
}

/** Options of {@link Cymbal808}. */
export type Cymbal808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 2.2
   */
  readonly decay?: number
  /**
   * How much of the highs is heard next to the lows. From 0 to 1.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
}

/** Options of {@link Cowbell808}. */
export type Cowbell808Props = Drum & {
  /**
   * Seconds it lasts. From 0 to 60.
   *
   * @defaultValue 0.55
   */
  readonly decay?: number
  /**
   * How bright it is, in Hz. From 100 to 20000. Live songs and `.set()` take 20 to 20000. Less than 100 sounds the same.
   *
   * @defaultValue 850
   */
  readonly tone?: number
  /**
   * How much it sounds like one note. From 0.1 to 30.
   *
   * @defaultValue 4.5
   */
  readonly q?: number
}

/** Options of {@link Synth}. */
export type SynthDSLProps = Melodic & {
  /**
   * The wave it plays.
   *
   * @defaultValue 'sawtooth'
   */
  readonly wave?: Waveform
  /**
   * The pitch of a note without a name, in Hz. From 1 to 20000.
   *
   * @defaultValue 440
   */
  readonly frequency?: number
  /**
   * How loud it is, as `volume`: 0 or more. Live songs and `.set()` take 0 to 2. With both, they are multiplied.
   *
   * @defaultValue 0.25
   */
  readonly gain?: number
  /** Notes from {@link Sequence}, instead of `pattern`. None without it. */
  readonly sequence?: string[]
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.005, decay: 0.08, sustain: 0.7, release: 0.05 }`
   */
  readonly envelope?: Envelope
  /** Takes some of the sound away. No filter without it. */
  readonly filter?: {
    /**
     * What it keeps: `'lowpass'` the lows, `'highpass'` the highs, `'bandpass'` only what is around the frequency.
     *
     * @defaultValue 'lowpass'
     */
    readonly type?: 'lowpass' | 'highpass' | 'bandpass'
    /**
     * Where it works, in Hz. From 1 to 20000. Live songs and `.set()` take 20 to 20000.
     *
     * @defaultValue 2000
     */
    readonly frequency?: number
    /**
     * How much it boosts the sound just there, in decibels. From -30 to 30. For `'bandpass'` it is how narrow that is, from 0.01 to 100. Live songs and `.set()` take -30 to 100, and the command 0.1 to 30. More than 30 sounds the same for the others.
     *
     * @defaultValue 1
     */
    readonly Q?: number
  }
}

/** Options of {@link Sample}. */
export type SampleProps = Drum & {
  /** The sound file, from the folder the song is in. WAV, AIFF, FLAC, MP3 and Ogg Vorbis work. */
  readonly path: string
  /**
   * How fast it plays. 2 is twice as fast and an octave higher, or as high as ever with `keyLock`. From 0.01 to 100.
   *
   * @defaultValue 1
   */
  readonly rate?: number
  /**
   * The bars it lasts, at every tempo: `2` for a loop of two bars. It keeps its pitch, and starts again when it is over
   * unless you give it a pattern. A `rate` of 2 makes it twice as short. To change it from bar to bar, give it a pattern. From 0.0625 to 1024. It is as long as the file without it.
   */
  readonly fit?: number
  /**
   * `true` keeps the pitch when the speed changes, and the speed when the pitch does, as key lock on a DJ player. `false`
   * plays it as a record. With `fit` it is on unless you say `false`.
   *
   * @defaultValue false
   */
  readonly keyLock?: boolean
  /**
   * `true` plays it over and over until the next hit.
   *
   * @defaultValue false
   */
  readonly loop?: boolean
  /**
   * Seconds it takes to fade in. From 0 to 60.
   *
   * @defaultValue 0
   */
  readonly attack?: number
  /** Seconds it takes to fall to the level of `sustain`, or to silence. From 0 to 60. It stays at full level without it, or takes 0.1 when there is a `sustain`. */
  readonly decay?: number
  /** The level it falls to. From 0 to 1. With a `decay` it falls to silence without it. */
  readonly sustain?: number
  /** Seconds it fades out for: at the end of the file, or after the time of `.dur()`. From 0 to 60. It stops at once without it. */
  readonly release?: number
}

/** Options of {@link Theremin}. */
export type ThereminDSLProps = Common & {
  /**
   * The pitch it plays, e.g. `'c4'`.
   *
   * @defaultValue 'a4'
   */
  readonly note?: string
  /**
   * How often its pitch goes up and down, in times a second. From 0 to 100.
   *
   * @defaultValue 5
   */
  readonly vibratoRate?: number
  /**
   * How far, in Hz. From 0 to 2000.
   *
   * @defaultValue 8
   */
  readonly vibratoDepth?: number
  /**
   * How loud it is, as `volume`: 0 or more. Live songs and `.set()` take 0 to 2. With both, they are multiplied.
   *
   * @defaultValue 0.17
   */
  readonly gain?: number
}

/** Options of {@link Sax}. */
export type SaxDSLProps = Melodic & {
  /**
   * The pitch of a note without a name, e.g. `'c4'`.
   *
   * @defaultValue 'a4'
   */
  readonly note?: string
  /**
   * How loud it is, as `volume`: 0 or more. Live songs and `.set()` take 0 to 2. With both, they are multiplied.
   *
   * @defaultValue 0.8
   */
  readonly gain?: number
  /** Seconds each note is held, as in `.dur()`. Live songs and `.set()` take 0 to 60. Its usual length without it. */
  readonly duration?: number
}

/** Options of {@link SubSynth}. */
export type SubSynthDSLProps = Melodic & {
  /**
   * The wave it plays.
   *
   * @defaultValue 'sawtooth'
   */
  readonly wave?: Waveform
  /**
   * The pitch of a note without a name, in Hz. From 1 to 20000.
   *
   * @defaultValue 220
   */
  readonly frequency?: number
  /**
   * How far apart the outermost waves are tuned, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 8
   */
  readonly detune?: number
  /**
   * Pairs of waves that play together: 1, 2 or 4.
   *
   * @defaultValue 1
   */
  readonly unison?: 1 | 2 | 4
  /** The filter each note goes through. */
  readonly filter?: {
    /**
     * What it keeps: `'lowpass'` the lows, `'highpass'` the highs, `'bandpass'` only what is around the frequency.
     *
     * @defaultValue 'lowpass'
     */
    readonly type?: 'lowpass' | 'highpass' | 'bandpass'
    /**
     * Where it works, in Hz. From 1 to 20000. Live songs and `.set()` take 20 to 20000.
     *
     * @defaultValue 800
     */
    readonly frequency?: number
    /**
     * How much it boosts the sound just there, in decibels. From -30 to 30. For `'bandpass'` it is how narrow that is, from 0.01 to 100. Live songs and `.set()` take -30 to 100, and the command 0.1 to 30. More than 30 sounds the same for the others.
     *
     * @defaultValue 1
     */
    readonly Q?: number
    /**
     * How far it opens at the start of each note, in Hz. From 0 to 20000.
     *
     * @defaultValue 800
     */
    readonly envDepth?: number
    /**
     * When it opens and closes.
     *
     * @defaultValue `{ attack: 0.01, decay: 0.3, sustain: 0.3, release: 0.3 }`
     */
    readonly adsr?: Envelope
  }
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.3 }`
   */
  readonly adsr?: Envelope
}

/** One of the six waves of {@link FM6}. */
export type Operator = Envelope & {
  /** Its pitch as a multiple of the note. From 0 to 32. Whole numbers sound like a string, others like metal. */
  readonly ratio?: number
  /** How far it is out of tune, in hundredths of a semitone. From -1200 to 1200. */
  readonly detune?: number
  /** A pitch in Hz that stays the same for every note, instead of `ratio`: the one that is written last counts. From 0.1 to 20000. Without it, its pitch follows the note. */
  readonly fixed?: number
  /** How loud it is, or how far it bends the ones it is connected to. From 0 to 1. */
  readonly level?: number
  /** Its shape: `'half'` is a sine with silence in place of its lower half, `'full'` one with that half turned up. */
  readonly wave?: 'sine' | 'half' | 'full' | 'triangle'
}

/** Options of {@link FM6}. */
export type FM6Props = Melodic & {
  /**
   * The sound to start from. It decides what every other option is without it.
   *
   * @defaultValue 'epiano'
   */
  readonly sound?: 'epiano' | 'bell' | 'bass' | 'organ' | 'brass' | 'pluck'
  /**
   * How the six are connected, with the numbers that the DX7 has: 5 is three pairs, 1 is a stack of two and one of four, 32 is all six side by side. From 1 to 32. A whole number.
   *
   * @defaultValue 5
   */
  readonly algorithm?: number
  /**
   * How far a wave at `level` 1 bends another, so how bright all of it is. From 0 to 40.
   *
   * @defaultValue 5
   */
  readonly modIndex?: number
  /**
   * How far one wave bends itself. From 0 to 7. Up to 1.5 it gets close to a sawtooth, and from 3 on it turns into noise.
   *
   * @defaultValue 0
   */
  readonly feedback?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * How far from its pitch a note starts, in semitones. From -48 to 48.
   *
   * @defaultValue 0
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to get to its pitch from there. From 0 to 60.
   *
   * @defaultValue 0.05
   */
  readonly pitchFall?: number
  /**
   * How each note swells and dies away, on top of the envelopes of the six.
   *
   * @defaultValue `{ attack: 0.002, decay: 0.5, sustain: 1, release: 0.3 }`
   */
  readonly envelope?: Envelope
  /**
   * The first operator: one wave with its own pitch and envelope.
   *
   * @defaultValue `{ ratio: 1, detune: 0, level: 1, attack: 0.001, decay: 9, sustain: 0, release: 0.3, wave: 'sine' }`
   */
  readonly op1?: Operator
  /**
   * Operator 2, with the same options as `op1`.
   *
   * @defaultValue `{ ratio: 14, detune: 0, level: 0.08, attack: 0.001, decay: 0.6, sustain: 0, release: 0.3, wave: 'sine' }`
   */
  readonly op2?: Operator
  /**
   * Operator 3, with the same options as `op1`.
   *
   * @defaultValue `{ ratio: 1, detune: 3, level: 0.8, attack: 0.001, decay: 9, sustain: 0, release: 0.3, wave: 'sine' }`
   */
  readonly op3?: Operator
  /**
   * Operator 4, with the same options as `op1`.
   *
   * @defaultValue `{ ratio: 1, detune: 0, level: 0.4, attack: 0.001, decay: 12, sustain: 0, release: 0.3, wave: 'sine' }`
   */
  readonly op4?: Operator
  /**
   * Operator 5, with the same options as `op1`.
   *
   * @defaultValue `{ ratio: 1, detune: -4, level: 0.6, attack: 0.001, decay: 7, sustain: 0, release: 0.3, wave: 'sine' }`
   */
  readonly op5?: Operator
  /**
   * Operator 6, with the same options as `op1`.
   *
   * @defaultValue `{ ratio: 1, detune: 4, level: 0.3, attack: 0.001, decay: 8, sustain: 0, release: 0.3, wave: 'sine' }`
   */
  readonly op6?: Operator
}

/** Options of {@link FMSynth}. */
export type FMSynthDSLProps = Melodic & {
  /**
   * The pitch of a note without a name, in Hz. From 1 to 20000.
   *
   * @defaultValue 220
   */
  readonly frequency?: number
  /**
   * As `.ratio()`: how much higher the wave you do not hear is. From 0 to 32.
   *
   * @defaultValue 1.273
   */
  readonly modRatio?: number
  /**
   * As `.modIndex()`: how bright it is. From 0 to 40.
   *
   * @defaultValue 3
   */
  readonly modIndex?: number
  /**
   * As `.feedback()`: how rough it is. From 0 to 1.
   *
   * @defaultValue 0
   */
  readonly feedback?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.3 }`
   */
  readonly ampAdsr?: Envelope
  /**
   * When each note is bright.
   *
   * @defaultValue `{ attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.3 }`
   */
  readonly modAdsr?: Envelope
  /**
   * How loud it is, as `volume`: 0 or more. Live songs and `.set()` take 0 to 2. With both, they are multiplied.
   *
   * @defaultValue 0.25
   */
  readonly gain?: number
}

/** Options of {@link Bass303}. */
export type Bass303Props = Melodic & {
  /**
   * The wave it plays. A square one sounds hollow.
   *
   * @defaultValue 'sawtooth'
   */
  readonly wave?: 'sawtooth' | 'square'
  /**
   * The filter it goes through. `'diode'` is that of a TB-303: softer above the cutoff, and it squeals in another way.
   *
   * @defaultValue 'lowpass'
   */
  readonly filterType?: 'lowpass' | 'diode'
  /**
   * As `.cutoff()`: where the filter starts to take away highs, in Hz. From 1 to 20000. Live songs and `.set()` take 20 to 20000.
   *
   * @defaultValue 400
   */
  readonly cutoff?: number
  /**
   * As `.resonance()`: how much the filter squeals. From 0 to 30. The command takes 0.1 to 30.
   *
   * @defaultValue 12
   */
  readonly resonance?: number
  /**
   * How far the filter opens at the start of each note, in Hz. Below 0 it closes. From -20000 to 20000.
   *
   * @defaultValue 3000
   */
  readonly envDepth?: number
  /**
   * When the filter opens and closes.
   *
   * @defaultValue `{ attack: 0.005, decay: 0.2, sustain: 0, release: 0.1 }`
   */
  readonly filterAdsr?: Envelope
  /**
   * How much louder and brighter the steps of `.accent()` are. From 1 to 2.
   *
   * @defaultValue 1.5
   */
  readonly accentAmount?: number
  /**
   * Seconds a slide takes, for the steps of `.slide()`. From 0 to 60.
   *
   * @defaultValue 0.06
   */
  readonly slideTime?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.003, decay: 0.2, sustain: 0.6, release: 0.1 }`
   */
  readonly ampAdsr?: Envelope
}

/** Options of {@link DX7Lead}. */
export type DX7LeadProps = Melodic & {
  /**
   * How much higher the wave you do not hear is. From 0 to 32.
   *
   * @defaultValue 1
   */
  readonly modRatio?: number
  /**
   * How bright it is. From 0 to 40.
   *
   * @defaultValue 2.2
   */
  readonly modIndex?: number
  /**
   * How rough it is. From 0 to 1.
   *
   * @defaultValue 0.4
   */
  readonly feedback?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * When each note is bright.
   *
   * @defaultValue `{ attack: 0.001, decay: 0.4, sustain: 0.6, release: 0.2 }`
   */
  readonly modAdsr?: Envelope
}

/** Options of {@link SuperSaw}. */
export type SuperSawProps = Melodic & {
  /**
   * How far the outermost waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 22
   */
  readonly detune?: number
}

/** Options of {@link Pad}. */
export type PadProps = Melodic & {
  /**
   * How far the outermost waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 12
   */
  readonly detune?: number
}

/** Options of {@link Stab}. */
export type StabProps = Melodic & {
  /**
   * How far the outermost waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 10
   */
  readonly detune?: number
}

/** Options of {@link WobbleBass}. */
export type WobbleProps = Melodic & {
  /**
   * How far the outermost waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 14
   */
  readonly detune?: number
}

/** Options of {@link Reese}. */
export type ReeseProps = Melodic & {
  /**
   * How far the two waves are tuned away from the note, in hundredths of a semitone: further apart beats faster. From 0 to 1200.
   *
   * @defaultValue 25
   */
  readonly detune?: number
  /**
   * How loud a sine one octave down is, which keeps the low end steady. From 0 to 1.
   *
   * @defaultValue 0.4
   */
  readonly sub?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.01, decay: 0.2, sustain: 1, release: 0.12 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Bass808}. */
export type Bass808Props = Melodic & {
  /**
   * How far from its pitch a note starts, in semitones. From -48 to 48.
   *
   * @defaultValue 24
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to get to its pitch from there. From 0 to 60.
   *
   * @defaultValue 0.05
   */
  readonly pitchFall?: number
  /**
   * How hard it is distorted, so that small speakers play it too. From 0 to 50. 0 is a plain sine.
   *
   * @defaultValue 2
   */
  readonly drive?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.002, decay: 5, sustain: 0, release: 0.06 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Donk}. */
export type DonkProps = Melodic & {
  /**
   * How bright the knock is. From 0 to 40.
   *
   * @defaultValue 9
   */
  readonly modIndex?: number
  /**
   * How rough it is. From 0 to 7.
   *
   * @defaultValue 0
   */
  readonly feedback?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * How far from its pitch a note starts, in semitones. From -48 to 48.
   *
   * @defaultValue 12
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to get to its pitch from there. From 0 to 60.
   *
   * @defaultValue 0.02
   */
  readonly pitchFall?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.001, decay: 0.55, sustain: 0, release: 0.05 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Noise}. */
export type NoiseProps = Melodic & {
  /** The filter it goes through. */
  readonly filter?: {
    /**
     * What it keeps: `'lowpass'` the lows, `'highpass'` the highs, `'bandpass'` only what is around the frequency.
     *
     * @defaultValue 'lowpass'
     */
    readonly type?: 'lowpass' | 'highpass' | 'bandpass'
    /**
     * Where it works, in Hz. From 1 to 20000. Live songs and `.set()` take 20 to 20000.
     *
     * @defaultValue 8000
     */
    readonly frequency?: number
    /**
     * How much it boosts the sound just there, in decibels. From -30 to 30. For `'bandpass'` it is how narrow that is, from 0.01 to 100. Live songs and `.set()` take -30 to 100, and the command 0.1 to 30. More than 30 sounds the same for the others.
     *
     * @defaultValue 1
     */
    readonly Q?: number
  }
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.3 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link WavetableSynth}. */
export type WavetableProps = Melodic & {
  /**
   * How far the outermost waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 6
   */
  readonly detune?: number
}

/** Options of {@link Hoover}. */
export type HooverProps = Melodic & {
  /**
   * How far the outermost waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 17
   */
  readonly detune?: number
  /**
   * How loud a square wave one octave down is. From 0 to 1.
   *
   * @defaultValue 0.8
   */
  readonly sub?: number
  /**
   * How far from its pitch a note starts, in semitones. From -48 to 48.
   *
   * @defaultValue 7
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to get to its pitch from there. From 0 to 60.
   *
   * @defaultValue 0.15
   */
  readonly pitchFall?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.006, decay: 0.2, sustain: 1, release: 0.18 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link SyncLead}. */
export type SyncLeadProps = Melodic & {
  /**
   * How far the two waves are tuned away from the note, in hundredths of a semitone. From 0 to 1200.
   *
   * @defaultValue 7
   */
  readonly detune?: number
  /**
   * How many times higher than the note the waves are at the top of the sweep. From 1 to 16. With 1 they are plain saws.
   *
   * @defaultValue 6
   */
  readonly sync?: number
  /**
   * When they sweep up to there and back down.
   *
   * @defaultValue `{ attack: 0.001, decay: 0.9, sustain: 0.3, release: 0.2 }`
   */
  readonly syncAdsr?: Envelope
  /**
   * How far from its pitch a note starts, in semitones. From -48 to 48.
   *
   * @defaultValue 0
   */
  readonly pitchFrom?: number
  /**
   * Seconds it takes to get to its pitch from there. From 0 to 60.
   *
   * @defaultValue 0.05
   */
  readonly pitchFall?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.003, decay: 0.2, sustain: 0.85, release: 0.12 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Piano}. */
export type PianoProps = Melodic & {
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
}

/** Options of {@link Bowed}. */
export type BowedProps = Melodic & {
  /**
   * Which instrument the string is on. A larger one has a deeper body.
   *
   * @defaultValue `'violin'`
   */
  readonly sound?: 'violin' | 'viola' | 'cello' | 'bass'
  /**
   * How hard the bow is pressed on the string. From 0 to 1. More is brighter and rougher. It can move: `.pressure(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.5
   */
  readonly pressure?: number
  /**
   * Where the bow is. From 0 to 1. 0 is close to the bridge: bright and glassy. 1 is over the fingerboard: soft and hollow. It cannot move by itself.
   *
   * @defaultValue 0.4
   */
  readonly position?: number
  /**
   * How much of the highs is heard. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.06, decay: 0.15, sustain: 0.9, release: 0.2 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Blown}. */
export type BlownProps = Melodic & {
  /**
   * What is blown. A flute has all overtones, a clarinet mostly the odd ones, which sounds hollow.
   *
   * @defaultValue `'flute'`
   */
  readonly sound?: 'flute' | 'clarinet'
  /**
   * How hard it is blown. From 0 to 1. More is brighter. It can move: `.breath(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.5
   */
  readonly breath?: number
  /**
   * How much of the breath itself is heard. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.3
   */
  readonly air?: number
  /**
   * How much of the highs is heard. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.04, decay: 0.15, sustain: 0.9, release: 0.1 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link StringMachine}. */
export type StringMachineProps = Melodic & {
  /**
   * How loud the saw an octave below the note is. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0
   */
  readonly cello?: number
  /**
   * How loud the saw at the note itself is. From 0 to 1. With `cello`, `viola` and `violin` all at 0 there is no sound. It cannot move by itself.
   *
   * @defaultValue 1
   */
  readonly viola?: number
  /**
   * How loud the saw an octave above the note is. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.6
   */
  readonly violin?: number
  /**
   * How much the sound shimmers, and how wide it is. From 0 to 1. With 0 it stands still in the middle. It can move: `.ensemble(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.8
   */
  readonly ensemble?: number
  /**
   * How much of the highs is heard. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.25, decay: 0.3, sustain: 0.9, release: 0.6 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Rain}. */
export type RainProps = Melodic & {
  /**
   * How many drops fall. From 0 to 1. 0 is about one a second, 0.5 about 30, and 1 a downpour of 1,000. It can move: `.density(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.5
   */
  readonly density?: number
  /**
   * How far the drops are from the pitch. From 0 to 1. With 0 all are at the pitch, with 1 up to two octaves to either side. It can move: `.spread(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.3
   */
  readonly spread?: number
  /**
   * How long each drop rings. From 0 to 1. 0 is a click, 1 a tone that fades in about a second. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly ring?: number
  /**
   * How bright a drop is. From 0 to 1. 0 is a soft tone, 1 has a sharp splash. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
  /**
   * How each shower swells and dies away.
   *
   * @defaultValue `{ attack: 0.002, decay: 0.2, sustain: 0.9, release: 0.3 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Wind}. */
export type WindProps = Melodic & {
  /**
   * How much the wind comes in gusts, which are louder and higher. From 0 to 1. With 0 it blows steadily. It can move: `.gusts(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.5
   */
  readonly gusts?: number
  /**
   * As `.pace()`: how quickly the gusts follow each other. From 0 to 1. 0 is one in ten seconds, 1 about four a second. It cannot move by itself.
   *
   * @defaultValue 0.25
   */
  readonly speed?: number
  /**
   * How much it whistles at its pitch. From 0 to 1. 0 is a rush of air, 1 nearly a tone. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly whistle?: number
  /**
   * How much of the highs is heard. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly brightness?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.3, decay: 0.2, sustain: 1, release: 0.8 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Swarm}. */
export type SwarmProps = Melodic & {
  /**
   * How far the saws wander from the pitch. From 0 to 1. With 0 all are at the pitch, with 1 up to an octave to either side. It can move: `.spread(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.35
   */
  readonly spread?: number
  /**
   * As `.pace()`: how quickly they wander. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly speed?: number
  /**
   * How much of the highs is heard. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.6
   */
  readonly brightness?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.05, decay: 0.2, sustain: 0.8, release: 0.3 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Folded}. */
export type FoldedProps = Melodic & {
  /**
   * How often the wave folds back, which makes it brighter. From 0 to 1. With 0 it is a sine. It can move: `.fold(lfo(1))` goes from 0 to this value and never above it.
   *
   * @defaultValue 0.5
   */
  readonly fold?: number
  /**
   * How much more it folds on one side, which makes it fuller. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0.2
   */
  readonly lean?: number
  /**
   * How much the folds open and close with the volume of each note. From 0 to 1. With 0 they stay. It cannot move by itself.
   *
   * @defaultValue 0.6
   */
  readonly sweep?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.005, decay: 0.5, sustain: 0.6, release: 0.2 }`
   */
  readonly envelope?: Envelope
}

/** Options of {@link Mallet}. */
export type MalletProps = Melodic & {
  /**
   * As `.sound()`: what is struck.
   *
   * @defaultValue 'marimba'
   */
  readonly kind?: 'marimba' | 'vibraphone' | 'glockenspiel'
  /**
   * How hard the mallet is. From 0 to 1. 0 is soft wool, 1 bright metal. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly hardness?: number
  /**
   * Where the bar is struck. From 0 to 1. 0 is its middle, 1 close to where it rests, which is thinner. It cannot move by itself.
   *
   * @defaultValue 0.3
   */
  readonly position?: number
  /**
   * How long it rings. From 0 to 1. 1 is eight times as long as 0.5, and 0 an eighth. It cannot move by itself.
   *
   * @defaultValue 0.5
   */
  readonly ring?: number
  /**
   * As `.motor()`: how much the sound swells and fades again and again, as with the motor of a vibraphone. From 0 to 1. It cannot move by itself.
   *
   * @defaultValue 0
   */
  readonly tremolo?: number
  /**
   * As `.pace()`: how quickly the motor turns. From 0 to 1. 0 is once a second, 1 ten times. It cannot move by itself.
   *
   * @defaultValue 0.6
   */
  readonly speed?: number
  /**
   * How much brighter a hard note is than a soft one, with `.vel()`. From 0 to 1. With 0 it is only louder.
   *
   * @defaultValue 0.5
   */
  readonly touch?: number
  /**
   * How it stops after the time of `.dur()`. Without that it rings out.
   *
   * @defaultValue `{ release: 1 }`
   */
  readonly envelope?: Pick<Envelope, 'release'>
}

/** Options of {@link Arp}. */
export type ArpDSLProps = Common & {
  /** When it plays the next of its notes, one number for each 16th: 1 is a hit and 0 a rest. A shorter list repeats. A hit on every 16th without it. */
  readonly pattern?: (number | string)[]
  /** The notes it goes through, e.g. `['c4', 'e4', 'g4']`. `'-'` is a rest. */
  readonly notes: string[]
  /**
   * The order: `'up'` as they are written, `'down'` backwards, `'pingpong'` there and back, `'random'` any.
   *
   * @defaultValue 'up'
   */
  readonly mode?: 'up' | 'down' | 'pingpong' | 'random'
  /**
   * How many hits each note stays: 1 or more. Live songs and `.set()` take 1 to 10000.
   *
   * @defaultValue 1
   */
  readonly rate?: number
  /**
   * The wave it plays.
   *
   * @defaultValue 'triangle'
   */
  readonly wave?: Waveform
  /**
   * How loud it is, as `volume`: 0 or more. Live songs and `.set()` take 0 to 2. With both, they are multiplied.
   *
   * @defaultValue 0.25
   */
  readonly gain?: number
  /**
   * How each note swells and dies away.
   *
   * @defaultValue `{ attack: 0.005, decay: 0.08, sustain: 0.7, release: 0.05 }`
   */
  readonly envelope?: Envelope
}

/**
 * Pure data descriptor produced by instrument factories (e.g. {@link Kick}, {@link Synth}).
 *
 * Carries no audio logic — the engine reads this at play time and hydrates it into
 * live audio nodes. The `connect`, `disconnect`, and `dispose` methods are no-ops
 * that satisfy the {@link AudioComponent} interface so `Track()` accepts it directly.
 *
 * @see {@link Kick}, {@link Snare}, {@link HiHat}, {@link Synth}, {@link Sample},
 *   {@link Theremin}, {@link Sax}, {@link Arp} — factories that return this type
 */
export type InstrumentDescriptor = {
  readonly _type: 'InstrumentDescriptor'
  /**
   * Instrument type key — must be a key of {@link INSTRUMENT_REGISTRY} or `'sample'`.
   * Derived from `InstrumentType` so adding to the registry automatically widens this union.
   * `'sample'` is listed separately because it requires a pre-decoded buffer and is
   * handled outside the registry dispatch in the engine.
   */
  readonly instrumentType: InstrumentType | 'sample'
  readonly props:
    | KickProps | SnareProps | HiHatProps
    | SynthDSLProps | SampleProps
    | ThereminDSLProps | SaxDSLProps | ArpDSLProps
    | Kick808DSLProps | Kick909DSLProps
    | Hihat808DSLProps | HihatOpen808DSLProps
    | Snare909DSLProps | Clap909Props | Cowbell808Props | KickHardstyleProps | KickHardcoreProps
    | Hihat909Props | HihatOpen909Props | CrashProps | RideProps | TomProps | CongaProps | RimshotProps | ShakerProps | TambourineProps
    | SubSynthDSLProps | FMSynthDSLProps | FM6Props
    | ReeseProps | Bass808Props | DonkProps | NoiseProps | HooverProps | SyncLeadProps | PianoProps | BowedProps | BlownProps | RainProps | StringMachineProps
  // Minimal AudioComponent shape so Track() accepts it
  readonly id: string
  readonly type: string
  readonly connect: AudioComponent['connect']
  readonly disconnect: AudioComponent['disconnect']
  readonly dispose: AudioComponent['dispose']
  // ── Arrangement-timing fields — set via chain API, hydrated by engine ───────
  /** Bar on which the track starts playing (inclusive). */
  readonly _fromBar?: number
  /** Bar on which the track stops playing (exclusive). */
  readonly _untilBar?: number
  /** Linear gain fade-in duration in bars, starting at `_fromBar`. */
  readonly _fadeInBars?: number
  /** Linear gain fade-out duration in bars, ending at `_untilBar`. */
  readonly _fadeOutBars?: number
  /** Choke group name — triggers in the same group cut off each other's decay. */
  readonly _chokeGroup?: string
  /** Initial mute state — set via `.mute()` in the chain API. `true` = muted at boot. */
  readonly _mute?: boolean
  /** Initial solo state — set via `.solo()` in the chain API. When `true`, all other tracks are silenced. */
  readonly _solo?: boolean
}

/** Options of {@link Song}. */
export type SongProps = {
  /** The tempo in beats a minute. From 10 to 1000. Four beats are a bar. */
  readonly bpm: number
  /** Its parts. */
  readonly tracks: ReadonlyArray<TrackComponent | InstrumentDescriptor>
  /** The sections it goes through, e.g. `[Intro(8, [kick]), Drop(16, [kick, bass])]`. Every part plays all the time without it. */
  readonly arrangement?: SectionDefinition[]
  /** The key, for notes written as steps of a scale, e.g. `'a minor'` or `'am'`. `'c major'` without it. */
  readonly key?: string
  /** The number that chance follows: a whole one of 0 or more. The same seed gives the same song. A new one each time without it. */
  readonly seed?: number
  /** A name for the kind of music. Does nothing yet. */
  readonly genre?: string
  /** Does nothing yet. */
  readonly backend?: 'web-audio' | 'scsynth' | 'jack'
  /** Does nothing yet. */
  readonly xdj?: {
    /** Does nothing yet. */
    mode: 'score-mixer' | 'hardware-mixer' | 'hybrid'
  }
  /** The look of the visuals. Does nothing yet. */
  readonly theme?: string
  /** The colours of the visuals. Does nothing yet. */
  readonly palette?: string
}

/**
 * The validated output of the {@link Song} factory.
 *
 * Passed to the engine's `play()` or `render()` entry points.
 * `arrangement` is always present (empty array if none was provided).
 *
 * @see {@link Song} — the factory that creates this type
 */
export type SongDefinition = {
  readonly _type: 'SongDefinition'
  readonly bpm: number
  /** Names that `mute()` or `solo()` of a live song ask for and no track has. */
  readonly missing?: ReadonlyArray<string>
  readonly key?: string
  readonly genre?: string
  readonly tracks: ReadonlyArray<TrackComponent | InstrumentDescriptor>
  readonly arrangement: SectionDefinition[]
  readonly backend?: string
  readonly xdj?: { mode: 'score-mixer' | 'hardware-mixer' | 'hybrid' }
  /** Resolved seed — always present (a new one from newSeed() if the song has none). */
  readonly seed: number
  /** True when the song did not choose its seed. */
  readonly autoSeed?: true
  /** Visual theme name — passed through from {@link SongProps}. */
  readonly theme?: string
  /** Named colour palette — passed through from {@link SongProps}. */
  readonly palette?: string
}

/** The recognised section types for EDM arrangement structure. */
export type SectionType = 'intro' | 'buildup' | 'drop' | 'breakdown' | 'outro'

/**
 * Pure data descriptor produced by section factories ({@link Intro}, {@link Drop}, etc.).
 *
 * Describes one named section of a song: its structural role, duration in bars,
 * and the set of tracks active during that section. Passed to `Song.arrangement`.
 *
 * @see {@link Intro}, {@link Buildup}, {@link Drop}, {@link Breakdown}, {@link Outro}
 */
export type SectionDefinition = {
  readonly _type: 'SectionDefinition'
  readonly sectionType: SectionType
  readonly bars: number
  readonly tracks: TrackComponent[]
  /** Names the song asks for here that no track has. */
  readonly missing?: ReadonlyArray<string>
  /** Names the song asks for here that are a layer of another track. */
  readonly layers?: ReadonlyArray<{ readonly name: string; readonly of: string }>
}

/** Options of {@link Track}. */
export type TrackProps = {
  /** Makes the part louder or quieter: 0.5 is half as loud as it was. As loud as the part is without it. */
  readonly volume?: number
  /** Where it is between left, -1, and right, 1. Where the part is without it. */
  readonly pan?: number
  /** `true` silences it. As the part is without it. */
  readonly mute?: boolean
  /** `true` silences all others. As the part is without it. */
  readonly solo?: boolean
}

/**
 * The output of the {@link Track} factory — an instrument with mix settings attached.
 *
 * Song authors rarely need to reference this type directly; it is inferred from `Track()`.
 *
 * @see {@link Track} — the factory that creates this type
 * @see {@link SongProps} — `tracks` accepts an array of `TrackComponent`
 */
export type TrackComponent = TrackProps & {
  readonly _type: 'TrackComponent'
  readonly component: AudioComponent
}
