use super::{tuned, white_noise};
use crate::convert::approximate;
use crate::motion::Motion;
use crate::params::Params;
use prime_signal::{SvfState, svf_step};

/// Seconds between the hands, and until each burst has lost two thirds. Fitted to a recording of the machine.
const APART: f32 = 0.010_7;
const HANDS: f32 = 4.0;
const BURST_FADE: f32 = 0.0025;
const LAST_FADE: f32 = 0.011;
/// Level of the room behind them.
const ROOM: f32 = 0.22;
const Q: f32 = 1.1;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Clap909Settings {
    tone: f32,
    /// Seconds until the room has lost two thirds.
    fade: f32,
}

impl Clap909Settings {
    pub fn read(params: Params) -> Self {
        Self {
            tone: params.number("tone", 100.0..=20_000.0).unwrap_or(1_150.0),
            fade: params.seconds("decay").unwrap_or(0.6) / 5.0,
        }
    }
}

/// Four bursts of noise, as several hands never quite together, and the room behind them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Clap909 {
    settings: Clap909Settings,
    age: u32,
    front: SvfState,
    room: SvfState,
    noise: u32,
}

impl Clap909 {
    pub fn start(settings: Clap909Settings, seed: u32) -> Self {
        Self {
            settings,
            age: 0,
            front: SvfState::REST,
            room: SvfState::REST,
            noise: seed,
        }
    }

    #[inline]
    pub fn step(self, sample_rate: f32, motion: Motion) -> (f32, Option<Self>) {
        let settings = &self.settings;
        let age = approximate(self.age) / sample_rate;
        let hand = (age / APART).floor().min(HANDS - 1.0);
        let since = age - hand * APART;
        let fade = if hand < HANDS - 1.0 {
            BURST_FADE
        } else {
            LAST_FADE
        };
        let bursts = (-since / fade).exp();
        let room = ROOM * (-age / settings.fade.max(1e-3)).exp() * (age / APART).min(1.0);
        let tone = tuned(settings.tone, motion);
        let (hiss, noise) = white_noise(self.noise);
        let (front, front_filter) = svf_step(self.front, hiss * bursts, tone, Q, sample_rate);
        // The room keeps the middle and loses the rest.
        let (behind, room_filter) =
            svf_step(self.room, hiss * room, tone * 0.85, 2.0 * Q, sample_rate);
        let next = Self {
            settings: self.settings,
            age: self.age.saturating_add(1),
            front: front_filter,
            room: room_filter,
            noise,
        };
        let ended = bursts.max(room) < 1e-3;
        (2.0 * (front.band + behind.band), (!ended).then_some(next))
    }
}
