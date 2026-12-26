use super::*;
use crate::live::MOST;
use crate::live::tests::{Settings, at, jump, knobs, loudest, named, of_sound, tone};
use proptest::prelude::*;

const RATE: f32 = 48_000.0;
const LIMIT: f32 = MOST + 1e-5;

fn played(notes: &mut LiveNotes, samples: usize) -> Vec<Frame> {
    let mut frames = vec![[9.0; 2]; samples];
    notes.play(&mut frames);
    frames
}

/// A sine that is held at one level, so that every click shows.
fn sine() -> Instrument {
    let steady: Settings = &[
        ("wave", "sine".into()),
        ("envelope.attack", 0.02.into()),
        ("envelope.sustain", 1.0.into()),
        ("envelope.release", 0.05.into()),
    ];
    named("synth", steady)
}

fn soft(hz: f32, velocity: f32) -> Key {
    Key { velocity, ..at(hz) }
}

/// The keys that sound and are not being cut off, in order.
fn ids(notes: &LiveNotes) -> Vec<u32> {
    let sounding = notes.slots.iter().flatten();
    let mut ids: Vec<u32> = sounding
        .filter(|sounding| !sounding.note.is_cut)
        .map(|sounding| sounding.id)
        .collect();
    ids.sort_unstable();
    ids
}

#[test]
fn one_key_sounds_just_like_a_note_by_itself() {
    for name in Instrument::names() {
        let instrument = named(name, &[]);
        let alone = LiveNote::start(&instrument, at(220.0), Knobs::default(), RATE);
        for mut notes in [
            LiveNotes::many(&instrument, 4, RATE),
            LiveNotes::one(&instrument, RATE),
        ] {
            let mut alone = alone.clone();
            notes.press(7, at(220.0));
            for n in 0..9_600 {
                if n == 4_800 {
                    notes.release(7);
                    alone.release();
                }
                assert_eq!(notes.step(), alone.step(), "{name} at {n}");
            }
        }
    }
}

#[test]
fn a_chord_is_the_sum_of_its_notes() {
    let mut notes = LiveNotes::many(&sine(), 3, RATE);
    let mut alone =
        [220.0, 330.0, 440.0].map(|hz| LiveNote::start(&sine(), at(hz), Knobs::default(), RATE));
    for (id, hz) in [(1, 220.0), (2, 330.0), (3, 440.0)] {
        notes.press(id, at(hz));
    }
    assert_eq!(notes.sounding(), 3);
    for _ in 0..9_600 {
        let sum = alone.iter_mut().fold([0.0; 2], |[left, right], note| {
            let [more, other] = note.step();
            [left + more, right + other]
        });
        assert_eq!(notes.step(), sum);
    }
}

#[test]
fn many_loud_notes_are_no_louder_than_one_can_be_and_the_level_comes_back() {
    let mut notes = LiveNotes::many(&named("supersaw", &[]), 64, RATE);
    for id in 0..64_u16 {
        notes.press(id.into(), soft(110.0 + 7.0 * f32::from(id), 4.0));
    }
    let most = loudest(&played(&mut notes, 48_000));
    assert!((FULL..=LIMIT).contains(&most), "{most}");
    notes.release_all();
    played(&mut notes, 96_000);
    assert_eq!(notes.sounding(), 0);
    assert_eq!(notes.reins.held, 1.0);
}

#[test]
fn a_full_house_makes_room_in_3_ms_by_ending_the_least_heard() {
    let mut notes = LiveNotes::many(&sine(), 3, RATE);
    for (id, velocity) in [(1, 1.0), (2, 0.2), (3, 0.6)] {
        notes.press(id, soft(110.0, velocity));
    }
    played(&mut notes, 30_000);
    notes.press(4, at(220.0));
    assert_eq!(ids(&notes), [1, 3, 4]);
    assert_eq!(notes.slots.iter().flatten().count(), 4);
    played(&mut notes, 150);
    assert_eq!(notes.slots.iter().flatten().count(), 3);
    // The new one still rises, so it is not the one to go.
    notes.press(5, at(330.0));
    assert_eq!(ids(&notes), [1, 4, 5]);
}

