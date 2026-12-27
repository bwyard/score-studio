//! The list of everything that can be set, which the song language and other programs read.

use score_engine::{EFFECTS, TEMPO, effect_settings};
use score_voices::{Accepts, Instrument, Listed, Unit, Usual};
use serde_json::{Map, Value, json};
use std::path::PathBuf;
use std::{env, fs};

/// As short as it is written in the code: 0.7 and not 0.699999988. Five digits are more than anybody hears, and the last
/// one of a logarithm is not the same on every system.
fn short(number: impl Into<f64>) -> Value {
    let number: f64 = format!("{:.4e}", number.into()).parse().expect("a number");
    if number.fract() == 0.0 {
        json!(format!("{number}").parse::<i64>().expect("a whole number"))
    } else {
        json!(number)
    }
}

fn row(listed: &Listed) -> Value {
    let range = |range: &std::ops::RangeInclusive<f32>| json!({ "least": short(*range.start()), "most": short(*range.end()) });
    let mut row = match &listed.accepts {
        Accepts::Number(numbers) => range(numbers),
        Accepts::Whole(numbers) => {
            let mut whole = range(numbers);
            whole["isWhole"] = json!(true);
            whole
        }
        Accepts::Numbers(numbers) => {
            json!({ "choices": numbers.iter().copied().map(short).collect::<Vec<_>>() })
        }
        Accepts::Words(words) => json!({ "choices": words }),
        Accepts::Switch => json!({ "choices": [true, false] }),
        other => panic!("{other:?} cannot be set"),
    };
    let unit = match listed.unit {
        Unit::Hertz => Some("Hz"),
        Unit::Seconds => Some("s"),
        Unit::Cents => Some("cents"),
        Unit::Semitones => Some("semitones"),
        Unit::Decibels => Some("dB"),
        Unit::Share => Some("share"),
        _ => None,
    };
    if let Some(unit) = unit {
        row["unit"] = json!(unit);
    }
    match &listed.usual {
        Some(Usual::Number(number)) => row["usual"] = short(*number),
        Some(Usual::Word(word)) => row["usual"] = json!(word),
        Some(Usual::Switch(is_on)) => row["usual"] = json!(is_on),
        _ => {}
    }
    row
}

fn rows(settings: &[(String, Listed)]) -> Value {
    let rows = settings
        .iter()
        .map(|(name, listed)| (name.clone(), row(listed)));
    Value::Object(rows.collect::<Map<_, _>>())
}

fn everything() -> Value {
    let instruments = Instrument::names().iter().chain(&["sample"]).map(|name| {
        let settings = Instrument::settings(name).expect("an instrument");
        ((*name).to_owned(), rows(&settings))
    });
    let effects = EFFECTS.iter().map(|name| {
        let settings = effect_settings(name).expect("an effect");
        ((*name).to_owned(), rows(&settings))
    });
    json!({
        "song": { "tempo": { "least": short(*TEMPO.start()), "most": short(*TEMPO.end()), "unit": "bpm" } },
        "instruments": instruments.collect::<Map<_, _>>(),
        "effects": effects.collect::<Map<_, _>>(),
    })
}

/// The song language is made from this file. Write it again with `SCORE_UPDATE=1`, then run `pnpm generate`.
#[test]
fn the_list_that_others_read_is_up_to_date() {
    let file = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../schema/settings.json");
    let now = everything();
    if env::var("SCORE_UPDATE").is_ok() {
        let text = serde_json::to_string_pretty(&now).expect("text");
        fs::write(&file, text + "\n").expect("a writable file");
    }
    let stored = fs::read_to_string(&file).expect("a stored file");
    assert_eq!(serde_json::from_str::<Value>(&stored).expect("json"), now);
}

#[test]
fn what_is_no_effect_has_no_settings() {
    assert_eq!(effect_settings("sparkle"), None);
}

/// A word can bring settings of its own.
#[test]
fn a_filter_lists_what_only_some_of_its_types_have() {
    let filter = effect_settings("filter").expect("an effect");
    let names: Vec<&str> = filter.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(names, ["Q", "frequency", "gain", "type"]);
}
