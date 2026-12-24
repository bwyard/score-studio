use crate::convert::whole;
use crate::sound::Frame;

/// The recent past of a signal. Values are only ever added, one per sample, and the oldest make room.
#[derive(Clone, Debug)]
pub struct Past {
    values: Box<[Frame]>,
    /// Samples since the start. A value lives at its time, modulo the length.
    now: usize,
}

impl Past {
    /// Silence, long enough to look back `samples`. The length is a power of two.
    pub fn silent(samples: usize) -> Self {
        Self {
            values: vec![[0.0; 2]; (samples + 1).next_power_of_two()].into(),
            now: 0,
        }
    }

    pub fn reaches(&self, samples: usize) -> bool {
        samples < self.values.len()
    }

    fn at(&self, time: usize) -> usize {
        time & (self.values.len() - 1)
    }

    /// The value `samples` before now.
    pub fn ago(&self, samples: usize) -> Frame {
        let place = self.at(self.now.wrapping_sub(samples));
        self.values.get(place).copied().unwrap_or_default()
    }

    /// The same between two samples, in a straight line.
    pub fn between(&self, samples: f32) -> Frame {
        let before = samples.floor();
        let part = samples - before;
        let place = whole(f64::from(before)) as usize;
        let ([a, b], [c, d]) = (self.ago(place), self.ago(place + 1));
        [a + (c - a) * part, b + (d - b) * part]
    }

    pub fn append(&mut self, value: Frame) {
        let place = self.at(self.now);
        if let Some(oldest) = self.values.get_mut(place) {
            *oldest = value;
        }
        self.now = self.now.wrapping_add(1);
    }
}
