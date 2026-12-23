//! No text may crash the engine or make it send a bad sample to the speakers.
#![no_main]

use libfuzzer_sys::fuzz_target;
use score_engine::{Engine, Sounds, prepare};
use score_plan::read_plan;

const RATE: u32 = 8_000;
const FRAMES: usize = 2_000;

fuzz_target!(|text: &str| {
    let Ok(plan) = read_plan(text) else { return };
    let Ok(prepared) = prepare(&plan, RATE, &Sounds::new()) else {
        return;
    };
    (0..FRAMES).fold(Engine::new(prepared.bar, RATE), |engine, _| {
        let (frame, engine) = engine.step();
        assert!(frame.iter().all(|x| x.abs() <= 1.0), "{frame:?}");
        engine
    });
});