#[test]
fn among_young_notes_the_oldest_goes_and_one_that_was_let_go_before_them() {
    let mut notes = LiveNotes::many(&sine(), 3, RATE);
    for id in 1..=3 {
        notes.press(id, at(110.0));
        played(&mut notes, 2_000);
    }
    notes.press(4, at(110.0));
    assert_eq!(ids(&notes), [2, 3, 4]);
    notes.release(3);
    played(&mut notes, 100);
    notes.press(5, at(110.0));
    assert_eq!(ids(&notes), [2, 4, 5]);
}

#[test]
fn a_note_that_nobody_heard_yet_leaves_no_trace() {
    let mut notes = LiveNotes::many(&named("kick909", &[]), 1, RATE);
    let mut other = notes.clone();
    notes.press(1, at(50.0));
    notes.press(2, at(60.0));
    other.press(2, at(60.0));
    assert_eq!(played(&mut notes, 2_000), played(&mut other, 2_000));
}

/// So fast that notes have to give their places away before they have faded.
#[test]
fn stealing_never_clicks() {
    for apart in [5, 37, 144, 1_000] {
        for most in [1, 2, 16] {
            let mut notes = LiveNotes::many(&sine(), most, RATE);
            let mut frames = Vec::new();
            for id in 0..200 {
                notes.press(id, at(100.0));
                frames.extend(played(&mut notes, apart));
            }
            // What one note does to the level while it is cut off, and what the waves do.
            let [level, jump] = [loudest(&frames), jump(&frames)];
            let wave = std::f32::consts::TAU * 100.0 / RATE;
            assert!(
                jump < level * (wave + 2.0 / 144.0) + 0.004,
                "{jump} of {level}, {apart} apart, {most} at once"
            );
        }
    }
}

#[test]
fn the_end_of_a_note_without_a_place_fades_in_3_ms() {
    let level = of_sound(
        crate::Sound::new(vec![[0.5, 0.25]; 4_800]),
        &[("loop", true.into())],
    );
    let mut notes = LiveNotes::many(&level, 1, RATE);
    for id in 0..=9 {
        notes.press(id, at(261.625_58));
        played(&mut notes, 1);
    }
    let [left, right] = notes.tail;
    assert!(left > 0.0 && (left - 2.0 * right).abs() < 1e-6);
    notes.cut_all();
    played(&mut notes, 143);
    assert!(notes.left > 0.0);
    played(&mut notes, 3);
    assert_eq!(notes.step(), [0.0; 2]);
}

#[test]
fn the_pedal_holds_notes_until_it_is_let_go() {
    let mut notes = LiveNotes::many(&sine(), 8, RATE);
    notes.press(1, at(220.0));
    notes.press(2, at(330.0));
    notes.sustain(true);
    notes.release(1);
    played(&mut notes, 24_000);
    assert_eq!(ids(&notes), [1, 2]);
    notes.sustain(false);
    played(&mut notes, 4_800);
    assert_eq!(ids(&notes), [2]);
    notes.release(2);
    played(&mut notes, 4_800);
    assert_eq!(notes.sounding(), 0);
}

#[test]
fn a_key_that_is_struck_again_under_the_pedal_does_not_pile_up() {
    let mut notes = LiveNotes::many(&sine(), 8, RATE);
    notes.sustain(true);
    for _ in 0..20 {
        notes.press(1, at(220.0));
        notes.release(1);
        played(&mut notes, 4_800);
    }
    assert_eq!(notes.sounding(), 1);
}

#[test]
fn all_off_means_all_off() {
    let round = of_sound(tone(4_800), &[("loop", true.into())]);
    for instrument in [sine(), round, named("crash", &[])] {
        for mut notes in [
            LiveNotes::many(&instrument, 8, RATE),
            LiveNotes::one(&instrument, RATE),
        ] {
            notes.sustain(true);
            notes.press(1, at(220.0));
            notes.press(2, at(220.0));
            played(&mut notes, 4_800);
            let mut cut = notes.clone();
            cut.cut_all();
            assert_eq!(cut.sounding(), 0);
            played(&mut cut, 146);
            assert_eq!(cut.step(), [0.0; 2]);
            notes.release_all();
            played(&mut notes, 96_000);
            assert_eq!(notes.sounding(), 0);
            // The pedal is up as well.
            notes.press(3, at(220.0));
            notes.release(3);
            played(&mut notes, 96_000);
            assert_eq!(notes.sounding(), 0);
        }
    }
}

