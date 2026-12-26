//! How much of one core notes played by hand need. Run with `cargo run --release -p score-voices --example notes`.
//! Add `-- 24 piano fm6` for a number of notes and some of the instruments.

use score_voices::{Instrument, Key, Knobs, LiveNote, Unknown};
use std::hint::black_box;
use std::time::Instant;

const RATE: u16 = 48_000;
const SECONDS: u16 = 10;
/// Samples worked out in one go.
const BLOCK: u16 = 128;
const USUAL: [&str; 14] = [
    "synth", "supersaw", "pad", "bass-303", "piano", "guitar", "rhodes", "trumpet", "hammond",
    "fmsynth", "fm6", "noise", "bowed", "blown",
];

/// The share of a core that `count` held notes need on average, and in the slowest block.
fn load(instrument: &Instrument, count: u16) -> [f64; 2] {
    let rate = f32::from(RATE);
    // Each on another key. One that has faded is struck again, so all of them always sound.
    let start = |n: u16| {
        let key = Key {
            hz: Some(110.0 * (f32::from(n) / 12.0).exp2()),
            seed: n.into(),
            ..Key::default()
        };
        LiveNote::start(instrument, key, Knobs::default(), rate)
    };
    let mut notes: Vec<_> = (0..count).map(start).collect();
    let block = f64::from(BLOCK) / f64::from(RATE);
    let blocks = SECONDS * (RATE / BLOCK);
    let (mut sum, mut slowest) = (0.0, 0.0_f64);
    for _ in 0..blocks {
        let begin = Instant::now();
        for (n, note) in (0..).zip(&mut notes) {
            if note.is_over() {
                *note = start(n);
            }
            for _ in 0..BLOCK {
                black_box(note.step());
            }
        }
        let part = begin.elapsed().as_secs_f64() / block;
        sum += part;
        slowest = slowest.max(part);
    }
    [sum / f64::from(blocks), slowest]
}

fn main() -> Result<(), Unknown> {
    let mut args = std::env::args().skip(1).peekable();
    let count = args
        .peek()
        .and_then(|count| count.parse().ok())
        .unwrap_or(24);
    let names: Vec<_> = args.filter(|name| name.parse::<u16>().is_err()).collect();
    let names = if names.is_empty() {
        USUAL.map(String::from).into()
    } else {
        names
    };
    println!("{count} notes at once, share of one core on average and in the slowest block:");
    for name in names {
        let [usual, slowest] = load(&Instrument::named(&name, &[])?, count);
        println!(
            "{name:<16}{:>7.1}% {:>7.1}%",
            100.0 * usual,
            100.0 * slowest
        );
    }
    Ok(())
}
