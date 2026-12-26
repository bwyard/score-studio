use crate::{Frame, within};

/// The recent past of a signal. Values are only ever added, one per sample, and the oldest make room.
///
/// Looking back works from 1, the last value added, to [`Past::longest`]. Further back it starts over.
#[derive(Clone, Debug)]
pub struct Past<T> {
    values: Box<[T]>,
    /// Samples since the start. A value lives at its time, modulo the length.
    now: usize,
    /// How many values were added since it was silent.
    known: usize,
}

impl<T: Copy + Default> Past<T> {
    /// Silence, long enough to look back `samples`. The length is a power of two.
    #[must_use]
    pub fn silent(samples: usize) -> Self {
        Self {
            values: vec![T::default(); (samples + 1).next_power_of_two()].into(),
            now: 0,
            known: 0,
        }
    }

    /// Samples it can look back, which can be more than it was made for.
    #[must_use]
    pub fn longest(&self) -> usize {
        self.values.len() - 1
    }

    fn at(&self, time: usize) -> usize {
        time & (self.values.len() - 1)
    }

    /// The value `samples` before the next one.
    #[must_use]
    pub fn ago(&self, samples: usize) -> T {
        if samples > self.known {
            return T::default();
        }
        let place = self.at(self.now.wrapping_sub(samples));
        self.values.get(place).copied().unwrap_or_default()
    }

    /// Forget all values, however many there are, as quickly as adding one.
    pub fn silence(&mut self) {
        self.known = 0;
    }

    /// Add the next value.
    pub fn append(&mut self, value: T) {
        let place = self.at(self.now);
        if let Some(oldest) = self.values.get_mut(place) {
            *oldest = value;
        }
        self.now = self.now.wrapping_add(1);
        self.known = self.known.saturating_add(1);
    }
}

impl Past<Frame> {
    #[expect(
        clippy::cast_precision_loss,
        reason = "a sample more or less, in a past of minutes"
    )]
    fn furthest(&self) -> f32 {
        (self.longest() as f32 - 1.0).max(1.0)
    }

    /// The value between two samples, in a straight line.
    #[must_use]
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "`as` keeps the value within range"
    )]
    pub fn between(&self, samples: f32) -> Frame {
        let samples = within(samples, 1.0, self.furthest());
        let before = samples.floor();
        let part = samples - before;
        let place = before as usize;
        let ([a, b], [c, d]) = (self.ago(place), self.ago(place + 1));
        [a + (c - a) * part, b + (d - b) * part]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_looks_back_as_far_as_it_says() {
        let mut past = Past::silent(3);
        for n in 1..=6_u8 {
            past.append(n);
        }
        assert_eq!([1, 2, 3].map(|samples| past.ago(samples)), [6, 5, 4]);
        assert_eq!(
            [3, 4].map(|samples| Past::<u8>::silent(samples).longest()),
            [3, 7]
        );
    }

    #[test]
    fn between_two_samples_it_goes_straight() {
        let mut past = Past::silent(3);
        for x in [1.0, 2.0, 4.0] {
            past.append([x, -x]);
        }
        let [left, right] = past.between(1.25);
        assert!((left - 3.5).abs() < 1e-6 && (right + 3.5).abs() < 1e-6);
        assert_eq!(
            [0.0, f32::INFINITY, f32::NAN].map(|far| past.between(far)[0]),
            [4.0, 2.0, 4.0]
        );
    }

    #[test]
    fn a_silenced_past_knows_only_what_came_later() {
        let mut past = Past::silent(7);
        for n in 1..=20_u8 {
            past.append(n);
        }
        past.silence();
        assert!((1..=7).all(|n| past.ago(n) == 0));
        past.append(21);
        past.append(22);
        assert_eq!([1, 2, 3, 7].map(|n| past.ago(n)), [22, 21, 0, 0]);
        for n in 23..=40 {
            past.append(n);
        }
        assert_eq!([1, 7].map(|n| past.ago(n)), [40, 34]);
    }
}