#[test]
fn a_knob_turns_every_note_or_one() {
    let quiet = Knobs {
        level: 0.0,
        ..Knobs::default()
    };
    let mut notes = LiveNotes::many(&sine(), 4, RATE);
    notes.press(1, at(220.0));
    notes.press(2, at(330.0));
    notes.turn_one(1, quiet);
    notes.turn_one(9, quiet);
    let mut other = LiveNote::start(&sine(), at(330.0), Knobs::default(), RATE);
    let alone: Vec<Frame> = (0..24_000).map(|_| other.step()).collect();
    let both = played(&mut notes, 24_000);
    assert!(loudest(&both[..4_800]) > 1.2 * loudest(&alone[..4_800]));
    for (one, two) in both.iter().zip(&alone).skip(20_000) {
        assert!((one[0] - two[0]).abs() < 1e-3);
    }
    notes.turn(quiet);
    played(&mut notes, 24_000);
    notes.press(3, at(440.0));
    assert!(loudest(&played(&mut notes, 4_800)) < 1e-3);
}

#[test]
fn a_knob_turns_the_last_note_of_a_key() {
    let mut notes = LiveNotes::many(&sine(), 4, RATE);
    notes.press(1, at(220.0));
    played(&mut notes, 100);
    notes.press(1, at(220.0));
    let up = Knobs {
        pitch: 7.0,
        ..Knobs::default()
    };
    notes.turn_one(1, up);
    let turned: Vec<bool> = notes
        .slots
        .iter()
        .flatten()
        .map(|sounding| sounding.note.knobs == up)
        .collect();
    assert_eq!(turned, [false, true]);
}

#[test]
fn one_note_at_a_time_goes_back_to_the_key_before() {
    let mut notes = LiveNotes::one(&sine(), RATE);
    for id in [1, 2, 3] {
        notes.press(id, at(110.0));
        played(&mut notes, 200);
        assert_eq!(ids(&notes), [id]);
    }
    // A key that is not heard changes nothing.
    notes.release(2);
    assert_eq!((ids(&notes), notes.count), (vec![3], 3));
    notes.release(3);
    assert_eq!((ids(&notes), notes.count), (vec![1], 4));
    played(&mut notes, 4_800);
    notes.release(1);
    played(&mut notes, 4_800);
    assert_eq!(notes.sounding(), 0);
}

#[test]
fn one_note_under_the_pedal_stays_until_the_pedal_is_let_go() {
    let mut notes = LiveNotes::one(&sine(), RATE);
    notes.press(1, at(110.0));
    notes.press(2, at(220.0));
    notes.sustain(true);
    notes.release(2);
    played(&mut notes, 9_600);
    assert_eq!(ids(&notes), [2]);
    notes.sustain(false);
    assert_eq!(ids(&notes), [1]);
}

#[test]
fn a_note_that_faded_under_its_key_is_not_struck_again_by_another_finger() {
    let mut notes = LiveNotes::one(&named("stab", &[]), RATE);
    notes.press(1, at(220.0));
    played(&mut notes, 96_000);
    assert_eq!(notes.sounding(), 0);
    notes.release(9);
    assert_eq!(notes.sounding(), 0);
}

#[test]
fn lifting_a_finger_does_not_hit_a_drum() {
    let round = of_sound(tone(4_800), &[("loop", true.into())]);
    for (instrument, hits) in [(named("tom", &[]), 2), (round, 3)] {
        let mut notes = LiveNotes::one(&instrument, RATE);
        notes.press(1, at(110.0));
        notes.press(2, at(220.0));
        notes.release(2);
        assert_eq!(notes.count, hits);
        notes.release(1);
        played(&mut notes, 96_000);
        assert_eq!(notes.sounding(), 0);
    }
}

#[test]
fn more_keys_than_can_be_remembered_forget_the_oldest() {
    let mut keys = Keys::NONE;
    for id in 0..=32 {
        keys.press(id.into(), id, Key::default());
    }
    for id in (1..=32).rev() {
        assert_eq!(keys.newest().map(|(id, _)| id), Some(id));
        keys.release(id);
    }
    assert_eq!(keys.newest(), None);
}

