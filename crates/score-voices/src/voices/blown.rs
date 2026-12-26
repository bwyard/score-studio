//! A pipe that is blown: a flute, where the breath is a jet of air across an edge, and a clarinet, where a reed opens
//! and closes.
//!
//! Both are one loop, and what keeps it going is the only thing that differs. The reed lets in ζ (1 - Δ) √Δ of air
//! when the pressure outside is Δ higher than inside, and nothing from Δ = 1 on, when it is shut. The pipe of a
//! clarinet is shut at that end, so the wave comes back upside down and the loop is half as long. The jet of a flute
//! blows into the pipe or past it, V tanh((y + a) / b), and the farther y the edge is from its middle, the louder the
//! even overtones. It takes half a wave to get to the edge, so the pipe sounds at its own pitch, however hard it is
//! blown.
//!
//! - M. E. `McIntyre`, R. T. Schumacher and J. Woodhouse, "On the oscillations of musical instruments" (1983)
//! - J. O. Smith, "Physical Audio Signal Processing" (2010), for a reed at the end of a loop
//! - P.-A. Taillard and J. Kergomard, "An analytical prediction of the bifurcation scheme of a clarinet-like
//!   instrument: effects of resonator losses" (2015), for the air a reed lets in
//! - N. H. Fletcher and L. M. Douglas, "Harmonic generation in organ pipes, recorders, and flutes" (1980), for the jet
//! - V. Välimäki, M. Karjalainen, Z. Jánosy and U. K. Laine, "A real-time DSP implementation of a flute model" (1992)

use super::Note;
use super::waveguide::{BRIGHTER, Loss, Ring, Sum, TOGETHER, Wave};
use crate::convert::whole;
use crate::motion::Motion;
use crate::params::Params;
use prime_osc::{AdsrParams, lfo_sine};
use std::f32::consts::FRAC_PI_2;

/// How much air the reed lets in next to what the pipe takes, ζ.
const REED: f32 = 0.4;
/// Pressure of the breath, next to the one that shuts the reed, with `breath` at 0 and 1.
const SOFTEST: f32 = 0.42;
const HARDEST: f32 = 0.87;
/// How far the jet swings with `breath` at 0 and 1, next to the least that keeps the pipe going.
const NARROW: f32 = 1.5;
const WIDE: f32 = 6.0;
/// How far the edge is from the middle of the jet, next to its width.
const ASIDE: f32 = 0.4;
/// Pitch in Hz up to which more of a wave gets out of a flute the higher it is, and how
/// many times higher than the note that is at most, or a low one would be all breath.
const OPEN: f32 = 1_500.0;
const FURTHEST: f32 = 4.0;
/// What is left of a wave after both ends.
const REED_KEEPS: f32 = 0.95;
const JET_KEEPS: f32 = 0.9;
/// How much less that is in a flute that starts, and for how many waves. It gets to the same sound, but sooner.
const EAGER: f32 = 0.5;
const SETTLED: f32 = 6.0;
/// Share of its level that a wave of 3 kHz loses in the pipe.
const ROUNDED: f32 = 0.1;
/// How much of the breath is heard by itself, next to the note.
const HISS: f32 = 0.25;
/// How much a flute that is blown softly is raised, so that it stays about as loud.
const SOFT: f32 = 0.35;
/// So that both are about as loud as the other instruments.
const FLUTE: f32 = 0.52;
const CLARINET: f32 = 0.52;

/// What the breath makes swing.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Mouth {
    /// A flute.
    Jet,
    /// A clarinet.
    Reed,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlownSettings {
    pub level: AdsrParams,
    mouth: Mouth,
    breath: f32,
    air: f32,
    brightness: f32,
    touch: f32,
}

