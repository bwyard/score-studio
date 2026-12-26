//! Playing a note by hand never allocates or frees memory.

use score_voices::{Instrument, Key, Knobs, LiveNote};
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
    let names = [
        "synth", "supersaw", "bass-303", "piano", "guitar", "rhodes", "trumpet", "hammond",
        "fmsynth", "fm6", "noise", "kick909", "crash", "tom", "theremin", "bowed", "blown",
    ];
    let instruments = names.map(|name| Instrument::named(name, &[]).expect(name));
    let before = CALLS.with(Cell::get);
    let mut loudest = 0.0_f32;
    for instrument in &instruments {
        let mut note = LiveNote::start(instrument, Key::default(), Knobs::default(), 48_000.0);
        for n in 0..9_600 {
            match n {
                2_400 => note.turn(Knobs {
                    pitch: 3.0,
                    filter: 1.0,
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
