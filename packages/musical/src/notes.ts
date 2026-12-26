// notes.ts — MIDI and frequency utilities for @score/musical
//
// noteToHz: MIDI number → frequency in Hz (standard 440 Hz tuning, A4 = 69)
// NOTE_TO_MIDI: note name string → MIDI number (C0–B8)
// noteNameToHz: note name string → frequency in Hz (convenience combining both)

/**
 * Map from note name to MIDI number. Covers C0–B8 (MIDI 12–119).
 * `Cb` is the B below its C, and `B#` the C above its B.
 * Enharmonic equivalents are included: `'C#4'` and `'Db4'` both map to `61`.
 *
 * @example
 * ```ts
 * NOTE_TO_MIDI['A4']  // → 69
 * NOTE_TO_MIDI['C4']  // → 60
 * NOTE_TO_MIDI['Bb3'] // → 58
 * ```
 */
export const NOTE_TO_MIDI: Record<string, number> = Object.fromEntries(
  Array.from({ length: 9 }, (_, octave) =>
    Object.entries({
      'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'E#': 5, 'Fb': 4, 'F': 5, 'F#': 6,
      'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11, 'Cb': -1, 'B#': 12,
    }).map(([name, semitone]) => [`${name}${String(octave)}`, (octave + 1) * 12 + semitone] as const),
  ).flat(),
)

/**
 * Convert a MIDI note number to a frequency in Hz.
 * Uses equal temperament tuned to A4 = 440 Hz.
 *
 * Formula: `440 * 2^((midi - 69) / 12)`
 *
 * @param midi - MIDI note number (0–127). 60 = C4, 69 = A4.
 * @returns Frequency in Hz.
 *
 * @example
 * ```ts
 * noteToHz(69)  // → 440.0   (A4)
 * noteToHz(60)  // → 261.63  (C4, middle C)
 * noteToHz(57)  // → 220.0   (A3)
 * noteToHz(81)  // → 880.0   (A5)
 * ```
 */
export const noteToHz = (midi: number): number =>
  440 * Math.pow(2, (midi - 69) / 12)

/**
 * Convert a note name string to a frequency in Hz.
 * Combines {@link NOTE_TO_MIDI} lookup with {@link noteToHz}.
 * Returns 440 Hz (A4) for unrecognised names.
 *
 * @param name - Note name, e.g. `'A4'`, `'C#3'`, `'Bb5'`.
 * @returns Frequency in Hz.
 *
 * @example
 * ```ts
 * noteNameToHz('A4')   // → 440.0
 * noteNameToHz('C4')   // → 261.63
 * noteNameToHz('F#3')  // → 185.0
 * noteNameToHz('Bb2')  // → 116.54
 * ```
 */
export const noteNameToHz = (name: string): number => {
  const midi = NOTE_TO_MIDI[name]
  return midi !== undefined ? noteToHz(midi) : 440
}
