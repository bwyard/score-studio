//! Scales and keys.

use crate::notes::{read_root, root_and_rest};

/// A scale: which notes above its root belong to it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Scale {
    /// Its name, in small letters.
    pub name: &'static str,
    /// Shorter names for the same.
    pub aliases: &'static [&'static str],
    /// Its notes in semitones above the root, from 0 to 11.
    pub steps: &'static [u8],
}

/// Every scale there is.
pub const SCALES: &[Scale] = &[
    Scale {
        name: "major",
        aliases: &[],
        steps: &[0, 2, 4, 5, 7, 9, 11],
    },
    Scale {
        name: "natural minor",
        aliases: &["minor"],
        steps: &[0, 2, 3, 5, 7, 8, 10],
    },
    Scale {
        name: "harmonic minor",
        aliases: &[],
        steps: &[0, 2, 3, 5, 7, 8, 11],
    },
    Scale {
        name: "melodic minor",
        aliases: &[],
        steps: &[0, 2, 3, 5, 7, 9, 11],
    },
    Scale {
        name: "dorian",
        aliases: &[],
        steps: &[0, 2, 3, 5, 7, 9, 10],
    },
    Scale {
        name: "phrygian",
        aliases: &[],
        steps: &[0, 1, 3, 5, 7, 8, 10],
    },
    Scale {
        name: "lydian",
        aliases: &[],
        steps: &[0, 2, 4, 6, 7, 9, 11],
    },
    Scale {
        name: "mixolydian",
        aliases: &[],
        steps: &[0, 2, 4, 5, 7, 9, 10],
    },
    Scale {
        name: "locrian",
        aliases: &[],
        steps: &[0, 1, 3, 5, 6, 8, 10],
    },
    Scale {
        name: "phrygian dominant",
        aliases: &[],
        steps: &[0, 1, 4, 5, 7, 8, 10],
    },
    Scale {
        name: "major pentatonic",
        aliases: &["pentatonic"],
        steps: &[0, 2, 4, 7, 9],
    },
    Scale {
        name: "minor pentatonic",
        aliases: &[],
        steps: &[0, 3, 5, 7, 10],
    },
    Scale {
        name: "blues",
        aliases: &[],
        steps: &[0, 3, 5, 6, 7, 10],
    },
    Scale {
        name: "whole tone",
        aliases: &[],
        steps: &[0, 2, 4, 6, 8, 10],
    },
    Scale {
        name: "diminished",
        aliases: &[],
        steps: &[0, 2, 3, 5, 6, 8, 9, 11],
    },
    Scale {
        name: "chromatic",
        aliases: &[],
        steps: &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    },
    Scale {
        name: "hungarian minor",
        aliases: &[],
        steps: &[0, 2, 3, 6, 7, 8, 11],
    },
    Scale {
        name: "in",
        aliases: &[],
        steps: &[0, 1, 5, 7, 8],
    },
    Scale {
        name: "insen",
        aliases: &[],
        steps: &[0, 1, 5, 7, 10],
    },
    Scale {
        name: "yo",
        aliases: &[],
        steps: &[0, 2, 5, 7, 9],
    },
];

/// Finds a scale by its name or a shorter one. Capital letters mean the same.
///
/// ```
/// assert_eq!(score_theory::scale("Minor").map(|scale| scale.name), Some("natural minor"));
/// ```
#[must_use]
pub fn scale(name: &str) -> Option<&'static Scale> {
    SCALES.iter().find(|scale| {
        scale.name.eq_ignore_ascii_case(name)
            || scale
                .aliases
                .iter()
                .any(|alias| alias.eq_ignore_ascii_case(name))
    })
}

/// Reads a key, such as `"a minor"`, `"f# dorian"`, `"am"` or `"eb"`, which is major. Gives its root and scale.
///
/// ```
/// let (root, scale) = score_theory::read_key("am").expect("a key");
/// assert_eq!((root, scale.name), (9, "natural minor"));
/// ```
#[must_use]
pub fn read_key(text: &str) -> Option<(u8, &'static Scale)> {
    let text = text.trim();
    let (_, rest) = root_and_rest(text)?;
    let root = read_root(text.strip_suffix(rest)?)?;
    let name = match rest {
        "" => "major",
        "m" => "minor",
        _ if rest.starts_with(char::is_whitespace) => rest.trim_start(),
        _ => return None,
    };
    Some((root, scale(name)?))
}

impl Scale {
    /// Whether a note belongs to the scale on this root.
    ///
    /// ```
    /// let major = score_theory::scale("major").expect("a scale");
    /// assert!(major.has(0, 64) && !major.has(0, 63));
    /// ```
    #[must_use]
    pub fn has(&self, root: u8, note: i32) -> bool {
        let above = note.saturating_sub(i32::from(root)).rem_euclid(12);
        self.steps.iter().any(|&step| i32::from(step) == above)
    }

    /// The closest note of the scale on this root. Of two that are as close, the lower one.
    ///
    /// ```
    /// let major = score_theory::scale("major").expect("a scale");
    /// assert_eq!(major.nearest(0, 61), 60);
    /// ```
    #[must_use]
    pub fn nearest(&self, root: u8, note: i32) -> i32 {
        (0..12)
            .flat_map(|away| [note.saturating_sub(away), note.saturating_add(away)])
            .find(|&near| self.has(root, near))
            .unwrap_or(note)
    }

    /// A step of the scale, counted from 0 for `root`, which is a note with its octave. It goes on above and below:
    /// in a scale of seven notes, 7 is an octave higher and -1 the note below the root.
    ///
    /// ```
    /// let minor = score_theory::scale("minor").expect("a scale");
    /// assert_eq!([0, 2, 7, -1].map(|step| minor.step(57, step)), [57, 60, 69, 55]);
    /// ```
    #[must_use]
    pub fn step(&self, root: i32, step: i32) -> i32 {
        let Ok(length @ 1..) = i32::try_from(self.steps.len()) else {
            return root;
        };
        let above = usize::try_from(step.rem_euclid(length))
            .ok()
            .and_then(|place| self.steps.get(place))
            .copied()
            .unwrap_or_default();
        root.saturating_add(step.div_euclid(length).saturating_mul(12))
            .saturating_add(i32::from(above))
    }

    /// The chord of three notes on a step, made of every other note of the scale. In a scale of seven notes these are
    /// the chords that belong to the key.
    ///
    /// ```
    /// let major = score_theory::scale("major").expect("a scale");
    /// // The second chord of C major is D minor.
    /// assert_eq!(major.triad(60, 1), [62, 65, 69]);
    /// ```
    #[must_use]
    pub fn triad(&self, root: i32, step: i32) -> [i32; 3] {
        [0, 2, 4].map(|more| self.step(root, step.saturating_add(more)))
    }
}
