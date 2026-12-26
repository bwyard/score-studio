// Scale and chord utilities — returns arrays of note names
// All note names follow Score convention: 'A2', 'F#3', 'Bb4'

const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const MINOR = [0, 2, 3, 5, 7, 8, 10]

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

const LETTERS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

// 'Am' → 9, 'D#' → 3, 'Cb' → -1. C when there is no root.
const parseRoot = (root: string): number => {
  const [, letter = 'C', accidental] = /^([A-G])(#|b)?/.exec(root) ?? []
  const shift = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0
  return (LETTERS[letter] ?? 0) + shift
}

const nameOf = (semitones: number, octave: number): string =>
  `${NOTE_NAMES[(semitones + 12) % 12] ?? 'C'}${String(octave + Math.floor(semitones / 12))}`

/**
 * Return all note names in a key's scale across one or more octaves.
 * Detects major vs minor from the key string — `'Am'` = A minor, `'C'` = C major.
 * Note names follow Score convention: `'A2'`, `'F#3'`, `'Bb4'`.
 *
 * @param key - Key and scale name, e.g. `'C'`, `'Am'`, `'F#'`, `'Bbm'`.
 * @param startOctave - Lowest octave to include. `3` without it.
 * @param octaves - Number of octaves to span. `1` without it.
 * @returns Array of note name strings in ascending order.
 *
 * @example
 * ```ts
 * scaleNotes('C', 4, 1)    // → ['C4','D4','E4','F4','G4','A4','B4']
 * scaleNotes('Am', 3, 1)   // → ['A3','B3','C4','D4','E4','F4','G4']
 * scaleNotes('C', 3, 2)    // → 14 notes spanning two octaves
 *
 * // Feed scale tones directly into a melodic pattern
 * const melody = Synth({ pattern: scaleNotes('Am', 3, 1) })
 * ```
 *
 * @see {@link chordNotes} — get the triad notes for a chord symbol
 */
export const scaleNotes = (key: string, startOctave = 3, octaves = 1): string[] => {
  // Detect scale type from key string
  const intervals = key.toLowerCase().includes('m') && !key.toLowerCase().includes('maj') ? MINOR : MAJOR
  const rootSemitone = parseRoot(key)

  const notes: string[] = []
  for (let oct = startOctave; oct < startOctave + octaves; oct++) {
    for (const interval of intervals) {
      notes.push(nameOf(rootSemitone + interval, oct))
    }
  }
  return notes
}

/**
 * Return the three notes of a triad chord at the given octave.
 * Detects major vs minor from the chord symbol — `'Am'` = minor, `'C'` = major.
 * Note names follow Score convention: `'A3'`, `'C4'`, `'E4'`.
 *
 * @param chord - Chord symbol, e.g. `'C'`, `'Am'`, `'F#m'`, `'Bb'`.
 * @param octave - Root note octave. `3` without it.
 * @returns Array of three note name strings `[root, third, fifth]`.
 *
 * @example
 * ```ts
 * chordNotes('Am', 3)  // → ['A3', 'C4', 'E4']
 * chordNotes('C', 4)   // → ['C4', 'E4', 'G4']
 * chordNotes('Dm', 3)  // → ['D3', 'F3', 'A3']
 *
 * // Arpeggiate a chord by spreading its notes across pattern steps
 * const arp = Synth({ pattern: chordNotes('Am', 3) })
 * ```
 *
 * @see {@link scaleNotes} — get all notes in a scale
 */
export const chordNotes = (chord: string, octave = 3): string[] => {
  const isMinor = chord.includes('m') && !chord.includes('maj')
  const intervals = isMinor ? [0, 3, 7] : [0, 4, 7]
  const rootSemitone = parseRoot(chord)

  return intervals.map(interval => nameOf(rootSemitone + interval, octave))
}
