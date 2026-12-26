//! Playing never allocates or frees memory.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::float_cmp,
    clippy::manual_assert_eq,
    clippy::needless_pass_by_value,
    clippy::unnecessary_box_returns,
    reason = "small known numbers, exact comparisons on purpose, failures that must not print every sample, and helpers that read like a plan"
)]

#[allow(dead_code, reason = "this program needs only a few of the helpers")]
#[path = "engine/common.rs"]
mod common;

use common::{SAMPLE_RATE, bar, everything, plan};
use score_engine::{QUEUED_BARS, player};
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

const BAR: usize = 96_000;

#[test]
fn playing_never_allocates_or_frees() {
    let (mut feed, mut player) = player(bar(&everything(0)), SAMPLE_RATE);
    for number in [1, 2, 3, 1, 2, 3] {
        feed.send(bar(&everything(number)))
            .expect("room in the queue");
    }
    let mut block = [0.0; 1_024];
    let before = CALLS.with(Cell::get);
    // Bars 0 to 3 with replaced bars in the queue, then a repeat.
    (0..5 * BAR / 512).for_each(|_| player.fill(&mut block, 2));
    assert_eq!(CALLS.with(Cell::get), before);
    assert_eq!(std::iter::from_fn(|| feed.next_played()).count(), 4);
}

#[test]
fn keeps_playing_when_the_app_stops_listening() {
    let (mut feed, mut player) = player(bar(&everything(0)), SAMPLE_RATE);
    let mut block = [0.0; 1_024];
    let mut full = false;
    for number in 1..=3 * QUEUED_BARS as u64 {
        full |= feed.send(bar(&plan(number, vec![]))).is_err();
    }
    assert!(full, "a full queue hands the bar back");
    let before = CALLS.with(Cell::get);
    (0..3 * BAR / 512).for_each(|_| player.fill(&mut block, 2));
    assert_eq!(CALLS.with(Cell::get), before);
}

#[test]
fn fits_any_number_of_channels() {
    let render = |channels: usize| {
        let (_feed, mut player) = player(bar(&everything(0)), SAMPLE_RATE);
        let mut output = vec![9.0; 1_000 * channels];
        player.fill(&mut output, channels);
        output
    };
    let stereo = render(2);
    assert!(
        render(6)
            .chunks(6)
            .zip(stereo.chunks(2))
            .all(|(six, two)| six[..2] == *two && six[2..] == [0.0; 4])
    );
    assert!(
        render(1)
            .iter()
            .zip(stereo.chunks(2))
            .all(|(mono, two)| *mono == f32::midpoint(two[0], two[1]))
    );
}
