use crate::Failure;
use score_engine::{Bar, Sound, Sounds, prepare, sound_paths};
use score_plan::{BarPlan, read_plan};
use std::collections::HashSet;
use std::io::Write;

/// Turns lines of JSON into bars, and says what cannot be played.
pub struct Preparer<'a, L, W> {
    sample_rate: u32,
    load: L,
    sounds: Sounds,
    problems: &'a mut W,
    reported: HashSet<String>,
}

impl<'a, L: FnMut(&str, u32) -> Result<Sound, String>, W: Write> Preparer<'a, L, W> {
    pub fn new(sample_rate: u32, load: L, problems: &'a mut W) -> Self {
        Self {
            sample_rate,
            load,
            sounds: Sounds::new(),
            problems,
            reported: HashSet::new(),
        }
    }

    pub fn read(&mut self, line: &str) -> Result<(BarPlan, Box<Bar>), Failure> {
        let plan = read_plan(line)?;
        let bar = self.prepare(&plan)?;
        Ok((plan, bar))
    }

    /// Prepare a bar, and say once for each thing the engine has to leave out.
    pub fn prepare(&mut self, plan: &BarPlan) -> Result<Box<Bar>, Failure> {
        for path in sound_paths(plan) {
            if !matches!(self.sounds.get(path), Some(Ok(_))) {
                let sound = (self.load)(path, self.sample_rate);
                self.sounds.insert(path.to_string(), sound);
            }
        }
        let prepared = prepare(plan, self.sample_rate, &self.sounds)?;
        for skipped in prepared.skipped {
            self.say_once(skipped.to_string());
        }
        Ok(prepared.bar)
    }

    pub fn say(&mut self, message: &str) {
        // Nobody may be reading the problems. The music goes on.
        let _ = writeln!(self.problems, "{message}");
    }

    pub fn say_once(&mut self, message: String) {
        if !self.reported.contains(&message) {
            self.say(&message);
            self.reported.insert(message);
        }
    }
}

/// An empty bar, in which the last notes ring out.
pub fn silence_after(last: &BarPlan) -> BarPlan {
    BarPlan {
        bar: last.bar + 1,
        tracks: Vec::new(),
        ..last.clone()
    }
}
