use super::strike::CURVED;
use super::{Glide, Note, has_ended, louder, moved, resonance};
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step, glide, pulse_step, saw_step};
use prime_signal::{SvfState, svf_step};

const DEFAULT_HZ: f32 = 110.0;
const LOWEST_CUTOFF: f32 = 20.0;
/// Less than a level's, because moving by equal intervals already falls fast at first.
const SWEEP_BEND: f32 = 2.0;
const AMP: AdsrParams = AdsrParams {
    attack: 0.003,
    decay: 0.2,
    sustain: 0.6,
    release: 0.1,
};
const FILTER: AdsrParams = AdsrParams {
    attack: 0.005,
    decay: 0.2,
    sustain: 0.0,
    release: 0.1,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bass303Settings {
    pub amp: AdsrParams,
    filter: AdsrParams,
    square: bool,
    hz: f32,
    cutoff: f32,
    q: f32,
    sweep: f32,
    accent: f32,
    slide_seconds: f32,
}

impl Bass303Settings {
    pub fn read(params: Params) -> Self {
        Self {
            amp: params
                .group("envelope")
                .envelope(params.group("ampAdsr").envelope(AMP)),
            filter: params.group("filterAdsr").envelope(FILTER),
            square: params
                .one_of("wave", &[("square", true), ("sawtooth", false)])
                .unwrap_or(false),
            hz: params
                .number("frequency", 1.0..=20_000.0)
                .unwrap_or(DEFAULT_HZ),
            cutoff: params.number("cutoff", 1.0..=20_000.0).unwrap_or(400.0),
            q: resonance(params.number("resonance", 0.0..=30.0).unwrap_or(12.0)),
            sweep: params
                .number("envDepth", -20_000.0..=20_000.0)
                .unwrap_or(3_000.0),
            accent: params.number("accentAmount", 1.0..=2.0).unwrap_or(1.5),
            slide_seconds: params
                .seconds("slideTime")
                .or(params.seconds("glide"))
                .unwrap_or(0.06),
        }
    }

    pub fn decibels(&self) -> f32 {
        20.0 * self.q.log10()
    }

    fn boost(&self, note: Note) -> f32 {
        if note.accent { self.accent } else { 1.0 }
    }

    /// Where the filter is when its envelope is `open` between 0 and 1. It moves by equal intervals.
    fn cutoff(&self, open: f32, boost: f32) -> f32 {
        let peak = ((self.cutoff + self.sweep) * boost).clamp(LOWEST_CUTOFF, 20_000.0);
        glide(self.cutoff, peak, open)
    }
}

/// One oscillator through a resonant filter that sweeps down on every note.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bass303 {
    settings: Bass303Settings,
    pitch: Glide,
    phase: f32,
    filter: SvfState,
    pub filter_level: AdsrState,
    pub amp_level: AdsrState,
    pub gate: u32,
    boost: Glide,
    slide: bool,
}

impl Bass303 {
    pub fn start(settings: Bass303Settings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(settings.hz);
        Self {
            settings,
            pitch: Glide::at(hz),
            phase: 0.0,
            filter: SvfState::REST,
            filter_level: AdsrState::IDLE,
            amp_level: AdsrState::IDLE,
            gate: note.gate,
            boost: Glide::at(settings.boost(note)),
            slide: note.slide,
        }
    }

