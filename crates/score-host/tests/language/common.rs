//! The same helpers as the tests of the engine have.

use score_engine::{Engine, Frame, Sound, Sounds};
use serde_json::{Value, json};
use std::sync::LazyLock;

pub const SAMPLE_RATE: u32 = 48_000;

/// One bar of 4 beats at 120 BPM, so a beat is half a second.
pub fn plan(bar: u64, tracks: Vec<Value>) -> Value {
    json!({ "version": 1, "bar": bar, "bpm": 120, "beatsPerBar": 4, "seed": 7, "tracks": tracks })
}

/// A test tone in `tone.wav`, higher on the right.
pub fn sounds() -> &'static Sounds {
    static SOUNDS: LazyLock<Sounds> = LazyLock::new(|| {
        let side = |n: u16, hz: f32| {
            (f32::from(n) * hz * std::f32::consts::TAU / SAMPLE_RATE as f32).sin() * 0.5
        };
        let tone = (0..24_000).map(|n| [side(n, 200.0), side(n, 300.0)]);
        Sounds::from([("tone.wav".to_string(), Ok(Sound::new(tone.collect())))])
    });
    &SOUNDS
}

/// More than any bar here lasts.
const MOST: usize = 60 * SAMPLE_RATE as usize;

/// Play up to the next bar line, in blocks of at most the sizes given. An engine that never gets there fails, before it
/// fills the memory.
pub fn play_bar(
    engine: Engine,
    mut sizes: impl FnMut() -> usize,
    render: impl Fn(Engine, &mut [Frame]) -> Engine,
) -> (Vec<Frame>, Engine) {
    let mut engine = engine;
    let mut heard = Vec::new();
    while heard.is_empty() || !engine.at_bar_line() {
        let mut block = vec![[9.0; 2]; engine.until_bar_line(sizes())];
        assert!(
            !block.is_empty() && heard.len() < MOST,
            "the bar never ends"
        );
        engine = render(engine, &mut block);
        heard.append(&mut block);
    }
    (heard, engine)
}

pub fn frames(engine: Engine, count: usize) -> (Vec<[f32; 2]>, Engine) {
    let mut frames = vec![[0.0; 2]; count];
    let engine = engine.render(&mut frames);
    (frames, engine)
}

pub fn peak(signal: &[f32]) -> f32 {
    signal.iter().fold(0.0, |peak, x| peak.max(x.abs()))
}

pub fn at(seconds: f32) -> usize {
    (seconds * SAMPLE_RATE as f32) as usize
}

/// Level of one frequency.
pub fn level(signal: &[f32], hz: f32) -> f64 {
    let (re, im) = signal
        .iter()
        .enumerate()
        .fold((0.0, 0.0), |(re, im), (n, &x)| {
            let angle = std::f64::consts::TAU * f64::from(hz) * n as f64 / f64::from(SAMPLE_RATE);
            (
                re + f64::from(x) * angle.cos(),
                im + f64::from(x) * angle.sin(),
            )
        });
    2.0 * re.hypot(im) / signal.len() as f64
}
