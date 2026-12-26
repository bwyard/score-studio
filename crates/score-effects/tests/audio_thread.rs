//! No effect allocates or frees memory after its start.

use score_effects::{
    Echo, EchoSettings, Grains, GrainsSettings, Resonator, ResonatorSettings, Reverb,
    ReverbSettings,
};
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
fn turning_every_setting_never_allocates_or_frees() {
    let mut reverb = Reverb::new(ReverbSettings::default(), 48_000.0);
    let mut echo = Echo::new(EchoSettings::default(), 4.0, 48_000.0);
    let mut grains = Grains::new(GrainsSettings::default(), 4.0, 1, 48_000.0);
    let mut body = Resonator::new(ResonatorSettings::default(), 32, 48_000.0);
    let before = CALLS.with(Cell::get);
    assert!(before > 0, "nothing is counted");
    for n in 0..20_000_u16 {
        let x = f32::from(n % 1_000) / 1_000.0;
        let room = ReverbSettings {
            amount: x,
            length: 30.0 * x,
            brightness: x,
            size: x,
            wait: 0.5 * x,
        };
        let echoes = EchoSettings {
            amount: x,
            time: 9.0 * x,
            repeats: x,
        };
        let pieces = GrainsSettings {
            amount: x,
            time: 9.0 * x,
            size: 0.5 * x,
            density: 16.0 * x,
            pitch: 48.0 * x - 24.0,
            scatter: x,
            spread: x,
            freeze: n % 3_000 > 2_000,
        };
        let string = ResonatorSettings {
            amount: x,
            pitch: 12_000.0 * x,
            structure: x,
            brightness: x,
            length: 30.0 * x,
            position: x,
            boost: 48.0 * x,
        };
        reverb.step(echo.step(grains.step([x; 2], pieces), echoes), room);
        body.step([x; 2], string);
        if n % 1_000 == 0 {
            reverb.jump_to(room);
            echo.jump_to(echoes);
            grains.silence();
            grains.jump_to(pieces);
            body.jump_to(string);
            body.silence();
            body.strike(x);
        }
    }
    assert_eq!(CALLS.with(Cell::get), before);
}