    /// Move to the next note without starting the envelopes again.
    pub fn slide_to(self, note: Note, sample_rate: f32) -> Option<Self> {
        (self.slide && self.gate > 0).then(|| Self {
            pitch: self.pitch.towards(
                note.frequency.unwrap_or(self.settings.hz),
                self.settings.slide_seconds,
                sample_rate,
            ),
            boost: self.boost.towards(
                self.settings.boost(note),
                self.settings.slide_seconds,
                sample_rate,
            ),
            gate: note.gate,
            slide: note.slide,
            ..self
        })
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let dt = 1.0 / sample_rate;
        let held = self.gate > 0;
        let pitch = self.pitch.step();
        let hz = moved(pitch.now, motion.pitch);
        let (tone, phase) = if settings.square {
            pulse_step(self.phase, hz, sample_rate, 0.5)
        } else {
            saw_step(self.phase, hz, sample_rate)
        };
        let boost = self.boost.step();
        let (open, filter_level) =
            adsr_curve_step(self.filter_level, &settings.filter, SWEEP_BEND, held, dt);
        let cutoff = moved(settings.cutoff(open, boost.now), motion.filter);
        let (filtered, filter) = svf_step(
            self.filter,
            tone,
            cutoff,
            louder(settings.q, motion.resonance),
            sample_rate,
        );
        let (gain, amp_level) = adsr_curve_step(self.amp_level, &settings.amp, CURVED, held, dt);
        let next = Self {
            settings: self.settings,
            pitch,
            phase,
            filter,
            filter_level,
            amp_level,
            gate: self.gate.saturating_sub(1),
            boost,
            slide: self.slide,
        };
        let ended = has_ended(&amp_level);
        (filtered.low * gain * boost.now, (!ended).then_some(next))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const RATE: f32 = 1_000.0;

    fn note(frequency: f32, gate: u32, slide: bool) -> Note {
        Note {
            frequency: Some(frequency),
            bend: 1.0,
            gate,
            velocity: 1.0,
            accent: false,
            slide,
            seed: 0,
            time: 0.0,
        }
    }

    fn playing(gate: u32, slide: bool, samples: usize) -> Bass303 {
        let params = json!({ "slideTime": 0.1 });
        let settings = Bass303Settings::read(Params::new(
            params.as_object().expect("an object of settings"),
        ));
        let start = Bass303::start(settings, note(100.0, gate, slide));
        after(start, samples)
    }

    fn after(voice: Bass303, samples: usize) -> Bass303 {
        (0..samples).fold(voice, |voice, _| {
            voice.step(RATE, Motion::STILL).1.expect("a sounding note")
        })
    }

    #[test]
    fn a_slide_glides_to_the_next_pitch_without_striking_again() {
        let held = playing(50, true, 20);
        let slid = held
            .slide_to(note(200.0, 500, false), RATE)
            .expect("a slide");
        assert_eq!(slid.amp_level, held.amp_level);
        assert_eq!(slid.filter_level, held.filter_level);
        assert_eq!((slid.gate, slid.slide), (500, false));
        let pitches = [0, 25, 50, 75, 100, 150].map(|samples| after(slid, samples).pitch.now);
        for (pitch, expected) in pitches
            .iter()
            .zip([100.0, 125.0, 150.0, 175.0, 200.0, 200.0])
        {
            assert!((pitch - expected).abs() < 0.01, "{pitches:?}");
        }
    }

    #[test]
    fn the_filter_opens_by_equal_intervals_and_an_accent_opens_it_further() {
        let params = json!({ "cutoff": 400, "envDepth": 2_800 });
        let settings = Bass303Settings::read(Params::new(
            params.as_object().expect("an object of settings"),
        ));
        for (open, boost, expected) in [
            (0.0, 1.0, 400.0),
            (0.5, 1.0, 1_131.4),
            (1.0, 1.0, 3_200.0),
            (1.0, 1.5, 4_800.0),
            (0.0, 1.5, 400.0),
        ] {
            assert!((settings.cutoff(open, boost) / expected - 1.0).abs() < 1e-3);
        }
        let closing = Bass303Settings {
            sweep: -5_000.0,
            ..settings
        };
        assert!((closing.cutoff(1.0, 1.0) - LOWEST_CUTOFF).abs() < 0.01);
    }

    #[test]
    fn only_a_held_sliding_note_slides() {
        let next = note(200.0, 500, false);
        assert_eq!(playing(50, false, 20).slide_to(next, RATE), None);
        assert_eq!(playing(20, true, 20).slide_to(next, RATE), None);
        assert!(playing(20, true, 19).slide_to(next, RATE).is_some());
    }
}
