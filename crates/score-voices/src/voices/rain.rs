//! Rain: drops that fall by chance, each a sine that rings and fades, with a short splash of noise.
//!
//! The waits between drops are drawn so that a drop is as likely at one moment as at any other, as in real rain. A few
//! rings take turns. A drop that lands on one which still rings gives it another push and another pitch. Its wave goes
//! on from where it is, so nothing jumps.

use super::line::{EVERY, Line};
use super::strike::CURVED;
use super::{Note, has_ended, moved, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use crate::sound::Frame;
use prime_osc::{AdsrParams, AdsrState, adsr_curve_step};
use prime_random::prng_next;
use std::f32::consts::TAU;

const LANES: usize = 4;
const GROUPS: usize = 3;
/// Drops in a second with `density` at 0, and how many times more there are at 1.
const FEWEST: f32 = 1.0;
const MORE: f32 = 1_000.0;
/// Octaves to either side of the note with `spread` at 1.
const WIDEST: f32 = 2.0;
/// Seconds in which a drop loses two thirds of its level with `ring` at 0, and how many times longer it takes at 1.
const CLICK: f32 = 0.002;
const LONGER: f32 = 200.0;
/// Octaves above the note up to which the highs are heard with `brightness` at 0, and how many more at 1.
const DARKEST: f32 = 0.5;
const BRIGHTER: f32 = 6.0;
/// How much softer than the loudest drop the softest is.
const SOFTER: f32 = 0.75;
/// How much each drop gives way when many ring at once, so that a downpour is about as loud as a drop.
const CROWDED: f32 = 1.2;
/// Level of the splash with `brightness` at 1, and seconds until it is there and until it fades.
const SPLASH: f32 = 0.5;
const LANDS: f32 = 0.000_2;
const SPLASHES: f32 = 0.001_5;
/// Seconds in which a ring stops that is turned higher than can be heard.
const GONE: f32 = 0.001;
/// How loud the rings of each lane are on the left. The other way round on the right.
const LEFT: [f32; LANES] = [0.949, 1.304, 0.548, 1.049];
/// Makes the noise on the right another one.
const RIGHT: u32 = 0x9E37_79B9;
/// So that it is about as loud as the other instruments.
const LEVEL: f32 = 1.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RainSettings {
    pub level: AdsrParams,
    density: f32,
    spread: f32,
    ring: f32,
    brightness: f32,
}

impl RainSettings {
    pub fn read(params: Params) -> Self {
        let share = |name: &str, usual: f32| params.number(name, 0.0..=1.0).unwrap_or(usual);
        Self {
            level: params.group("envelope").envelope(AdsrParams {
                attack: 0.002,
                decay: 0.2,
                sustain: 0.9,
                release: 0.3,
            }),
            density: share("density", 0.5),
            spread: share("spread", 0.3),
            ring: share("ring", 0.5),
            brightness: share("brightness", 0.5),
        }
    }

    /// Seconds that a drop rings.
    fn ringing(&self) -> f32 {
        CLICK * LONGER.powf(self.ring)
    }

    /// How many times higher than the note the highs go.
    fn open(&self) -> f32 {
        (DARKEST + BRIGHTER * self.brightness).exp2()
    }
}

/// Drops in a second.
fn rate(density: f32) -> f32 {
    FEWEST * MORE.powf(density.clamp(0.0, 1.0))
}

/// The highest tone that is heard.
fn ceiling(sample_rate: f32) -> f32 {
    (0.49 * sample_rate).min(20_000.0)
}

/// Rings side by side, so that the processor can move them all at once.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Rings {
    /// Where each is on its circle. What is heard is its height.
    height: [f32; LANES],
    across: [f32; LANES],
    /// The step along it: shorter than 1, so that the circle shrinks.
    ahead: [f32; LANES],
    turn: [f32; LANES],
    /// Pitch, before the note is moved.
    hz: [f32; LANES],
}

impl Rings {
    #[inline]
    fn step(&mut self) -> [f32; LANES] {
        let places = self.height.iter_mut().zip(&mut self.across);
        for ((height, across), (ahead, turn)) in places.zip(self.ahead.iter().zip(&self.turn)) {
            let now = *height;
            *height = ahead * now + turn * *across;
            *across = ahead * *across - turn * now;
        }
        self.height
    }

    fn tune(&mut self, lane: usize, seconds: f32, sample_rate: f32, pitch: f32) {
        let (Some(ahead), Some(turn), Some(hz)) = (
            self.ahead.get_mut(lane),
            self.turn.get_mut(lane),
            self.hz.get(lane),
        ) else {
            return;
        };
        let (hz, highest) = (hz * pitch, ceiling(sample_rate));
        let seconds = if hz < highest { seconds } else { GONE };
        let keeps = left(seconds, sample_rate);
        let (sine, cosine) = (TAU * hz.min(highest) / sample_rate).sin_cos();
        (*ahead, *turn) = (keeps * cosine, keeps * sine);
    }
}

