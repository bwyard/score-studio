//! Chords by name.

use crate::notes::{read_root, root_and_rest};

/// A kind of chord: which notes above its root it has.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Chord {
    /// Its name.
    pub name: &'static str,
    /// How it is written behind its root. The empty one is major. `a7` is a note, so that chord is `adom7`.
    pub endings: &'static [&'static str],
    /// Its notes in semitones above the root, from low to high.
    pub steps: &'static [u8],
}

/// Every kind of chord there is.
pub const CHORDS: &[Chord] = &[
    Chord {
        name: "major",
        endings: &["", "maj"],
        steps: &[0, 4, 7],
    },
    Chord {
        name: "minor",
        endings: &["m", "min"],
        steps: &[0, 3, 7],
    },
    Chord {
        name: "diminished",
        endings: &["dim"],
        steps: &[0, 3, 6],
    },
    Chord {
        name: "augmented",
        endings: &["aug"],
        steps: &[0, 4, 8],
    },
    Chord {
        name: "sus2",
        endings: &["sus2"],
        steps: &[0, 2, 7],
    },
    Chord {
        name: "sus4",
        endings: &["sus4"],
        steps: &[0, 5, 7],
    },
    Chord {
        name: "major7",
        endings: &["maj7"],
        steps: &[0, 4, 7, 11],
    },
    Chord {
        name: "minor7",
        endings: &["m7", "min7"],
        steps: &[0, 3, 7, 10],
    },
    Chord {
        name: "dominant7",
        endings: &["dom7"],
        steps: &[0, 4, 7, 10],
    },
    Chord {
        name: "halfDim7",
        endings: &["m7b5"],
        steps: &[0, 3, 6, 10],
    },
    Chord {
        name: "dim7",
        endings: &["dim7"],
        steps: &[0, 3, 6, 9],
    },
    Chord {
        name: "minMaj7",
        endings: &["mmaj7"],
        steps: &[0, 3, 7, 11],
    },
    Chord {
        name: "major9",
        endings: &["maj9"],
        steps: &[0, 4, 7, 11, 14],
    },
    Chord {
        name: "minor9",
        endings: &["m9", "min9"],
        steps: &[0, 3, 7, 10, 14],
    },
    Chord {
        name: "dominant9",
        endings: &["dom9"],
        steps: &[0, 4, 7, 10, 14],
    },
    Chord {
        name: "add9",
        endings: &["add9"],
        steps: &[0, 4, 7, 14],
    },
    Chord {
        name: "minor11",
        endings: &["m11"],
        steps: &[0, 3, 7, 10, 14, 17],
    },
    Chord {
        name: "major13",
        endings: &["maj13"],
        steps: &[0, 4, 7, 11, 14, 21],
    },
];

/// Finds a kind of chord by its name.
///
/// ```
/// assert_eq!(score_theory::chord("minor7").map(|chord| chord.steps), Some(&[0, 3, 7, 10][..]));
/// ```
#[must_use]
pub fn chord(name: &str) -> Option<&'static Chord> {
    CHORDS.iter().find(|chord| chord.name == name)
}

/// Reads a chord as it is written, such as `"am"`, `"F#maj7"` or `"c"`, which is major. Gives its root and its kind.
///
/// ```
/// use score_theory::read_chord;
/// assert_eq!(read_chord("am").map(|(root, chord)| (root, chord.name)), Some((9, "minor")));
/// // This is a note.
/// assert_eq!(read_chord("a2"), None);
/// ```
#[must_use]
pub fn read_chord(text: &str) -> Option<(u8, &'static Chord)> {
    let (_, ending) = root_and_rest(text)?;
    let root = read_root(text.strip_suffix(ending)?)?;
    let chord = CHORDS
        .iter()
        .find(|chord| chord.endings.contains(&ending))?;
    Some((root, chord))
}