#[test]
fn there_is_always_room_for_one_and_never_for_more_than_64() {
    for (most, wanted) in [(0, 1), (1, 1), (64, 64), (usize::MAX, 64)] {
        let mut notes = LiveNotes::many(&sine(), most, RATE);
        for id in 0..100 {
            notes.press(id, at(220.0));
        }
        assert_eq!(notes.sounding(), wanted);
    }
}

#[derive(Clone, Debug)]
enum Act {
    Play(usize),
    Press(u32, f32, f32),
    Release(u32),
    Sustain(bool),
    Turn(Knobs),
    TurnOne(u32, Knobs),
    ReleaseAll,
    CutAll,
}

fn act() -> impl Strategy<Value = Act> {
    let id = || 0_u32..12;
    prop_oneof![
        8 => (0_usize..700).prop_map(Act::Play),
        8 => (id(), 1.0_f32..20_000.0, 0.0_f32..4.0)
            .prop_map(|(id, hz, velocity)| Act::Press(id, hz, velocity)),
        6 => id().prop_map(Act::Release),
        2 => any::<bool>().prop_map(Act::Sustain),
        2 => knobs().prop_map(Act::Turn),
        2 => (id(), knobs()).prop_map(|(id, knobs)| Act::TurnOne(id, knobs)),
        1 => Just(Act::ReleaseAll),
        1 => Just(Act::CutAll),
    ]
}

fn perform(notes: &mut LiveNotes, act: &Act, block: usize) -> Vec<Frame> {
    match *act {
        Act::Play(samples) => {
            let mut frames = vec![[0.0; 2]; samples];
            for part in frames.chunks_mut(block) {
                notes.play(part);
            }
            return frames;
        }
        Act::Press(id, hz, velocity) => notes.press(id, soft(hz, velocity)),
        Act::Release(id) => notes.release(id),
        Act::Sustain(is_down) => notes.sustain(is_down),
        Act::Turn(knobs) => notes.turn(knobs),
        Act::TurnOne(id, knobs) => notes.turn_one(id, knobs),
        Act::ReleaseAll => notes.release_all(),
        Act::CutAll => notes.cut_all(),
    }
    Vec::new()
}

proptest! {
    #![proptest_config(ProptestConfig { failure_persistence: None, ..ProptestConfig::with_cases(200) })]

    /// Whatever is played: never too loud, never more notes than asked for, the same in blocks of any size, and silence
    /// once every key and the pedal are let go.
    #[test]
    fn playing_in_any_order_does_no_harm(
        which in 0..Instrument::names().len(),
        most in 1_usize..6,
        is_one in any::<bool>(),
        rate in prop_oneof![Just(8_000.0_f32), Just(RATE), Just(192_000.0)],
        block in 1_usize..400,
        acts in prop::collection::vec(act(), 1..30),
    ) {
        let short: Settings = &[("envelope.release", 0.05.into())];
        let name = Instrument::names()[which];
        let instrument = Instrument::named(name, short).unwrap_or_else(|_| named(name, &[]));
        let mut notes = if is_one {
            LiveNotes::one(&instrument, rate)
        } else {
            LiveNotes::many(&instrument, most, rate)
        };
        let most = if is_one { 1 } else { most };
        let mut whole = notes.clone();
        for act in &acts {
            let frames = perform(&mut notes, act, block);
            prop_assert_eq!(&frames, &perform(&mut whole, act, usize::MAX));
            prop_assert!(frames.iter().flatten().all(|side| side.abs() <= LIMIT));
            prop_assert!(notes.sounding() <= most);
        }
        notes.sustain(false);
        for id in 0..12 {
            notes.release(id);
        }
        let held = notes.slots.iter().flatten().filter(|sounding| !sounding.note.is_let_go);
        prop_assert_eq!(held.filter(|sounding| !sounding.note.is_cut).count(), 0);
        notes.cut_all();
        perform(&mut notes, &Act::Play(1_000), block);
        prop_assert!(notes.step().iter().all(|side| *side == 0.0));
    }
}
