/// Where the settings that can move while a note sounds are at one moment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Motion {
    /// Multiplies the level.
    pub level: f32,
    /// Added to the place between left and right.
    pub pan: f32,
    /// Multiplies the frequency of notes.
    pub pitch: f32,
    /// Multiplies the frequency of the filter.
    pub filter: f32,
    /// Multiplies the resonance of the filter, in decibels.
    pub resonance: f32,
    /// Multiplies how far one sine bends another.
    pub index: f32,
    /// Multiplies how far oscillators are out of tune, how far apart drops of rain are, and the ensemble of a string machine.
    pub detune: f32,
    /// Multiplies how hard a drum is pressed, and how dense rain is.
    pub drive: f32,
    /// Added to where a string is bowed, from the bridge at 0 to the end of the fingerboard at 1.
    pub position: f32,
    /// Multiplies how much of the breath is heard.
    pub air: f32,
    /// How much of a bar one sample is, for a sound that follows the tempo.
    pub tempo: f64,
}

impl Motion {
    /// Everything where the note has it.
    pub const STILL: Self = Self {
        level: 1.0,
        pan: 0.0,
        pitch: 1.0,
        filter: 1.0,
        resonance: 1.0,
        index: 1.0,
        detune: 1.0,
        drive: 1.0,
        position: 0.0,
        air: 1.0,
        tempo: 0.0,
    };
}