/// What is left after one sample of what falls by two thirds in `seconds`.
fn left(seconds: f32, sample_rate: f32) -> f32 {
    (-1.0 / (seconds * sample_rate)).exp()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rain {
    settings: RainSettings,
    hz: f32,
    /// Chance of the drops, and noise left and right.
    chance: u32,
    seeds: [u32; 2],
    rings: [Rings; GROUPS],
    /// The ring of the next drop, and how much of a drop is to fall before it.
    next: usize,
    wait: f32,
    /// How many drops fall in one sample.
    falls: f32,
    /// Power of the splashes, and their level as it is heard.
    splashes: f32,
    splash: f32,
    /// How much of its way it goes in a sample, and what is left of the power after one.
    lands: f32,
    stays: f32,
    /// Both sides after the highs are taken away.
    heard: Frame,
    opening: Line,
    pitch: f32,
    spread: f32,
    /// Level of one drop among so many.
    drop: f32,
    level: AdsrState,
    gain: Line,
    /// Whether the filter knob turns the brightness. In a song, a filter that moves is the one behind the rain.
    pub by_hand: bool,
    pub age: u32,
    pub gate: u32,
}

impl Rain {
    pub fn start(settings: RainSettings, note: Note) -> Self {
        Self {
            settings,
            hz: note.frequency.unwrap_or(880.0),
            chance: prng_next(note.seed).1,
            seeds: [note.seed, note.seed ^ RIGHT],
            rings: [Rings::default(); GROUPS],
            next: 0,
            wait: 0.0,
            falls: 0.0,
            splashes: 0.0,
            splash: 0.0,
            lands: 1.0,
            stays: 0.0,
            heard: [0.0; 2],
            opening: Line::at(0.0),
            pitch: 1.0,
            spread: 0.0,
            drop: 1.0,
            level: AdsrState::IDLE,
            gain: Line::at(0.0),
            by_hand: false,
            age: 0,
            gate: note.gate,
        }
    }

    fn look_ahead(&mut self, sample_rate: f32, motion: Motion) {
        let settings = self.settings;
        let dt = approximate(EVERY) / sample_rate;
        let (gain, level) = adsr_curve_step(self.level, &settings.level, CURVED, self.gate > 0, dt);
        self.level = level;
        self.gain = self.gain.towards(gain);

        let rate = rate(settings.density * motion.drive);
        self.falls = rate / sample_rate;
        self.drop = (1.0 + CROWDED * rate * settings.ringing()).sqrt().recip();
        self.spread = (settings.spread * motion.detune).clamp(0.0, 1.0);

        let turned = if self.by_hand { motion.filter } else { 1.0 };
        let cutoff = moved(self.hz * motion.pitch, settings.open() * turned);
        let opening = 1.0 - (-TAU * cutoff / sample_rate).exp();
        if self.age == 0 {
            self.lands = 1.0 - left(LANDS, sample_rate);
            self.stays = left(SPLASHES / 2.0, sample_rate);
            self.opening = Line::at(opening);
        }
        self.opening = self.opening.towards(opening);

        if (self.pitch - motion.pitch).abs() > 0.0 {
            self.pitch = motion.pitch;
            let seconds = settings.ringing();
            for rings in &mut self.rings {
                for lane in 0..LANES {
                    rings.tune(lane, seconds, sample_rate, motion.pitch);
                }
            }
        }
    }

    fn draw(&mut self) -> f32 {
        let (draw, chance) = prng_next(self.chance);
        self.chance = chance;
        draw
    }

    /// One drop. The first is as loud as any, and at the pitch of the note.
    fn fall(&mut self, sample_rate: f32) {
        let [wait, first, second, soft] = std::array::from_fn(|_| self.draw());
        self.wait = -(1.0 - wait).max(f32::MIN_POSITIVE).ln();
        let (apart, loud) = if self.age == 0 {
            (0.0, 1.0)
        } else {
            (first + second - 1.0, 1.0 - SOFTER * soft)
        };
        let hz = self.hz * (WIDEST * self.spread * apart).exp2();
        let heard = 5.0 * (1.0 - hz * self.pitch / ceiling(sample_rate));
        let push = loud * self.drop * heard.clamp(0.0, 1.0);
        self.splashes += push * push;
        let (group, lane) = (self.next / LANES, self.next % LANES);
        self.next = (self.next + 1) % (LANES * GROUPS);
        if let Some(rings) = self.rings.get_mut(group) {
            for (across, own) in rings
                .across
                .iter_mut()
                .zip(&mut rings.hz)
                .skip(lane)
                .take(1)
            {
                *across += push;
                *own = hz;
            }
            rings.tune(lane, self.settings.ringing(), sample_rate, self.pitch);
        }
    }

    /// The next frame, or nothing when the note is over.
    #[inline]
    pub fn step(&mut self, sample_rate: f32, motion: Motion) -> Option<Frame> {
        if self.age.is_multiple_of(EVERY) {
            if self.age > 0 && has_ended(&self.level) {
                return None;
            }
            self.look_ahead(sample_rate, motion);
        }
        let mut lanes = [0.0; LANES];
        for rings in &mut self.rings {
            for (sum, height) in lanes.iter_mut().zip(rings.step()) {
                *sum += height;
            }
        }
        if self.wait <= 0.0 {
            self.fall(sample_rate);
        }
        self.wait -= self.falls;

        let opening = self.opening.now();
        self.splash += (self.splashes.sqrt() - self.splash) * self.lands;
        self.splashes *= self.stays;
        let brightness = self.settings.brightness;
        // As loud at every sample rate, however little of it gets through.
        let share = SPLASH * brightness * ((2.0 - opening) / opening).sqrt();
        let splash = self.splash * share;
        let [left, right] = self.seeds.map(white_noise);
        self.seeds = [left.1, right.1];
        let sides = lanes.iter().zip(LEFT.iter().zip(LEFT.iter().rev()));
        let [a, b] = sides.fold([0.0; 2], |[a, b], (x, (left, right))| {
            [a + x * left, b + x * right]
        });
        let gain = LEVEL * self.gain.now();
        let [before, other] = self.heard;
        self.heard = [
            before + opening * (a + splash * left.0 - before),
            other + opening * (b + splash * right.0 - other),
        ];
        self.gain = self.gain.next();
        self.opening = self.opening.next();
        self.age = self.age.saturating_add(1);
        self.gate = self.gate.saturating_sub(1);
        Some(self.heard.map(|x| x * gain))
    }
}
