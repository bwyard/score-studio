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
    notes.cut_all();
    played(&mut notes, 200);
    notes.press(3, at(50.0));
    notes.cut_all();
    assert!(notes.is_silent());
}

/// So fast that notes have to give their places away before they have faded.
#[test]
fn stealing_never_clicks() {
    for apart in [5, 37, 144, 1_000] {
        for most in [1, 2, 16] {
            for (instrument, hz) in [
                (sine(), 100.0),
                (named("bowed", &[("sound", "bass".into())]), 41.2),
                (named("supersaw", &[]), 880.0),
            ] {
                let mut alone = LiveNotes::one(&instrument, RATE);
                alone.press(0, at(hz));
                let alone = played(&mut alone, 24_000);
                let mut notes = LiveNotes::many(&instrument, most, RATE);
                let mut frames = Vec::new();
                for id in 0..200 {
                    notes.press(id, at(hz));
                    frames.extend(played(&mut notes, apart));
                }
                // What one note does to the level while it is cut off, and what the waves do.
                let [level, most_jump] = [loudest(&frames), jump(&frames)];
                let wave = jump(&alone) / loudest(&alone);
                assert!(
                    most_jump < level * (wave + 2.0 / 144.0) + 0.004,
                    "{most_jump} of {level} at {hz} Hz, {apart} apart, {most} at once"
                );
            }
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
        played(&mut notes, 1_000);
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
fn a_key_struck_again_takes_the_place_of_its_own_note() {
    let mut notes = LiveNotes::many(&sine(), 3, RATE);
    for (id, velocity) in [(1, 1.0), (2, 0.8), (3, 0.2)] {
        notes.press(id, soft(110.0, velocity));
    }
    played(&mut notes, 30_000);
    notes.press(1, at(110.0));
    assert_eq!(ids(&notes), [1, 2, 3]);
}

/// A long tail, louder than what is held.
#[test]
fn what_was_let_go_makes_room_before_what_is_held() {
    let long: Settings = &[("envelope.release", 8.0.into())];
    let mut notes = LiveNotes::many(&named("synth", long), 3, RATE);
    for (id, velocity) in [(1, 0.1), (2, 1.0), (3, 0.5)] {
        notes.press(id, soft(110.0, velocity));
    }
    played(&mut notes, 30_000);
    notes.release(2);
    notes.release(3);
    played(&mut notes, 100);
    notes.press(4, at(110.0));
    assert_eq!(ids(&notes), [1, 2, 4]);
    notes.press(5, at(110.0));
    assert_eq!(ids(&notes), [1, 4, 5]);
    // The pedal holds as well as a finger.
    notes.sustain(true);
    notes.release(4);
    played(&mut notes, 30_000);
    notes.press(6, at(110.0));
    assert_eq!(ids(&notes), [4, 5, 6]);
}

/// Pressed and let go within one block of a sound card.
#[test]
fn a_tap_is_not_the_first_to_go() {
    for name in ["synth", "crash", "pad"] {
        let mut notes = LiveNotes::many(&named(name, &[]), 3, RATE);
        for id in 1..=3 {
            notes.press(id, at(220.0));
        }
        played(&mut notes, 26_000);
        for id in [4, 5] {
            notes.press(id, at(220.0));
            notes.release(id);
        }
        notes.press(6, at(220.0));
        assert_eq!(ids(&notes), [4, 5, 6], "{name}");
        played(&mut notes, 400);
        notes.press(7, at(220.0));
        assert_eq!(ids(&notes), [5, 6, 7], "{name}");
    }
}

/// Letting go of a drum means nothing, so it does not make it the first to go either.
#[test]
fn a_drum_that_was_let_go_is_as_good_as_one_that_is_held() {
    let mut notes = LiveNotes::many(&named("crash", &[]), 2, RATE);
    notes.press(1, soft(220.0, 0.1));
    played(&mut notes, 26_000);
    notes.press(2, at(220.0));
    played(&mut notes, 2_000);
    notes.release(2);
    notes.press(3, at(220.0));
    assert_eq!(ids(&notes), [2, 3]);
}

#[test]
fn a_tap_lasts_20_ms_before_the_key_before_it_comes_back() {
    let least = 960;
    for (before, after) in [(0, least), (300, least - 300), (least, 0), (2_000, 0)] {
        for block in [1, 7, 5_000] {
            let mut notes = LiveNotes::one(&sine(), RATE);
            notes.press(1, at(110.0));
            played(&mut notes, 4_800);
            notes.press(2, at(220.0));
            played(&mut notes, before);
            notes.release(2);
            for _ in 0..after {
                assert_eq!(ids(&notes), [2], "{before}");
                played(&mut notes, 1);
            }
            for _ in 0..5_000 / block {
                played(&mut notes, block);
            }
            assert_eq!((ids(&notes), notes.count), (vec![1], 3), "{before}");
        }
    }
}

#[test]
fn what_happens_during_a_tap_counts() {
    let tapped = || {
        let mut notes = LiveNotes::one(&sine(), RATE);
        notes.press(1, at(110.0));
        played(&mut notes, 4_800);
        notes.press(2, at(220.0));
        notes.release(2);
        played(&mut notes, 100);
        notes
    };
    let mut other = tapped();
    other.press(3, at(330.0));
    played(&mut other, 9_600);
    assert_eq!((ids(&other), other.count), (vec![3], 3));

    let mut free = tapped();
    free.release(1);
    played(&mut free, 9_600);
    assert!(free.is_silent());
    assert_eq!(free.count, 2);

    // The pedal came after the key was let go, so it does not hold it.
    let mut pedal = tapped();
    pedal.sustain(true);
    played(&mut pedal, 9_600);
    assert_eq!(ids(&pedal), [1]);

    let mut cut = tapped();
    cut.cut_all();
    played(&mut cut, 146);
    assert!(cut.is_silent());
}

#[test]
fn it_is_silent_only_once_nothing_more_is_heard() {
    let mut notes = LiveNotes::many(&sine(), 1, RATE);
    assert!(notes.is_silent());
    for id in 0..12 {
        notes.press(id, at(1_000.0));
        played(&mut notes, 7);
    }
    assert!(!notes.is_silent());
    notes.cut_all();
    assert_eq!(notes.sounding(), 0);
    let mut last = 1.0_f32;
    let mut samples = 0;
    while !notes.is_silent() {
        let [left, _] = notes.step();
        assert!((left - last).abs() < 0.2 || samples == 0);
        (last, samples) = (left, samples + 1);
    }
    assert!((140..=146).contains(&samples), "{samples}");
    assert!(last.abs() < 0.01, "{last}");
    assert!(
        played(&mut notes, 100)
            .iter()
            .flatten()
            .all(|side| *side == 0.0)
    );
}

#[test]
fn eight_notes_can_fade_at_once_and_then_the_quietest_gives_its_place_away() {
    let level = of_sound(
        crate::Sound::new(vec![[0.1; 2]; 4_800]),
        &[("loop", true.into())],
    );
    let mut notes = LiveNotes::many(&level, 1, RATE);
    let velocities = [0.9, 0.8, 0.1, 0.7, 0.6, 1.0, 0.5, 0.4, 0.3];
    for (id, velocity) in (0..).zip(velocities) {
        notes.press(id, soft(261.625_58, velocity));
        played(&mut notes, 1);
    }
    assert!(notes.slots.iter().all(Option::is_some));
    assert_eq!(notes.left, 0.0);
    notes.press(9, soft(261.625_58, 1.0));
    let fading: Vec<u32> = notes.slots.iter().flatten().map(|note| note.id).collect();
    assert!(!fading.contains(&2), "{fading:?}");
    assert!((notes.tail[0] - 0.01).abs() < 1e-3, "{:?}", notes.tail);
}

/// How loud it was and how far it has faded both count, and a note that is held is never the one.
#[test]
fn of_fading_notes_the_one_with_the_least_left_gives_its_place_away() {
    let level = of_sound(
        crate::Sound::new(vec![[0.5; 2]; 4_800]),
        &[("loop", true.into())],
    );
    let hz = 261.625_58;
    // The eighth note that fades is almost gone already, or still louder than what is left of the first.
    for (last, goes) in [(0.04, 9), (0.5, 2)] {
        let mut notes = LiveNotes::many(&level, 2, RATE);
        notes.press(0, soft(hz, 0.001));
        for velocity in [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, last, 0.6] {
            notes.press(1, soft(hz, velocity));
            played(&mut notes, 16);
        }
        assert!(notes.slots.iter().all(Option::is_some));
        notes.press(1, soft(hz, 0.6));
        let orders: Vec<u64> = notes
            .slots
            .iter()
            .flatten()
            .map(|note| note.order)
            .collect();
        assert!(!orders.contains(&goes), "{orders:?} without {goes}");
        assert_eq!(ids(&notes), [0, 1]);
    }
}

#[test]
fn a_loud_note_that_faded_goes_before_a_quiet_one_that_did_not() {
    let mut notes = LiveNotes::many(&sine(), 2, RATE);
    notes.press(1, at(220.0));
    notes.press(2, soft(220.0, 0.3));
    played(&mut notes, 26_000);
    notes.turn_one(
        1,
        Knobs {
            level: 0.1,
            ..Knobs::default()
        },
    );
    played(&mut notes, 14_400);
    notes.press(3, at(220.0));
    assert_eq!(ids(&notes), [2, 3]);
}

#[test]
fn a_new_note_of_a_key_has_the_knobs_of_all_again() {
    let up = Knobs {
        pitch: 7.0,
        ..Knobs::default()
    };
    let last = |notes: &LiveNotes| {
        let sounding = notes.slots.iter().flatten();
        let last = sounding.max_by_key(|sounding| sounding.order);
        last.map(|sounding| (sounding.id, sounding.note.knobs))
    };
    for mut notes in [
        LiveNotes::many(&sine(), 4, RATE),
        LiveNotes::one(&sine(), RATE),
    ] {
        notes.press(1, at(220.0));
        notes.turn_one(1, up);
        assert_eq!(last(&notes), Some((1, up)));
        played(&mut notes, 1_000);
        notes.press(1, at(220.0));
        assert_eq!(last(&notes), Some((1, Knobs::default())));
    }
    let mut notes = LiveNotes::one(&sine(), RATE);
    notes.press(1, at(220.0));
    notes.turn_one(1, up);
    notes.press(2, at(330.0));
    played(&mut notes, 1_000);
    notes.release(2);
    assert_eq!(last(&notes), Some((1, Knobs::default())));
}

/// A bright wave jumps by itself, so this looks for the notes one by one: what is left of the sum without the others is
/// the note that makes room, on its way down in 3 ms.
#[test]
fn a_note_that_makes_room_only_fades_whatever_it_plays() {
    let bright: Settings = &[
        ("envelope.release", 8.0.into()),
        ("filter.frequency", 18_000.0.into()),
    ];
    let slow: Settings = &[("envelope.release", 8.0.into())];
    for (name, settings, hz) in [
        ("synth", bright, 1_760.0),
        ("supersaw", slow, 440.0),
        ("bass-303", slow, 41.2),
        ("trumpet", slow, 330.0),
        ("crash", &[], 261.6),
    ] {
        let instrument = named(name, settings);
        let mut notes = LiveNotes::many(&instrument, 2, RATE);
        let keys = [soft(hz, 0.4), soft(hz * 1.5, 0.1), soft(hz * 1.2, 0.2)];
        let mut alone = keys.map(|key| LiveNote::start(&instrument, key, Knobs::default(), RATE));
        notes.press(0, keys[0]);
        notes.press(1, keys[1]);
        // Let go, and loud: the quiet one stays because it is held.
        for n in 0..36_000 {
            if n == 30_000 {
                notes.release(0);
                alone[0].release();
            }
            if n == 31_000 {
                let goes = usize::from(name == "crash");
                notes.press(2, keys[2]);
                alone[goes].cut();
            }
            let count = if n < 31_000 { 2 } else { 3 };
            let sum = alone[..count]
                .iter_mut()
                .fold(0.0, |sum, note| sum + note.step()[0]);
            let heard = notes.step()[0];
            assert!(
                (heard - sum).abs() < 1e-5,
                "{name} at {n}: {heard}, not {sum}"
            );
        }
    }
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
        played(&mut notes, 1_000);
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

/// The rules in their plainest form: a list of notes without an end, one sample at a time.
struct Model {
    instrument: Instrument,
    most: usize,
    is_one: bool,
    is_hit: bool,
    is_sustained: bool,
    /// Keys that are down, the newest last.
    keys: Vec<(u32, Key)>,
    notes: Vec<Plain>,
    count: usize,
    now: usize,
    back_at: Option<usize>,
}

struct Plain {
    id: u32,
    note: LiveNote,
    since: usize,
    /// How loud every sample of it was.
    levels: Vec<f32>,
    is_down: bool,
    is_let_go: bool,
    is_cut: bool,
}

const SHORTEST: usize = 960;

impl Plain {
    /// How soon it goes, for a new note of `id`: the lowest first.
    fn turn(&self, id: u32, now: usize, is_hit: bool) -> (u8, f32, usize) {
        let age = now - self.since;
        let is_left = self.is_let_go && !is_hit && age >= SHORTEST;
        let is_young = !is_left && age < 24_000;
        let group = match (self.id == id, is_left) {
            (true, _) => 0,
            (_, true) => 1,
            _ if !is_young => 2,
            _ => 3,
        };
        let heard = self
            .levels
            .iter()
            .rev()
            .zip(0..24_000_u16)
            .fold(0.0_f32, |most, (level, ago)| {
                most.max(level * (-f32::from(ago) / 2_400.0).exp())
            });
        (group, if is_young { 0.0 } else { heard }, self.since)
    }
}

impl Model {
    fn start(&mut self, id: u32, key: Key) {
        self.back_at = None;
        let (now, is_hit) = (self.now, self.is_hit);
        if self.playing().count() >= self.most {
            let turns = |a: &&mut Plain, b: &&mut Plain| {
                let (a, b) = (a.turn(id, now, is_hit), b.turn(id, now, is_hit));
                a.partial_cmp(&b).expect("numbers")
            };
            let first = self
                .notes
                .iter_mut()
                .filter(|note| !note.is_cut)
                .min_by(turns);
            let first = first.expect("a note");
            first.is_cut = true;
            first.note.cut();
            self.notes
                .retain(|note| !(note.is_cut && note.since == now));
        }
        self.count += 1;
        self.notes.push(Plain {
            id,
            note: LiveNote::start(&self.instrument, key, Knobs::default(), RATE),
            since: now,
            levels: Vec::new(),
            is_down: true,
            is_let_go: false,
            is_cut: false,
        });
    }

    fn playing(&self) -> impl Iterator<Item = &Plain> {
        self.notes.iter().filter(|note| !note.is_cut)
    }

    fn act(&mut self, act: &Act) {
        match *act {
            Act::Press(id, hz, velocity) => {
                for note in self.notes.iter_mut().filter(|note| note.id == id) {
                    (note.is_down, note.is_let_go) = (false, true);
                    note.note.release();
                }
                self.start(id, soft(hz, velocity));
                self.keys.retain(|(other, _)| *other != id);
                self.keys.push((id, soft(hz, velocity)));
                return;
            }
            Act::Release(id) => {
                self.keys.retain(|(other, _)| *other != id);
                for note in self.notes.iter_mut().filter(|note| note.id == id) {
                    note.is_down = false;
                }
            }
            Act::Sustain(is_down) => self.is_sustained = is_down,
            Act::ReleaseAll | Act::CutAll => {
                self.keys.clear();
                (self.is_sustained, self.back_at) = (false, None);
                let now = self.now;
                self.notes
                    .retain(|note| note.since < now || matches!(act, Act::ReleaseAll));
                for note in &mut self.notes {
                    note.is_down = false;
                    if matches!(act, Act::CutAll) {
                        note.is_cut = true;
                        note.note.cut();
                    }
                }
            }
            _ => return,
        }
        if self.is_sustained {
            return;
        }
        let playing = self.playing().next().map(|note| (note.id, note.since));
        if self.is_one && !self.is_hit && !self.keys.is_empty() {
            // The sound of this test goes round for as long as its key is down, so there is always one.
            let (id, since) = playing.expect("a note");
            let newest = self.keys.last().map(|(id, _)| *id);
            self.back_at = (newest != Some(id)).then_some(self.now.max(since + SHORTEST));
            self.go_back();
            return;
        }
        self.back_at = None;
        for note in self.notes.iter_mut().filter(|note| !note.is_down) {
            note.is_let_go = true;
            note.note.release();
        }
    }

    fn go_back(&mut self) {
        if self.back_at == Some(self.now) {
            self.back_at = None;
            if let Some((id, key)) = self.keys.last().copied() {
                self.start(id, key);
            }
        }
    }

    fn step(&mut self) -> f32 {
        self.go_back();
        self.now += 1;
        let mut sum = 0.0;
        for plain in &mut self.notes {
            let [left, right] = plain.note.step();
            plain.levels.push(left.abs().max(right.abs()));
            sum += left;
        }
        self.notes.retain(|plain| !plain.note.is_over());
        sum
    }
}

fn simple_act() -> impl Strategy<Value = Act> {
    let id = || 0_u32..6;
    prop_oneof![
        8 => prop_oneof![Just(0), Just(1), 0_usize..300, 900_usize..3_000, Just(25_000)].prop_map(Act::Play),
        8 => (id(), 100.0_f32..400.0, 0.02_f32..0.3)
            .prop_map(|(id, hz, velocity)| Act::Press(id, hz, velocity)),
        6 => id().prop_map(Act::Release),
        3 => any::<bool>().prop_map(Act::Sustain),
        1 => Just(Act::ReleaseAll),
        1 => Just(Act::CutAll),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { failure_persistence: None, ..ProptestConfig::with_cases(400) })]

    #[test]
    fn it_does_what_the_plainest_rules_say(
        is_one in any::<bool>(),
        is_hit in any::<bool>(),
        most in 1_usize..5,
        block in 1_usize..400,
        acts in prop::collection::vec(simple_act(), 1..40),
    ) {
        // Goes round while its key is down and has a long tail, or plays to its end.
        let settings: Settings = if is_hit { &[] } else { &[("loop", true.into()), ("release", 0.2.into())] };
        let instrument = of_sound(tone(if is_hit { 48_000 } else { 4_800 }), settings);
        let mut notes = if is_one {
            LiveNotes::one(&instrument, RATE)
        } else {
            LiveNotes::many(&instrument, most, RATE)
        };
        let mut model = Model {
            instrument,
            most: if is_one { 1 } else { most },
            is_one,
            is_hit,
            is_sustained: false,
            keys: Vec::new(),
            notes: Vec::new(),
            count: 0,
            now: 0,
            back_at: None,
        };
        // Then a note had to give its place away while it faded, which the model never asks for.
        let mut is_crowded = false;
        for act in &acts {
            let frames = perform(&mut notes, act, block);
            model.act(act);
            is_crowded |= notes.left > 0.0;
            for (n, [heard, _]) in frames.iter().enumerate() {
                let wanted = model.step();
                prop_assert!(is_crowded || (heard - wanted).abs() < 1e-4, "{heard}, not {wanted} at {n}");
            }
            // One that starts at a border of a block starts with the next sample.
            model.go_back();
            let mut wanted: Vec<u32> = model.playing().map(|note| note.id).collect();
            wanted.sort_unstable();
            if notes.back_in != Some(0) {
                prop_assert_eq!(ids(&notes), wanted);
                prop_assert_eq!(notes.count, model.count as u64);
            }
            prop_assert!(is_crowded || notes.is_silent() == model.notes.is_empty());
        }
    }
}
