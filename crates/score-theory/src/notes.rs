//! Notes and their names.

/// Names of the twelve notes from C, with sharps.
pub const NOTES: [&str; 12] = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

/// Reads a root from the front of a text: a letter from a to g, and `#` or `b` behind it.
pub(crate) fn root_and_rest(text: &str) -> Option<(i32, &str)> {
    let letter = text.chars().next()?;
    let natural = match letter.to_ascii_lowercase() {
        'c' => 0,
        'd' => 2,
        'e' => 4,
        'f' => 5,
        'g' => 7,
        'a' => 9,
        'b' => 11,
        _ => return None,
    };
    let rest = text.get(1..)?;
    let (shift, rest) = rest
        .strip_prefix('#')
        .map(|rest| (1, rest))
        .or_else(|| rest.strip_prefix('b').map(|rest| (-1, rest)))
        .unwrap_or((0, rest));
    Some((natural + shift, rest))
}

/// Reads a note without an octave, such as `"c"`, `"F#"` or `"bb"`, from 0 for C to 11 for B.
///
/// ```
/// use score_theory::read_root;
/// assert_eq!(read_root("Bb"), Some(10));
/// assert_eq!(read_root("cb"), Some(11));
/// assert_eq!(read_root("a4"), None);
/// ```
#[must_use]
pub fn read_root(text: &str) -> Option<u8> {
    match root_and_rest(text)? {
        (root, "") => u8::try_from(root.rem_euclid(12)).ok(),
        _ => None,
    }
}

/// Reads a note with its octave, such as `"a4"`, `"F#3"` or `"bb-1"`. C4 is 60.
///
/// ```
/// use score_theory::read_note;
/// assert_eq!(read_note("a4"), Some(69));
/// assert_eq!(read_note("c-1"), Some(0));
/// assert_eq!(read_note("h4"), None);
/// ```
#[must_use]
pub fn read_note(text: &str) -> Option<i32> {
    let (root, octave) = root_and_rest(text)?;
    let digits = octave.strip_prefix('-').unwrap_or(octave);
    if digits.is_empty() || !digits.bytes().all(|digit| digit.is_ascii_digit()) {
        return None;
    }
    let octave: i32 = octave.parse().ok()?;
    octave.checked_add(1)?.checked_mul(12)?.checked_add(root)
}

/// Name of a note with its octave, with sharps.
///
/// ```
/// assert_eq!(score_theory::note_name(61), "C#4");
/// ```
#[must_use]
pub fn note_name(note: i32) -> String {
    let name = usize::try_from(note.rem_euclid(12))
        .ok()
        .and_then(|place| NOTES.get(place))
        .copied()
        .unwrap_or_default();
    format!("{name}{}", note.div_euclid(12) - 1)
}
