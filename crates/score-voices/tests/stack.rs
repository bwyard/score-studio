//! Notes that are played by hand need little room.

#![allow(clippy::expect_used, reason = "a failure here is a failed test")]

use score_voices::{Instrument, Key, Knobs, LiveNote, LiveNotes};

/// A player may hold many in one array, and copies one each time it starts.
#[test]
fn a_note_takes_less_than_2_kilobytes() {
    let bytes = size_of::<LiveNote>();
    assert!(bytes < 2_048, "{bytes}");
}

#[test]
fn every_instrument_plays_on_a_small_stack() {
    let play = || {
        for name in Instrument::names() {
            let instrument = Instrument::named(name, &[]).expect(name);
            let mut many = LiveNotes::many(&instrument, 16, 48_000.0);
            for id in 0..32 {
                many.press(id, Key::default());
                many.play(&mut [[0.0; 2]; 256]);
            }
            let mut notes: [LiveNote; 16] = std::array::from_fn(|_| {
                LiveNote::start(&instrument, Key::default(), Knobs::default(), 48_000.0)
            });
            for note in &mut notes {
                note.turn(Knobs {
                    pitch: 7.0,
                    ..Knobs::default()
                });
                let copy = note.clone();
                for _ in 0..2_000 {
                    note.step();
                }
                *note = copy;
                note.release();
                for _ in 0..2_000 {
                    note.step();
                }
            }
        }
    };
    let thread = std::thread::Builder::new().stack_size(256 * 1_024);
    let player = thread.spawn(play).expect("a thread");
    player.join().expect("it plays to the end");
}