impl BlownSettings {
    pub fn read(params: Params) -> Self {
        let share = |name: &str, usual: f32| params.number(name, 0.0..=1.0).unwrap_or(usual);
        let sounds = [("flute", Mouth::Jet), ("clarinet", Mouth::Reed)];
        Self {
            level: params.group("envelope").envelope(AdsrParams {
                attack: 0.04,
                decay: 0.15,
                sustain: 0.9,
                release: 0.1,
            }),
            mouth: params.one_of("sound", &sounds).unwrap_or(Mouth::Jet),
            breath: share("breath", 0.5),
            air: share("air", 0.3),
            brightness: share("brightness", 0.5),
            touch: share("touch", 0.5),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Blown {
    settings: BlownSettings,
    /// Where the jet is: the sum of half a wave, around half a wave ago.
    jet: Sum,
    pub wave: Wave,
}

/// The jet on its way into the pipe and out of it. It has the shape of a hyperbolic tangent, and costs less.
#[inline]
fn jet(place: f32) -> f32 {
    place / (1.0 + place * place).sqrt()
}

/// How far the jet swings for a wave whose mean over half of it is 1.
fn swing(breath: f32) -> f32 {
    // That mean is less than the height of the wave.
    let least = FRAC_PI_2 * (1.0 + ASIDE * ASIDE).powf(1.5);
    NARROW * (WIDE / NARROW).powf(breath) * least
}

/// How much higher the pressure outside a reed is than inside, when the two together with the air it lets in make
/// `both`.
#[inline]
fn reed(both: f32) -> f32 {
    if both >= 1.0 {
        return both;
    }
    // The root of it, where the curve is a polynomial. Air that flows back opens the reed further.
    let (goal, back) = (both.abs(), if both < 0.0 { 1.0 } else { -1.0 });
    let root = (0..4).fold(goal.sqrt(), |root, _| {
        let square = root * root;
        let miss = square + REED * root * (1.0 + back * square) - goal;
        let slope = 2.0 * root + REED * (1.0 + 3.0 * back * square);
        (root - miss / slope.max(0.1)).max(0.0)
    });
    (root * root).copysign(both)
}

impl Blown {
    pub fn start(settings: BlownSettings, note: Note) -> Self {
        let hz = note.frequency.unwrap_or(440.0);
        Self {
            settings,
            jet: Sum::default(),
            wave: Wave::start(note, hz, settings.touch, settings.level),
        }
    }

    /// Already swinging as it will, so that it is on the right pitch from the start.
    fn settle(&mut self, breath: f32) {
        let steps = self.wave.steps;
        let swing = swing(breath) / FRAC_PI_2;
        let mouth = self.settings.mouth;
        self.wave.long = Ring::filled(|ago| {
            let sine = lfo_sine((1.0 - ago / steps).rem_euclid(1.0));
            match mouth {
                Mouth::Jet => jet(ASIDE + swing * sine) - jet(ASIDE),
                Mouth::Reed => 0.3 * sine,
            }
        });
        let steps = whole(f64::from(steps)) as usize;
        for ago in steps / 4 + 1..=steps * 3 / 4 {
            self.jet.step(self.wave.long.ago(ago), 0.0);
        }
    }

    /// The next samples of the pipe, before the note fades in or out.
    fn swing(&mut self, sample_rate: f32, motion: Motion) -> [f32; TOGETHER] {
        let settings = self.settings;
        let rate = self.wave.rate(sample_rate, motion);
        let breath = (settings.breath * motion.drive).clamp(0.0, 1.0);
        if self.wave.is_new() {
            self.settle(breath);
        }
        let open = BRIGHTER * settings.brightness + 1.5 * (breath - 0.5);
        let corner = match settings.mouth {
            Mouth::Jet => OPEN.min(FURTHEST * rate / self.wave.steps),
            Mouth::Reed => 0.0,
        };
        self.wave.open(open, corner, sample_rate, motion);
        let rounding = Loss::rounding(ROUNDED, 3_000.0, rate);
        let air = (settings.air * motion.air).clamp(0.0, 1.0);
        let air = air * air;
        let steps = whole(f64::from(self.wave.steps)) as usize;
        let half = self.wave.steps / 2.0;
        let waves = self.wave.seconds(sample_rate) * rate / self.wave.steps;
        let Self { jet: sum, .. } = self;
        let Wave {
            long: pipe,
            loss,
            ear,
            hiss,
            reader,
            ..
        } = &mut self.wave;
        match settings.mouth {
            Mouth::Reed => reader.read(rate / sample_rate, || {
                let pressure = SOFTEST + (HARDEST - SOFTEST) * breath;
                let pressure = pressure * (1.0 + 0.1 * air * hiss.step());
                let comes = -REED_KEEPS * loss.step(pipe.ago(steps / 2 - 1), rounding);
                let inside = pressure - reed(pressure - 2.0 * comes);
                pipe.push(inside - comes);
                CLARINET * ear.step(inside / pressure, HISS * air * hiss.step())
            }),
            Mouth::Jet => {
                let straight = jet(ASIDE);
                let keeps = JET_KEEPS - EAGER * (-waves / SETTLED).exp();
                let rough = air * (1.0 - JET_KEEPS) / (1.0 - keeps);
                let swing = swing(breath);
                let lift = 1.0 + SOFT * (1.0 - breath) * (1.0 - breath);
                reader.read(rate / sample_rate, || {
                    let comes = keeps * loss.step(pipe.ago(steps - 1), rounding);
                    let (new, old) = (pipe.ago(steps / 4), pipe.ago(steps * 3 / 4));
                    // Half of the first and the last, so that the middle is half a wave ago.
                    let mean = (sum.step(new, old) + (old - new) / 2.0) / half;
                    let edge = ASIDE + rough * hiss.step();
                    let blown = (1.0 - keeps) * (jet(edge - swing * mean) - straight);
                    pipe.push(comes + blown);
                    FLUTE * ear.step(lift * (comes + blown), HISS * air * hiss.step())
                })
            }
        }
    }

    /// The next sample, or nothing when the note is over.
    #[inline]
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<f32> {
        if self.wave.is_empty() {
            if self.wave.is_over() {
                return None;
            }
            let sound = self.swing(sample_rate, motion);
            self.wave.fill(sound, sample_rate);
        }
        Some(self.wave.next())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_jet_goes_as_far_into_the_pipe_as_out_of_it_and_no_further_than_all_of_it() {
        assert!((jet(0.01) - 0.01).abs() < 1e-5);
        assert!((jet(1.0) - std::f32::consts::FRAC_1_SQRT_2).abs() < 1e-6);
        assert!((jet(-1.0) + jet(1.0)).abs() < 1e-6);
        assert!((0.999..=1.0).contains(&jet(1e3)));
    }

    /// A flute without the noise of its breath, a loop of 256 steps long.
    fn flute(breath: f32) -> Blown {
        let settings = BlownSettings {
            level: AdsrParams {
                attack: 0.0,
                decay: 0.0,
                sustain: 1.0,
                release: 0.0,
            },
            mouth: Mouth::Jet,
            breath,
            air: 0.0,
            brightness: 0.5,
            touch: 0.0,
        };
        let note = Note {
            frequency: Some(100.0),
            velocity: 1.0,
            seed: 1,
            gate: u32::MAX,
            bend: 1.0,
            accent: false,
            slide: false,
            time: 0.0,
        };
        Blown::start(settings, note)
    }

    fn power(wave: impl Iterator<Item = f32>) -> f32 {
        wave.map(|x| x * x).sum()
    }

    #[test]
    fn a_flute_starts_close_to_the_wave_it_settles_on() {
        for (breath, most) in [(0.0, 0.1), (0.5, 0.12), (1.0, 0.18)] {
            let mut first = flute(breath);
            first.settle(breath);
            let mut later = flute(breath);
            // A hundred waves.
            for _ in 0..48_000 {
                later.step(48_000.0, Motion::STILL);
            }
            let wave = |blown: &Blown, by: usize| {
                let place = |ago: usize| blown.wave.long.ago((ago + by) % 256 + 1);
                (0..256).map(place).collect::<Vec<_>>()
            };
            let start = wave(&first, 0);
            // Wherever in its wave the later one is.
            let apart = (0..256).map(|by| {
                let later = wave(&later, by);
                power(start.iter().zip(later).map(|(a, b)| a - b))
            });
            let least = apart.fold(f32::MAX, f32::min) / power(start.iter().copied());
            assert!(least < most, "{breath}: {least}");
        }
    }

    #[test]
    fn a_flute_starts_with_the_breath_that_a_movement_gives_it() {
        let half = Motion {
            drive: 0.5,
            ..Motion::STILL
        };
        let (mut moved, mut set) = (flute(0.8), flute(0.4));
        for n in 0..4_800 {
            let both = [
                moved.step(48_000.0, half),
                set.step(48_000.0, Motion::STILL),
            ];
            assert_eq!(both[0], both[1], "at {n}");
        }
    }

    #[test]
    fn the_jet_is_where_the_half_wave_around_half_a_wave_ago_says() {
        for waves in [0, 10] {
            let mut blown = flute(0.5);
            for _ in 0..=waves * 480 {
                blown.step(48_000.0, Motion::STILL);
            }
            let half: f32 = (65..=192).map(|ago| blown.wave.long.ago(ago)).sum();
            assert!((blown.jet.step(0.0, 0.0) - half).abs() < 1e-3, "{half}");
        }
    }

    #[test]
    fn a_reed_lets_in_what_its_curve_says_and_nothing_when_it_is_shut() {
        for both in [1.0, 1.5, 9.0] {
            assert!((reed(both) - both).abs() < 1e-6);
        }
        for n in -200..100_i16 {
            let both = f32::from(n) / 100.0;
            let apart = reed(both);
            let air = REED * (1.0 - apart) * apart.abs().sqrt().copysign(apart);
            assert!((apart + air - both).abs() < 1e-5, "{both}: {apart}");
        }
    }
}
