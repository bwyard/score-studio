//! How much of one core notes played by hand need. Run with `cargo run --release -p score-voices --example notes`.
//! Add `-- 24 piano fm6` for a number of notes and some of the instruments.
//!
//! It measures the time on the clock, so the slowest block is often one in which the system did something else. Of 100
//! blocks, 99 are faster than the number before it, which says more about the notes.

use score_voices::{Instrument, Key, Knobs, LiveNote, Unknown};
use std::hint::black_box;
use std::time::Instant;

const RATE: u16 = 48_000;
const SECONDS: u16 = 10;
/// Samples worked out in one go.
const BLOCK: u16 = 128;
const USUAL: [&str; 16] = [
    "synth",
    "supersaw",
    "pad",
    "bass-303",
    "piano",
    "guitar",
    "rhodes",
    "trumpet",
    "hammond",
    "fmsynth",
    "fm6",
    "noise",
    "bowed",
    "blown",
    "rain",
    "stringmachine",
];

/// The time on the clock that `count` held notes take, as a share of the time they last: on average, in all but one of 100
/// blocks, and in the slowest one.
fn load(instrument: &Instrument, count: u16) -> [f64; 3] {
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
    let mut parts = Vec::new();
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
        parts.push(begin.elapsed().as_secs_f64() / block);
    }
    let mean = parts.iter().sum::<f64>() / f64::from(blocks);
    parts.sort_by(f64::total_cmp);
    let at = |place: usize| parts.get(place).copied().unwrap_or_default();
    [mean, at(parts.len() * 99 / 100), at(parts.len() - 1)]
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
    println!("{count} notes at once, share of one core on the clock:");
    println!(
        "{:<16}{:>8} {:>8} {:>8}",
        "", "average", "99 of 100", "slowest"
    );
    for name in names {
        let [mean, most, slowest] =
            load(&Instrument::named(&name, &[])?, count).map(|share| 100.0 * share);
        println!("{name:<16}{mean:>7.1}% {most:>8.1}% {slowest:>7.1}%");
    }
    Ok(())
}
