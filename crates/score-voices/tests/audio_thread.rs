//! Playing a note by hand never allocates or frees memory.

use score_voices::{Instrument, Key, Knobs, LiveNote, LiveNotes, Setting, Sound};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

struct Counting;

thread_local! {
    static CALLS: Cell<usize> = const { Cell::new(0) };
}

fn count() {
    CALLS.with(|calls| calls.set(calls.get() + 1));
}

#[expect(unsafe_code, reason = "only way to count allocations")]
// SAFETY: forwards every call to the system allocator unchanged.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        count();
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        count();
        unsafe { System.dealloc(ptr, layout) };
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[test]
fn a_note_starts_turns_and_ends_without_allocating() {
    let knocks = Sound::new(
        (0..48_000_u32)
            .map(|n| {
                let age = f32::from(u16::try_from(n % 6_000).expect("small"));
                [(age * 0.13).cos() * (-age / 400.0).exp(); 2]
            })
            .collect(),
    );
    let whole: &[(&str, Setting)] = &[];
    let round = &[("loop", true.into())];
    let fitted = &[("fit", 0.5.into())];
    let fitted_round = &[
        ("fit", 0.0625.into()),
        ("loop", true.into()),
        ("rate", 20.0.into()),
    ];
    let sounds = [whole, round, fitted, fitted_round]
        .map(|settings| Instrument::of_sound(knocks, settings).expect("a sound"));
    let instruments: Vec<Instrument> = Instrument::names()
        .iter()
        .map(|name| Instrument::named(name, &[]).expect(name))
        .chain(sounds)
        .collect();
    let before = CALLS.with(Cell::get);
    let mut loudest = 0.0_f32;
    for instrument in &instruments {
        let mut note = LiveNote::start(instrument, Key::default(), Knobs::default(), 48_000.0);
        for n in 0..9_600 {
            match n {
                2_400 => note.turn(Knobs {
                    pitch: 3.0,
                    filter: 1.0,
                    resonance: 4.0,
                    drive: 2.0,
                    position: -0.5,
                    air: 3.0,
                    level: 4.0,
                    bar: 0.5,
                    ..Knobs::default()
                }),
                4_800 => note.release(),
                7_200 => note.cut(),
                _ => {}
            }
            loudest = loudest.max(note.step()[0]);
        }
        assert!(note.is_over());
    }
    assert_eq!(CALLS.with(Cell::get), before);
    assert!(loudest > 0.1);
}

#[test]
fn many_notes_start_steal_and_end_without_allocating() {
    let round = Sound::new(vec![[0.1; 2]; 4_800]);
    let round = Instrument::of_sound(round, &[("loop", true.into())]).expect("a sound");
    let named = ["synth", "piano", "bowed", "fm6", "supersaw", "crash"]
        .map(|name| Instrument::named(name, &[]).expect(name));
    let mut all: Vec<LiveNotes> = named
        .iter()
        .chain([&round])
        .flat_map(|instrument| {
            [
                LiveNotes::many(instrument, 4, 48_000.0),
                LiveNotes::one(instrument, 48_000.0),
            ]
        })
        .collect();
    let mut block = [[0.0; 2]; 64];
    let before = CALLS.with(Cell::get);
    for notes in &mut all {
        for id in 0..200 {
            notes.press(id, Key::default());
            notes.turn_one(id, Knobs::default());
            notes.play(&mut block);
            notes.sustain(id % 7 == 0);
            // A tap, and a key that was down for longer.
            notes.release(id);
            notes.release(id / 2);
            notes.press(id / 3, Key::default());
        }
        notes.turn(Knobs::default());
        notes.release_all();
        notes.cut_all();
        while !notes.is_silent() {
            notes.play(&mut block);
        }
        notes.step();
    }
    assert_eq!(CALLS.with(Cell::get), before);
}
