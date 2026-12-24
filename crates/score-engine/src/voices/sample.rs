use super::Note;
use crate::convert::{approximate, exact, narrow};
use crate::params::Params;
use crate::sound::{Frame, Sound};

/// Seconds a sample that is let go takes to fall silent.
const FADE: f32 = 0.005;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SampleSettings {
    sound: Sound,
    rate: f64,
    pub looped: bool,
}

impl SampleSettings {
    pub fn read(params: Params, sound: Sound) -> Self {
        Self {
            sound,
            rate: f64::from(params.number("rate", 0.01..=100.0).unwrap_or(1.0)),
            looped: params.flag("loop"),
        }
    }
}

/// A sound file. What it plays depends only on how long ago it started.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sample {
    settings: SampleSettings,
    age: u32,
    /// Samples until it is let go. `None` plays to the end.
    gate: Option<u32>,
}

impl Sample {
    pub fn start(settings: SampleSettings, note: Note) -> Self {
        Self {
            settings,
            age: 0,
            gate: (note.gate > 0).then_some(note.gate),
        }
    }

    pub fn step(self, sample_rate: f32) -> (Frame, Option<Self>) {
        let position = f64::from(self.age) * self.settings.rate;
        let level = match self.gate {
            Some(gate) if self.age > gate => {
                1.0 - approximate(self.age - gate) / (FADE * sample_rate)
            }
            _ => 1.0,
        };
        let length = exact(self.settings.sound.frames().len() as u64);
        let over = length == 0.0 || level <= 0.0 || (!self.settings.looped && position >= length);
        if over {
            return ([0.0; 2], None);
        }
        let next = Self {
            age: self.age.saturating_add(1),
            ..self
        };
        (self.settings.at(position).map(|x| x * level), Some(next))
    }
}

impl SampleSettings {
    /// The sound at a position between two frames, on a smooth curve through the four around it.
    fn at(&self, position: f64) -> Frame {
        let frames = self.sound.frames();
        let whole = position.floor();
        let part = narrow(position - whole);
        let [before, from, to, after] =
            [-1.0, 0.0, 1.0, 2.0].map(|offset| self.frame(frames, whole + offset));
        if part == 0.0 {
            return from;
        }
        let side = |a: f32, b: f32, c: f32, d: f32| {
            let slope = (c - a) / 2.0;
            let bend = a - 2.5 * b + 2.0 * c - 0.5 * d;
            let twist = 1.5 * (b - c) + (d - a) / 2.0;
            b + part * (slope + part * (bend + part * twist))
        };
        let ([a0, a1], [b0, b1], [c0, c1], [d0, d1]) = (before, from, to, after);
        [side(a0, b0, c0, d0), side(a1, b1, c1, d1)]
    }

    /// Silent before the start and after the end, unless it loops.
    fn frame(&self, frames: &[Frame], place: f64) -> Frame {
        let place = if self.looped {
            place.rem_euclid(exact(frames.len() as u64))
        } else {
            place
        };
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "checked to be 0 or more, and a sound is far shorter than 2^53 frames"
        )]
        let found = (place >= 0.0).then_some(place as usize);
        found
            .and_then(|place| frames.get(place))
            .copied()
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    const RATE: f32 = 1_000.0;

    fn heard(sound: Vec<Frame>, params: &Value, gate: u32, steps: usize) -> Vec<Frame> {
        let settings = SampleSettings::read(
            Params::new(params.as_object().expect("an object of settings")),
            Sound::new(sound),
        );
        let note = Note {
            frequency: None,
            gate,
            accent: false,
            slide: false,
            seed: 0,
            time: 0.0,
        };
        let mut voice = Some(Sample::start(settings, note));
        (0..steps)
            .map_while(|_| {
                let (frame, next) = voice?.step(RATE);
                voice = next;
                next.map(|_| frame)
            })
            .collect()
    }

    /// Rises by 1/64 a frame, which `f32` holds exactly.
    fn ramp(length: u16) -> Vec<Frame> {
        (0..length)
            .map(|n| [f32::from(n) / 64.0, -f32::from(n) / 64.0])
            .collect()
    }

    #[test]
    fn plays_a_sound_exactly_and_ends_with_it() {
        assert_eq!(heard(ramp(50), &json!({}), 0, 100), ramp(50));
    }

    #[test]
    fn a_rate_moves_through_the_sound_faster_or_slower() {
        let fast = heard(ramp(50), &json!({ "rate": 2 }), 0, 100);
        assert_eq!(
            (fast.len(), fast.get(10)),
            (25, Some(&[20.0 / 64.0, -20.0 / 64.0]))
        );
        let slow = heard(ramp(50), &json!({ "rate": 0.5 }), 0, 200);
        assert_eq!(slow.len(), 100);
        for (n, [left, right]) in (0_u16..).zip(slow).skip(2).take(90) {
            assert!((left - f32::from(n) / 128.0).abs() < 1e-6 && (left + right).abs() < 1e-6);
        }
    }

    #[test]
    fn between_frames_it_follows_the_wave() {
        let wave = |t: f32| (t * 0.3).sin();
        let sound = (0_u8..100).map(|n| [wave(f32::from(n)); 2]).collect();
        let slow = heard(sound, &json!({ "rate": 0.25 }), 0, 380);
        for (n, [left, _]) in (0_u16..).zip(slow).skip(8) {
            let expected = wave(f32::from(n) / 4.0);
            assert!((left - expected).abs() < 0.002, "{left} at {n}");
        }
    }

    #[test]
    fn a_loop_repeats_without_a_seam_until_it_is_let_go() {
        let period = |n: u16| (f32::from(n) * std::f32::consts::TAU / 40.0).sin();
        let sound: Vec<Frame> = (0..40).map(|n| [period(n); 2]).collect();
        let looped = heard(sound, &json!({ "loop": true, "rate": 1.5 }), 200, 1_000);
        for (n, [left, _]) in (0_u16..).zip(&looped).take(200) {
            let expected = (f32::from(n) * 1.5 * std::f32::consts::TAU / 40.0).sin();
            assert!((left - expected).abs() < 0.01, "{left} at {n}");
        }
        assert!((204..=206).contains(&looped.len()), "{}", looped.len());
    }

    #[test]
    fn a_length_cuts_a_sound_short_with_a_fade() {
        let short = heard(vec![[1.0; 2]; 500], &json!({}), 100, 500);
        assert_eq!(short.get(100), Some(&[1.0; 2]));
        assert!((short.get(102).expect("a fade")[0] - 0.6).abs() < 1e-5);
        assert_eq!(short.len(), 105);
    }

    #[test]
    fn an_empty_sound_is_over_at_once() {
        assert_eq!(
            heard(vec![], &json!({ "loop": true }), 10, 10),
            Vec::<Frame>::new()
        );
    }
}
