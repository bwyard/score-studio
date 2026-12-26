//! The sound does not depend on how the work is divided.

use crate::common::{SAMPLE_RATE, bar, everything, frames, plan, play_bar, track};
use score_engine::{Engine, Frame, player};
use serde_json::json;

const BARS: u64 = 4;

/// The test signal with every voice and effect, in blocks of the sizes given, over and over.
fn heard(sizes: &[usize], render: impl Fn(Engine, &mut [Frame]) -> Engine) -> Vec<Frame> {
    let mut sizes = sizes.iter().cycle();
    let mut sound = Vec::new();
    let mut engine = Engine::new(bar(&everything(0)), SAMPLE_RATE);
    for number in 1..=BARS {
        let size = || *sizes.next().expect("a size");
        let (heard, played) = play_bar(engine, size, &render);
        sound.extend(heard);
        engine = played.next_bar(Some(bar(&everything(number)))).0;
    }
    sound
}

fn assert_same(a: &[Frame], b: &[Frame], what: &str) {
    assert_eq!(a.len(), b.len(), "{what}");
    assert_eq!(a.iter().zip(b).position(|(a, b)| a != b), None, "{what}");
}

#[test]
fn it_is_the_same_in_blocks_of_any_size_and_on_any_number_of_cores() {
    let one_by_one = heard(&[1], |engine, block| {
        let (frame, engine) = engine.step();
        block.fill(frame);
        engine
    });
    assert_same(&heard(&[512], Engine::render), &one_by_one, "512");
    assert_same(
        &heard(&[7, 300, 64, 1_000], Engine::render),
        &one_by_one,
        "uneven",
    );
    let shared = heard(&[441, 512], Engine::render_on_all_cores);
    assert_same(&shared, &one_by_one, "all cores");
}

#[test]
fn a_player_on_all_cores_stops_at_the_bar_line() {
    let start = || player(bar(&everything(0)), SAMPLE_RATE).1;
    let mut expected = vec![0.0; 2 * 192_000];
    start().fill(&mut expected, 2);

    let mut player = start();
    let mut heard = Vec::new();
    let counts = [(); 6].map(|()| {
        let mut block = vec![9.0; 2 * 40_000];
        let count = player.fill_to_bar_line_on_all_cores(&mut block, 2);
        heard.extend_from_slice(&block[..2 * count]);
        assert!(block[2 * count..].iter().all(|sample| *sample == 9.0));
        count
    });
    assert_eq!(counts, [40_000, 40_000, 16_000, 40_000, 40_000, 16_000]);
    assert_same(heard.as_chunks().0, expected.as_chunks().0, "two bars");
}

#[test]
fn a_player_needs_a_bar_only_at_a_bar_line_without_the_next_one() {
    let (mut feed, mut player) = player(bar(&everything(0)), SAMPLE_RATE);
    let mut block = vec![0.0; 2 * 96_000];
    player.fill_to_bar_line_on_all_cores(&mut block[..2_000], 2);
    assert!(!player.needs_bar(), "in the middle of a bar");
    player.fill_to_bar_line_on_all_cores(&mut block, 2);
    assert!(player.needs_bar(), "nothing was sent");
    feed.send(bar(&everything(2))).expect("room in the queue");
    assert!(player.needs_bar(), "only a later bar was sent");
    feed.send(bar(&everything(1))).expect("room in the queue");
    assert!(!player.needs_bar(), "the next bar was sent");
}

#[test]
fn says_how_far_the_bar_line_is() {
    let engine = Engine::new(bar(&everything(0)), SAMPLE_RATE);
    assert_eq!(engine.until_bar_line(500), 500);
    let engine = engine.render(&mut vec![[0.0; 2]; 95_900]);
    assert_eq!(engine.until_bar_line(500), 100);
}

#[test]
fn a_render_goes_on_past_the_bar_line() {
    let play = |size: usize| {
        let mut block = vec![[0.0; 2]; size];
        let engine = Engine::new(bar(&everything(0)), SAMPLE_RATE);
        let engine = engine.render(&mut block);
        (block, engine.bar_number())
    };
    let (long, number) = play(100_000);
    assert_eq!(number, 1);
    assert_same(&play(96_000).0, &long[..96_000], "the first bar");
}

/// Half of what the thread of an audio device can count on. Copies of whole tracks do not fit.
#[test]
fn it_plays_on_a_small_stack() {
    let bars: Vec<_> = (0..=BARS).map(|n| bar(&everything(n))).collect();
    let play = move || {
        let mut bars = bars.into_iter();
        let mut engine = Engine::new(bars.next().expect("a bar"), SAMPLE_RATE);
        for next in bars {
            engine = play_bar(engine, || 256, Engine::render)
                .1
                .next_bar(Some(next))
                .0;
        }
        engine.bar_number()
    };
    let thread = std::thread::Builder::new()
        .stack_size(256 * 1024)
        .spawn(play);
    assert_eq!(
        thread.expect("a thread").join().expect("the last bar"),
        BARS
    );
}

/// Its ensemble follows the time in the song, so it is the same whether the song came from the start or not.
#[test]
fn a_string_machine_is_the_same_in_a_song_that_starts_in_the_middle() {
    let chord = |number| {
        let notes = [220.0, 261.63, 329.63]
            .map(|hz| json!({ "beat": 0, "seconds": 0.8, "frequency": hz, "pitch": 5 }));
        let settings = json!({ "ensemble": 1, "cello": 0.5 });
        bar(&plan(
            number,
            vec![track("a", "stringmachine", settings, json!(notes))],
        ))
    };
    let start = Engine::new(chord(0), SAMPLE_RATE);
    let (sounds, _) = (1..4).fold((Vec::new(), start), |(mut sounds, engine), number| {
        let (_, engine) = frames(engine, 96_000);
        let (engine, _) = engine.next_bar(Some(chord(number)));
        sounds.push(frames(engine.clone(), 96_000).0);
        (sounds, engine)
    });
    for (number, sound) in (1..).zip(&sounds) {
        let mut own = Engine::new(chord(number), SAMPLE_RATE);
        let mut block = vec![[0.0; 2]; 441];
        let mut heard = Vec::new();
        while heard.len() < 96_000 {
            own = own.render_on_all_cores(&mut block);
            heard.extend_from_slice(&block);
        }
        assert_same(&heard[..96_000], sound, "from its own bar");
    }
    assert!(sounds[0] != sounds[1], "the ensemble has moved on");
}
