use crate::hits::hits;
use std::collections::HashMap;
use std::fmt;

/// Far above full level, which is 1.
const LOUDEST: f32 = 16.0;

/// Left and right.
pub type Frame = [f32; 2];

/// A sound file in memory, at the engine's sample rate.
///
/// It stays in memory until the program ends, so the audio thread can hold one without ever having
/// to free it.
#[derive(Clone, Copy)]
pub struct Sound {
    frames: &'static [Frame],
    hits: &'static [u32],
}

impl Sound {
    /// Values that are not numbers become silence, and absurdly loud ones are brought down. Finds the hits in it too, so
    /// call it before the sound reaches the audio thread.
    #[must_use]
    pub fn new(mut frames: Vec<Frame>) -> Self {
        for x in frames.iter_mut().flatten() {
            *x = if x.is_nan() {
                0.0
            } else {
                x.clamp(-LOUDEST, LOUDEST)
            };
        }
        Self {
            hits: hits(&frames).leak(),
            frames: frames.leak(),
        }
    }

    pub(crate) fn frames(self) -> &'static [Frame] {
        self.frames
    }

    /// The first frame of every hit, in order.
    pub(crate) fn hits(self) -> &'static [u32] {
        self.hits
    }
}

impl PartialEq for Sound {
    /// The same sound in memory, not just an equal one.
    fn eq(&self, other: &Self) -> bool {
        std::ptr::eq(self.frames, other.frames)
    }
}

impl fmt::Debug for Sound {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Sound({} frames)", self.frames.len())
    }
}

/// The sound at each path a song uses, or why it cannot be read.
pub type Sounds = HashMap<String, Result<Sound, String>>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sound_holds_only_values_that_can_be_played() {
        let sound = Sound::new(vec![[f32::NAN, 0.5], [f32::INFINITY, -1e30]]);
        assert_eq!(sound.frames(), [[0.0, 0.5], [16.0, -16.0]]);
    }

    #[test]
    fn two_sounds_are_the_same_only_when_they_share_memory() {
        let sound = Sound::new(vec![[0.5; 2]]);
        let copy = sound;
        assert_eq!(sound, copy);
        assert_ne!(sound, Sound::new(vec![[0.5; 2]]));
        assert_eq!(format!("{sound:?}"), "Sound(1 frames)");
    }
}
