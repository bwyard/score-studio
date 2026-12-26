//! Rain falls by chance, and still the same way in every render of a song.

use crate::common::{SAMPLE_RATE, bar, peak, plan, play_bar, sounds, track};
use rayon::ThreadPoolBuilder;
use score_engine::{Engine, Frame, prepare};
use serde_json::{Value, json};

const BARS: u64 = 4;

fn moving(setting: &str, low: f32, high: f32) -> Value {
    json!({ "setting": setting, "low": low, "high": high, "source": { "shape": "sine", "phase": 0.2, "turns": 3 } })
}

/// Showers with every setting at another place, some that move, and others in every bar. All end before the bar does.
fn showers(number: u64) -> Value {
    let notes = json!([
        { "beat": 0.1 * number as f64, "frequency": 880, "seconds": 0.6 },
        { "beat": 1.3, "frequency": 220, "seconds": 0.4, "params": { "density": 0.9, "spread": 0.8 } },
        { "beat": 2, "frequency": 1_760, "seconds": 0.5, "velocity": 0.6, "pitch": 3 }
    ]);
    let tracks = (0..6_u8).map(|n| {
        let part = f32::from(n) / 5.0;
        let settings =
            json!({ "density": part, "spread": 1.0 - part, "ring": part, "brightness": part });
        let mut rain = track(&format!("rain {n}"), "rain", settings, notes.clone());
        if n % 2 == 1 {
            rain["movement"] = json!([
                moving("drive", 0.0, 1.0),
                moving("detune", 0.0, 1.0),
                moving("pitch", -2.0, 2.0)
            ]);
        }
        rain
    });
    plan(number, tracks.collect())
}

/// The bars from `first` on.
fn heard(
    first: u64,
    sizes: &[usize],
    render: impl Fn(Engine, &mut [Frame]) -> Engine,
) -> Vec<Frame> {
    let mut sizes = sizes.iter().cycle();
    let mut engine = Engine::new(bar(&showers(first)), SAMPLE_RATE);
    let mut sound = Vec::new();
    for number in first + 1..=BARS {
        let size = || *sizes.next().expect("a size");
        let (heard, played) = play_bar(engine, size, &render);
        sound.extend(heard);
        engine = played.next_bar(Some(bar(&showers(number)))).0;
    }
    sound
}

fn assert_same(a: &[Frame], b: &[Frame], what: &str) {
    assert_eq!(a.len(), b.len(), "{what}");
    let bits = |frame: &Frame| frame.map(f32::to_bits);
    let first = a.iter().zip(b).position(|(a, b)| bits(a) != bits(b));
    assert_eq!(first, None, "{what}");
}

#[test]
fn it_is_the_same_in_blocks_of_any_size() {
    let one_by_one = heard(0, &[1], |engine, block| {
        let (frame, engine) = engine.step();
        block.fill(frame);
        engine
    });
    assert!(one_by_one.iter().any(|frame| frame[0].abs() > 0.1));
    for sizes in [&[1][..], &[15], &[64], &[7, 300, 64, 1_000], &[96_000]] {
        let sound = heard(0, sizes, Engine::render);
        assert_same(&sound, &one_by_one, &format!("{sizes:?}"));
    }
}

#[test]
fn it_is_the_same_on_any_number_of_cores() {
    let alone = heard(0, &[480], Engine::render);
    for cores in [1, 2, 3, 6] {
        let pool = ThreadPoolBuilder::new().num_threads(cores).build();
        let shared = pool
            .expect("threads")
            .install(|| heard(0, &[480], Engine::render_on_all_cores));
        assert_same(&shared, &alone, &format!("{cores} cores"));
    }
}

#[test]
fn it_is_the_same_when_the_song_starts_in_the_middle() {
    let whole = heard(0, &[480], Engine::render);
    for first in 1..BARS {
        let later = heard(first, &[480], Engine::render);
        let start = whole.len() - later.len();
        assert_same(&later, &whole[start..], &format!("from bar {first}"));
    }
}

