use super::strike::CURVED;
use super::{Note, has_ended, louder, moved, resonance};
use crate::convert::narrow;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{
    AdsrParams, AdsrState, adsr_curve_step, lfo_sine, lfo_triangle, osc_step, pulse_step, saw_step,
    triangle_step,
};
use prime_signal::{SvfState, svf_step};

const SYNTH: AdsrParams = AdsrParams {
    attack: 0.005,
    decay: 0.08,
    sustain: 0.7,
    release: 0.05,
};
const SAX: AdsrParams = AdsrParams {
    attack: 0.015,
    decay: 0.1,
    sustain: 0.6,
    release: 0.08,
};

/// The filter that makes a saw sound like a reed.
const REED: Filter = Filter {
    keep: Keep::Band,
    hz: 1_200.0,
    q: 2.0,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Wave {
    Sine,
    Triangle,
    Square,
    Saw,
    /// Between triangle, saw and square, and always on its way to the next.
    Morph,
    /// Some of one wave and the rest of another.
    Mixed(MixedWave),
    /// A saw with a gap in it that gets wider and narrower all the time.
    Gapped,
    /// The same with the gap where it is now, as a share of the wave.
    Gap(f32),
    /// A saw that is this many times higher, and starts again with every wave of the note.
    Synced(f32),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MixedWave {
    triangle: f32,
    saw: f32,
    square: f32,
}

/// Seconds a morphing wave takes to come back to where it started.
const MORPH_SECONDS: f32 = 6.0;
/// How often the gap in a saw goes there and back in a second. A whole number of times in `MORPH_SECONDS`.
const GAPS: f32 = 5.0;
/// How much of the gapped wave there is next to the plain one.
const GAPPED: f32 = 0.7;
/// Above this a saw that starts again gets more false tones than overtones.
const HIGHEST_SYNC: f32 = 9_000.0;

impl Wave {
    /// Where a morphing wave is at a time of the song, in seconds. It goes on from note to note.
    pub fn place(time: f64) -> f32 {
        narrow(time.rem_euclid(f64::from(MORPH_SECONDS)))
    }

    /// The wave at some place on its way, in seconds.
    #[inline]
    pub fn at(self, age: f32) -> Self {
        if self == Self::Gapped {
            return Self::Gap(0.5 + 0.38 * lfo_sine((age * GAPS).fract()));
        }
        if self != Self::Morph {
            return self;
        }
        // Up and down between 0 (triangle), 1 (saw) and 2 (square).
        let place = 1.0 + lfo_triangle((age / MORPH_SECONDS).fract());
        Self::Mixed(MixedWave {
            triangle: (1.0 - place).max(0.0),
            saw: 1.0 - (1.0 - place).abs(),
            // As loud as the others: a square has the most of any wave as high as this.
            square: 0.6 * (place - 1.0).max(0.0),
        })
    }

    pub fn read(params: Params) -> Self {
        params
            .one_of(
                "wave",
                &[
                    ("sine", Self::Sine),
                    ("triangle", Self::Triangle),
                    ("square", Self::Square),
                    ("sawtooth", Self::Saw),
                ],
            )
            .unwrap_or(Self::Saw)
    }

    #[inline]
    pub fn step(self, phase: f32, hz: f32, sample_rate: f32) -> (f32, f32) {
        match self {
            Self::Mixed(mixed) => {
                let (saw, next) = saw_step(phase, hz, sample_rate);
                // Never both, so there is no need to work out all three.
                let other = if mixed.triangle > 0.0 {
                    triangle_step(phase, hz, sample_rate).0 * mixed.triangle
                } else {
                    pulse_step(phase, hz, sample_rate, 0.5).0 * mixed.square
                };
                (saw * mixed.saw + other, next)
            }
            Self::Sine => osc_step(phase, hz, sample_rate, lfo_sine),
            Self::Triangle => triangle_step(phase, hz, sample_rate),
            Self::Square => pulse_step(phase, hz, sample_rate, 0.5),
            Self::Saw | Self::Morph | Self::Gapped => saw_step(phase, hz, sample_rate),
            Self::Gap(width) => {
                // A saw minus the same one a little later is a pulse of that width.
                let (saw, next) = saw_step(phase, hz, sample_rate);
                let (later, _) = saw_step((phase + width).fract(), hz, sample_rate);
                ((1.0 + GAPPED) * saw - GAPPED * later, next)
            }
            Self::Synced(multiple) => synced_step(phase, hz, sample_rate, multiple),
        }
    }
}

/// A saw at `multiple` times the pitch, which starts again whenever a wave of the note does.
///
/// It jumps in two ways, and each jump is rounded as in a plain saw of its own pitch: where a wave of its own ends, and
/// where the note starts it again. The second is only as high as the last wave got.
fn synced_step(phase: f32, hz: f32, sample_rate: f32, multiple: f32) -> (f32, f32) {
    let multiple = multiple.min(HIGHEST_SYNC / hz).max(1.0);
    let (note, next) = saw_step(phase, hz, sample_rate);
    let along = next * multiple;
    let place = along.fract();
    let straight = 2.0 * place - 1.0;
    let jumps = if place < 0.5 {
        along >= 1.0
    } else {
        along.floor() + 1.0 < multiple
    };
    let own = if jumps {
        let step = hz * multiple / sample_rate;
        saw_step((place - step).rem_euclid(1.0), hz * multiple, sample_rate).0
    } else {
        straight
    };
    // How far the last of its waves gets, as a share of one.
    let end = multiple - (multiple.ceil() - 1.0);
    let rounding = 2.0 * next - 1.0 - note;
    let mean = (end * end - end) / multiple;
    (own - end * rounding - mean, next)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Keep {
    Low,
    Band,
    High,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Filter {
    pub keep: Keep,
    pub hz: f32,
    pub q: f32,
}

impl Filter {
    /// What a filter has when the song does not say.
    const PLAIN: Self = Self {
        keep: Keep::Low,
        hz: 2_000.0,
        q: 1.0,
    };

    pub fn read(params: Params) -> Self {
        Self::read_or(params, Self::PLAIN)
    }

    /// `Q` is in decibels for low-pass and high-pass, and a plain ratio for band-pass, as in Web Audio.
    pub fn read_or(params: Params, usual: Self) -> Self {
        let keep = params
            .one_of(
                "type",
                &[
                    ("lowpass", Keep::Low),
                    ("bandpass", Keep::Band),
                    ("highpass", Keep::High),
                ],
            )
            .unwrap_or(usual.keep);
        let q = match keep {
            Keep::Band => params.number("Q", 0.01..=100.0).unwrap_or(usual.q),
            Keep::Low | Keep::High => resonance(params.number("Q", -30.0..=30.0).unwrap_or(1.0)),
        };
        Self {
            keep,
            hz: params
                .number("frequency", 1.0..=20_000.0)
                .unwrap_or(usual.hz),
            q,
        }
    }

    /// The same filter with `times` the resonance.
    #[inline]
    pub fn resonating(self, times: f32) -> Self {
        Self {
            q: match self.keep {
                Keep::Band => (self.q * times).max(0.01),
                Keep::Low | Keep::High => louder(self.q, times),
            },
            ..self
        }
    }

    /// Its resonance in decibels. A band never gets louder with it.
    pub fn decibels(&self) -> Option<f32> {
        (self.keep != Keep::Band).then(|| 20.0 * self.q.log10())
    }

    /// How much goes into the filter. A band gets less when it is narrow, so its centre passes at its own level. What is
    /// in the filter keeps its level when the resonance moves.
    fn share(&self) -> f32 {
        match self.keep {
            Keep::Band => 1.0 / self.q,
            Keep::Low | Keep::High => 1.0,
        }
    }

    /// How far a filter at `hz` is open, for [`Self::step_open`].
    #[inline]
    pub fn opening(hz: f32, sample_rate: f32) -> f32 {
        (std::f32::consts::PI * (hz / sample_rate).min(0.49)).tan()
    }

    /// The same as [`Self::step`], with the slow half of the sum done before.
    #[inline]
    pub fn step_open(&self, state: SvfState, input: f32, opening: f32) -> (f32, SvfState) {
        let damping = 1.0 / self.q.max(0.01);
        let input = input * self.share();
        let band =
            (state.band + opening * (input - state.low)) / (1.0 + opening * (opening + damping));
        let low = state.low + opening * band;
        let kept = match self.keep {
            Keep::Low => low,
            Keep::Band => band,
            Keep::High => input - damping * band - low,
        };
        let next = SvfState {
            band: 2.0 * band - state.band,
            low: 2.0 * low - state.low,
        };
        (kept, next)
    }

    #[inline]
    pub fn step(&self, state: SvfState, input: f32, hz: f32, sample_rate: f32) -> (f32, SvfState) {
        let (out, state) = svf_step(state, input * self.share(), hz, self.q, sample_rate);
        let kept = match self.keep {
            Keep::Low => out.low,
            Keep::Band => out.band,
            Keep::High => out.high,
        };
        (kept, state)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SynthSettings {
    pub level: AdsrParams,
    wave: Wave,
    hz: f32,
    filter: Option<Filter>,
    /// Whether a narrower band is made louder.
    is_reed: bool,
}

impl SynthSettings {
    pub fn synth(params: Params) -> Self {
        Self {
            level: params.group("envelope").envelope(SYNTH),
            wave: Wave::read(params),
            hz: params.number("frequency", 1.0..=20_000.0).unwrap_or(440.0),
            filter: params
                .has("filter")
                .then(|| Filter::read(params.group("filter"))),
            is_reed: false,
        }
    }

    /// The same synth with a triangle wave, and a filter only if the song asks for one.
    pub fn arp(params: Params) -> Self {
        let settings = Self::synth(params);
        Self {
            wave: if params.has("wave") {
                settings.wave
            } else {
                Wave::Triangle
            },
            ..settings
        }
    }

    pub fn decibels(&self) -> Option<f32> {
        self.filter.and_then(|filter| filter.decibels())
    }

    pub fn has_filter(&self) -> bool {
        self.filter.is_some()
    }

    pub fn sax(params: Params) -> Self {
        let filter = Filter::read_or(params.group("filter"), REED);
        Self {
            level: params.group("envelope").envelope(SAX),
            wave: Wave::Saw,
            hz: 440.0,
            is_reed: true,
            filter: Some(filter),
        }
    }

    /// A narrower band lets less through, so this keeps the loudness while the middle of it stands out.
    fn boost(&self, filter: Filter) -> f32 {
        if self.is_reed && filter.keep == Keep::Band {
            (filter.q / REED.q).sqrt()
        } else {
            1.0
        }
    }
}

/// One oscillator, an optional filter and an envelope.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Synth {
    settings: SynthSettings,
    hz: f32,
    phase: f32,
    filter: SvfState,
    pub level: AdsrState,
    pub gate: u32,
}

impl Synth {
    pub fn start(settings: SynthSettings, note: Note) -> Self {
        Self {
            settings,
            hz: note.frequency.unwrap_or(settings.hz),
            phase: 0.0,
            filter: SvfState::REST,
            level: AdsrState::IDLE,
            gate: note.gate,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let (tone, phase) =
            settings
                .wave
                .step(self.phase, moved(self.hz, motion.pitch), sample_rate);
        let (filtered, filter) = match &settings.filter {
            Some(filter) => {
                let hz = moved(filter.hz, motion.filter);
                let filter = filter.resonating(motion.resonance);
                let tone = tone * settings.boost(filter);
                filter.step(self.filter, tone, hz, sample_rate)
            }
            None => (tone, self.filter),
        };
        let held = self.gate > 0;
        let (gain, level) =
            adsr_curve_step(self.level, &settings.level, CURVED, held, 1.0 / sample_rate);
        let next = Self {
            phase,
            filter,
            level,
            gate: self.gate.saturating_sub(1),
            ..self
        };
        (filtered * gain, (!has_ended(&level)).then_some(next))
    }
}

#[cfg(test)]
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::float_cmp,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "small known numbers, and a failure here is a failed test"
)]
mod tests {
    use super::*;

    #[test]
    fn a_filter_gives_the_same_when_its_opening_is_worked_out_before() {
        for keep in [Keep::Low, Keep::Band, Keep::High] {
            let filter = Filter {
                keep,
                hz: 900.0,
                q: 3.0,
            };
            let mut states = [SvfState::REST; 2];
            for n in 0..500_u16 {
                let input = f32::from(n % 40) / 20.0 - 1.0;
                let hz = 900.0 + f32::from(n) * 30.0;
                let [a, b] = states;
                let (whole, a) = filter.step(a, input, hz, 48_000.0);
                let opening = Filter::opening(hz, 48_000.0);
                let (split, b) = filter.step_open(b, input, opening);
                assert!((whole - split).abs() < 1e-4, "{keep:?}: {whole}, {split}");
                states = [a, b];
            }
        }
    }

    #[test]
    fn a_wave_that_starts_again_with_itself_is_a_plain_saw() {
        let mut phases = [0.3; 2];
        for n in 0..2_000_u16 {
            let hz = 100.0 + f32::from(n);
            let (saw, a) = saw_step(phases[0], hz, 48_000.0);
            let (synced, b) = Wave::Synced(1.0).step(phases[1], hz, 48_000.0);
            assert!((saw - synced).abs() < 1e-3, "{hz}: {saw}, {synced}");
            phases = [a, b];
        }
    }

    #[test]
    fn a_wave_that_starts_again_has_no_constant_part() {
        for multiple in [1.3, 2.0, 2.5, 5.9] {
            let mean = (0..4_800)
                .scan(0.0, |phase, _| {
                    let (tone, next) = Wave::Synced(multiple).step(*phase, 100.0, 48_000.0);
                    *phase = next;
                    Some(tone)
                })
                .sum::<f32>()
                / 4_800.0;
            assert!(mean.abs() < 2e-3, "{multiple}: {mean}");
        }
    }

    #[test]
    fn a_morphing_wave_goes_through_all_three_and_comes_back() {
        let mix = |age: f32| match Wave::Morph.at(age) {
            Wave::Mixed(mix) => [mix.triangle, mix.saw, mix.square],
            other => panic!("{other:?} does not morph"),
        };
        let places: Vec<_> = (0..=60_u8).map(|n| mix(f32::from(n) / 10.0)).collect();
        for wave in 0..3 {
            assert!(places.iter().any(|mix| mix[wave] > 0.55), "{wave}");
        }
        assert!(places.iter().all(|mix| mix[0] == 0.0 || mix[2] == 0.0));
        assert_eq!(Wave::Saw.at(3.0), Wave::Saw);
    }
}
