//! How much of one processor core each effect takes: `cargo run --release -p score-effects --example cost`.

use score_effects::{
    Echo, EchoSettings, Frame, Resonator, ResonatorSettings, Reverb, ReverbSettings,
};
use std::hint::black_box;
use std::time::Instant;

const SAMPLE_RATE: u16 = 48_000;
const SECONDS: u16 = 10;

/// Percent of a core for playing a saw through `step`. The best of five runs, because other programs only slow it down.
fn cost(mut step: impl FnMut(Frame) -> Frame) -> f64 {
    let saw = |n: u16| 0.2 * (f32::from(n % 436) / 218.0 - 1.0);
    let run = |_| {
        let start = Instant::now();
        for n in (0..SECONDS).flat_map(|_| 0..SAMPLE_RATE) {
            black_box(step([saw(n); 2]));
        }
        start.elapsed().as_secs_f64()
    };
    (0..5).map(run).fold(f64::MAX, f64::min) / f64::from(SECONDS) * 100.0
}

/// Microseconds of the slowest sample. Each one counts with the best of 50 runs, so that it is the effect that is slow and
/// not another program.
fn slowest(mut step: impl FnMut(Frame) -> Frame) -> f64 {
    let mut best = vec![f64::MAX; 1_024];
    for _ in 0..50 {
        for best in &mut best {
            let start = Instant::now();
            black_box(step([0.1; 2]));
            *best = best.min(start.elapsed().as_secs_f64() * 1e6);
        }
    }
    best.into_iter().fold(0.0, f64::max)
}

fn main() {
    let rate = f32::from(SAMPLE_RATE);
    println!("Percent of one core, stereo at {SAMPLE_RATE} Hz");
    println!("nothing        {:.3}", cost(|frame| frame));

    let room = ReverbSettings::default();
    let mut reverb = Reverb::new(room, rate);
    println!(
        "reverb         {:.3}",
        cost(|frame| reverb.step(frame, room))
    );

    let echoes = EchoSettings::default();
    let mut echo = Echo::new(echoes, 4.0, rate);
    println!(
        "echo           {:.3}",
        cost(|frame| echo.step(frame, echoes))
    );

    let still = ResonatorSettings::default();
    for modes in [8, 16, 32, 64] {
        let mut body = Resonator::new(still, modes, rate);
        let resting = cost(|frame| body.step(frame, still));
        let mut pitch = still.pitch;
        let mut turn = |frame| {
            pitch = if pitch > 400.0 { 200.0 } else { pitch + 0.01 };
            body.step(frame, ResonatorSettings { pitch, ..still })
        };
        let turning = cost(&mut turn);
        let slowest = slowest(turn);
        println!(
            "resonator, {modes:2}  {resting:.3}, and {turning:.3} while its pitch is turned, slowest sample {slowest:.1} us"
        );
    }
}