#[test]
fn it_is_the_same_after_a_stop_in_the_middle_of_a_shower() {
    let play = |engine: Engine, count: usize| {
        let mut block = vec![[0.0; 2]; count];
        (engine.render(&mut block), block)
    };
    let start = || Engine::new(bar(&showers(1)), SAMPLE_RATE);
    let whole = play(start(), 96_000).1;
    for stop in [1, 4_801, 20_007, 50_000] {
        let (engine, before) = play(start(), stop);
        let saved = engine.clone();
        drop(engine);
        let after = play(saved, 96_000 - stop).1;
        assert_same(&[before, after].concat(), &whole, &format!("at {stop}"));
    }
}

/// A song that moves the filter means the one behind the rain. The rain itself stays as bright as it was set.
#[test]
fn a_moving_filter_does_not_change_the_drops_too() {
    let filter = json!([{ "effect": "filter", "params": { "frequency": 1_000, "moves": true } }]);
    let sweep = json!([moving("filter", -2.0, 2.0)]);
    let notes =
        |filter: Value| json!([{ "beat": 0, "frequency": 880, "seconds": 1.5, "filter": filter }]);
    let play = |tracks: Vec<Value>| -> Vec<f32> {
        let engine = Engine::new(bar(&plan(0, tracks)), SAMPLE_RATE);
        let mut block = vec![[0.0; 2]; 90_000];
        let _ = engine.render(&mut block);
        block.iter().map(|frame| frame[0]).collect()
    };
    let apart =
        |a: &[f32], b: &[f32]| peak(&a.iter().zip(b).map(|(a, b)| a - b).collect::<Vec<_>>());

    // The same filter on the bus that dry rain goes through.
    let mut own = track("rain", "rain", json!({}), notes(json!(0)));
    let mut dry = own.clone();
    own["effects"] = filter.clone();
    own["movement"] = sweep.clone();
    dry["out"] = json!("behind");
    let mut behind = track("behind", "bus", json!({}), json!([]));
    behind["effects"] = filter.clone();
    behind["movement"] = sweep;
    let (own, wanted) = (play(vec![own]), play(vec![dry, behind]));
    assert!(peak(&wanted) > 0.1);
    let most = apart(&own, &wanted) / peak(&wanted);
    assert!(most < 1e-3, "{most} apart in a sweep");

    // A note with a filter of its own, two octaves up.
    let mut own = track("rain", "rain", json!({}), notes(json!(2)));
    own["effects"] = filter;
    let mut fixed = track("rain", "rain", json!({}), notes(json!(0)));
    fixed["effects"] =
        json!([{ "effect": "filter", "params": { "frequency": 4_000, "moves": true } }]);
    let (own, wanted) = (play(vec![own]), play(vec![fixed]));
    let most = apart(&own, &wanted) / peak(&wanted);
    assert!(most < 1e-3, "{most} apart in a note");
}

#[test]
fn it_is_as_loud_at_the_lowest_and_highest_sample_rate() {
    let level = |rate: u32| {
        let note = json!([{ "beat": 0, "frequency": 220, "seconds": 1.5 }]);
        let settings = json!({ "density": 0.7, "spread": 0, "brightness": 0.3 });
        let plan = plan(0, vec![track("rain", "rain", settings, note)]).to_string();
        let plan = score_plan::read_plan(&plan).expect("a valid plan");
        let ready = prepare(&plan, rate, sounds()).expect("a playable plan");
        let mut block = vec![[0.0; 2]; rate as usize];
        let _ = Engine::new(ready.bar, rate).render(&mut block);
        assert!(block.iter().flatten().all(|x| x.is_finite()), "{rate}");
        let power: f32 = block.iter().map(|frame| frame[0] * frame[0]).sum();
        10.0 * (power / rate as f32).log10()
    };
    let usual = level(SAMPLE_RATE);
    for rate in [1_000, 8_000, 192_000, 768_000] {
        let apart = (level(rate) - usual).abs();
        assert!(apart < 3.0, "{rate}: {apart} dB apart");
    }
}
