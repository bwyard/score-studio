//! What the audio thread does never allocates or frees memory.

#![allow(clippy::unwrap_used, reason = "a failure here is a failed test")]

use score_device::{AHEAD, ahead};
use score_engine::{Sounds, player, prepare};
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
fn taking_frames_never_allocates_or_frees_even_when_there_are_none() {
    let plan = r#"{"version":1,"bar":0,"bpm":120,"beatsPerBar":4,"seed":1,"tracks":[{"id":"a","instrument":"kick909",
        "muted":false,"params":{},"effects":[],"notes":[{"beat":0,"frequency":55,"seconds":0.4}]}]}"#;
    let plan = score_plan::read_plan(plan).unwrap();
    let bar = prepare(&plan, 48_000, &Sounds::new()).unwrap().bar;
    let (_feed, player) = player(bar, 48_000);
    let (mut early, _watch) = ahead(player, 48_000, AHEAD).unwrap();
    let mut block = [0.0_f32; 1_024];
    let before = CALLS.with(Cell::get);
    // Much faster than the sound is worked out, so some of it is missing.
    (0..2_000).for_each(|_| early.fill(&mut block, 2));
    assert_eq!(CALLS.with(Cell::get), before);
}
