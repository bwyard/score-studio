//! The tables that other programs read, and the rules behind them.

use proptest::prelude::*;
use score_theory::{
    CHORDS, NOTES, SCALES, note_name, read_chord, read_key, read_note, read_root, scale,
};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::{env, fs};

/// Right and wrong names, for whoever reads them in another language.
const CHORD_TEXTS: &[&str] = &[
    "c", "C", "am", "f#maj7", "Bbm7b5", "bb", "b", "bm", "cb", "abdim", "gsus4", "edom7", "dmmaj7",
    "a2", "c7", "a", "h", "", "cM", "c m", "am7 ", "cx", "#", "f##",
];
const KEY_TEXTS: &[&str] = &[
    "a minor",
    "am",
    "eb",
    "f# dorian",
    "  c   Major  ",
    "Bb minor pentatonic",
    "b",
    "bbm",
    "c4",
    "h minor",
    "",
    "a nope",
    "aminor",
    "d in",
    "am minor",
];

fn as_read(text: &str, read: Option<(u8, &str)>) -> Value {
    json!({ "text": text, "root": read.map(|(root, _)| root), "name": read.map(|(_, name)| name) })
}

fn tables() -> Value {
    let chords = CHORDS
        .iter()
        .map(|chord| json!({ "name": chord.name, "endings": chord.endings, "steps": chord.steps }))
        .collect::<Vec<_>>();
    let scales = SCALES
        .iter()
        .map(|scale| json!({ "name": scale.name, "aliases": scale.aliases, "steps": scale.steps }))
        .collect::<Vec<_>>();
    let chord_texts = CHORD_TEXTS
        .iter()
        .map(|text| {
            as_read(
                text,
                read_chord(text).map(|(root, chord)| (root, chord.name)),
            )
        })
        .collect::<Vec<_>>();
    let key_texts = KEY_TEXTS
        .iter()
        .map(|text| as_read(text, read_key(text).map(|(root, scale)| (root, scale.name))))
        .collect::<Vec<_>>();
    json!({ "notes": NOTES, "scales": scales, "chords": chords, "read": { "chords": chord_texts, "keys": key_texts } })
}

/// The song language is made from this file. Write it again with `SCORE_UPDATE=1`, then run `pnpm generate`.
#[test]
fn the_tables_that_others_read_are_up_to_date() {
    let file = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/theory.json");
    let now = tables();
    if env::var("SCORE_UPDATE").is_ok() {
        let text = serde_json::to_string_pretty(&now).expect("text");
        fs::write(&file, text + "\n").expect("a writable file");
    }
    let stored: Value =
        serde_json::from_str(&fs::read_to_string(&file).expect("a stored file")).expect("json");
    assert_eq!(stored, now);
}

#[test]
fn every_scale_and_chord_starts_at_its_root_and_rises() {
    let scales = SCALES.iter().map(|scale| (scale.name, scale.steps));
    let chords = CHORDS.iter().map(|chord| (chord.name, chord.steps));
    for (name, steps) in scales.clone().chain(chords) {
        assert_eq!(steps.first(), Some(&0), "{name}");
        assert!(steps.windows(2).all(|two| two[0] < two[1]), "{name}");
    }
    assert!(
        scales
            .into_iter()
            .all(|(_, steps)| steps.iter().all(|&step| step < 12))
    );
}

#[test]
fn no_name_means_two_things() {
    let scales = SCALES
        .iter()
        .flat_map(|one| [&[one.name], one.aliases].concat());
    let endings = CHORDS.iter().flat_map(|one| one.endings.iter().copied());
    for names in [scales.collect::<Vec<_>>(), endings.collect()] {
        assert_eq!(names.iter().collect::<BTreeSet<_>>().len(), names.len());
    }
}

/// In a major key: major, minor, minor, major, major, minor, diminished.
#[test]
fn the_chords_of_a_key_are_those_of_the_textbook() {
    let major = scale("major").expect("a scale");
    let kinds = (0..7).map(|step| {
        let [root, third, fifth] = major.triad(60, step);
        CHORDS
            .iter()
            .find(|chord| {
                chord
                    .steps
                    .iter()
                    .map(|&up| i32::from(up))
                    .eq([0, third - root, fifth - root])
            })
            .map(|chord| chord.name)
    });
    let wanted = [
        "major",
        "minor",
        "minor",
        "major",
        "major",
        "minor",
        "diminished",
    ]
    .map(Some);
    assert!(kinds.eq(wanted));
}

#[test]
fn text_that_is_no_note_is_refused_and_huge_numbers_do_no_harm() {
    for text in [
        "",
        "h4",
        "a",
        "a-",
        "a+4",
        "a4 ",
        "4",
        "ä4",
        "a99999999999",
        "a2147483647",
        "#4",
    ] {
        assert_eq!(read_note(text), None, "{text}");
    }
    let minor = scale("minor").expect("a scale");
    for far in [i32::MIN, i32::MAX] {
        let _ = (
            minor.nearest(11, far),
            minor.step(far, far),
            minor.triad(far, far),
            note_name(far),
        );
    }
}

proptest! {
    #[test]
    fn a_name_leads_back_to_its_note(note in -200_i32..200) {
        prop_assert_eq!(read_note(&note_name(note)), Some(note));
        prop_assert_eq!(read_note(&note_name(note).to_lowercase()), Some(note));
    }

    /// Whatever people type.
    #[test]
    fn any_text_is_read_or_refused(text in ".{0,8}") {
        let _ = (read_note(&text), read_root(&text), read_chord(&text), read_key(&text));
    }

    #[test]
    fn the_nearest_note_is_in_the_scale_and_none_is_closer(place in 0..SCALES.len(), root in 0_u8..12, note in -50_i32..200) {
        let scale = SCALES[place];
        let near = scale.nearest(root, note);
        let away = (near - note).abs();
        prop_assert!(scale.has(root, near));
        prop_assert!((note - away + 1..note + away).all(|closer| !scale.has(root, closer)));
        // Of two that are as close, the lower one.
        prop_assert!(near <= note || !scale.has(root, note - away));
    }

    #[test]
    fn steps_go_through_the_scale_without_leaving_one_out(place in 0..SCALES.len(), root in 0_i32..100, step in -40_i32..40) {
        let scale = SCALES[place];
        let class = u8::try_from(root % 12).expect("small");
        let (here, next) = (scale.step(root, step), scale.step(root, step + 1));
        prop_assert!(here < next && scale.has(class, here));
        prop_assert!((here + 1..next).all(|between| !scale.has(class, between)));
    }
}
