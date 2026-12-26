// Generated from fixtures/theory.json by `pnpm generate`. Do not edit.

/** The twelve notes from C, with sharps. */
export const NOTE_NAMES: ReadonlyArray<string> = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** Every scale, in semitones above its root. */
export const SCALE_STEPS: ReadonlyMap<string, ReadonlyArray<number>> = new Map([
  ['major', [0, 2, 4, 5, 7, 9, 11]],
  ['natural minor', [0, 2, 3, 5, 7, 8, 10]],
  ['harmonic minor', [0, 2, 3, 5, 7, 8, 11]],
  ['melodic minor', [0, 2, 3, 5, 7, 9, 11]],
  ['dorian', [0, 2, 3, 5, 7, 9, 10]],
  ['phrygian', [0, 1, 3, 5, 7, 8, 10]],
  ['lydian', [0, 2, 4, 6, 7, 9, 11]],
  ['mixolydian', [0, 2, 4, 5, 7, 9, 10]],
  ['locrian', [0, 1, 3, 5, 6, 8, 10]],
  ['phrygian dominant', [0, 1, 4, 5, 7, 8, 10]],
  ['major pentatonic', [0, 2, 4, 7, 9]],
  ['minor pentatonic', [0, 3, 5, 7, 10]],
  ['blues', [0, 3, 5, 6, 7, 10]],
  ['whole tone', [0, 2, 4, 6, 8, 10]],
  ['diminished', [0, 2, 3, 5, 6, 8, 9, 11]],
  ['chromatic', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  ['hungarian minor', [0, 2, 3, 6, 7, 8, 11]],
  ['in', [0, 1, 5, 7, 8]],
  ['insen', [0, 1, 5, 7, 10]],
  ['yo', [0, 2, 5, 7, 9]],
])

/** Shorter names for the scales people mean most often. */
export const SCALE_ALIASES: ReadonlyMap<string, string> = new Map([
  ['minor', 'natural minor'],
  ['pentatonic', 'major pentatonic'],
])

/** Every chord, in semitones above its root. */
export const CHORD_STEPS: ReadonlyMap<string, ReadonlyArray<number>> = new Map([
  ['major', [0, 4, 7]],
  ['minor', [0, 3, 7]],
  ['diminished', [0, 3, 6]],
  ['augmented', [0, 4, 8]],
  ['sus2', [0, 2, 7]],
  ['sus4', [0, 5, 7]],
  ['major7', [0, 4, 7, 11]],
  ['minor7', [0, 3, 7, 10]],
  ['dominant7', [0, 4, 7, 10]],
  ['halfDim7', [0, 3, 6, 10]],
  ['dim7', [0, 3, 6, 9]],
  ['minMaj7', [0, 3, 7, 11]],
  ['major9', [0, 4, 7, 11, 14]],
  ['minor9', [0, 3, 7, 10, 14]],
  ['dominant9', [0, 4, 7, 10, 14]],
  ['add9', [0, 4, 7, 14]],
  ['minor11', [0, 3, 7, 10, 14, 17]],
  ['major13', [0, 4, 7, 11, 14, 21]],
])

/** How chords are written after their root. `a7` is a note, so the chord is `adom7`. */
export const CHORD_ENDINGS: ReadonlyMap<string, string> = new Map([
  ['', 'major'],
  ['maj', 'major'],
  ['m', 'minor'],
  ['min', 'minor'],
  ['dim', 'diminished'],
  ['aug', 'augmented'],
  ['sus2', 'sus2'],
  ['sus4', 'sus4'],
  ['maj7', 'major7'],
  ['m7', 'minor7'],
  ['min7', 'minor7'],
  ['dom7', 'dominant7'],
  ['m7b5', 'halfDim7'],
  ['dim7', 'dim7'],
  ['mmaj7', 'minMaj7'],
  ['maj9', 'major9'],
  ['m9', 'minor9'],
  ['min9', 'minor9'],
  ['dom9', 'dominant9'],
  ['add9', 'add9'],
  ['m11', 'minor11'],
  ['maj13', 'major13'],
])
