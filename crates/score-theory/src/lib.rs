//! Notes, scales and chords by name.
//!
//! Notes are numbers as in MIDI: 60 is C4, 69 is A4, and 12 make an octave. A root is a note without its octave, from 0
//! for C to 11 for B. Nothing here allocates, except [`note_name`].
//!
//! ```
//! use score_theory::{read_chord, read_note, scale};
//!
//! let (root, chord) = read_chord("am7").expect("a chord");
//! assert_eq!((root, chord.name), (9, "minor7"));
//!
//! let minor = scale("minor").expect("a scale");
//! let c_sharp = read_note("c#4").expect("a note");
//! assert_eq!(minor.nearest(root, c_sharp), 60);
//! ```

#![forbid(unsafe_code)]

mod chords;
mod notes;
mod scales;

pub use chords::{CHORDS, Chord, chord, read_chord};
pub use notes::{NOTES, note_name, read_note, read_root};
pub use scales::{SCALES, Scale, read_key, scale};
