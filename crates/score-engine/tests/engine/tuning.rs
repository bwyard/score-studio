//! The pitch of drums and sound files, slides between notes, and the fades of a sound file.

use crate::common::{self, at, bar, frames, plan, track};
use score_engine::Engine;
use serde_json::{Value, json};

const RATE: f32 = common::SAMPLE_RATE as f32;

/// The left side of one bar of a single track.
fn play(instrument: &str, params: Value, notes: Value) -> Vec<f32> {
    let engine = Engine::new(
        bar(&plan(0, vec![track("a", instrument, params, notes)])),
        common::SAMPLE_RATE,
    );
    let (heard, _) = frames(engine, at(1.9));
    heard.iter().map(|[left, _]| *left).collect()
}

fn part(heard: &[f32], from: f32, to: f32) -> &[f32] {
    &heard[at(from)..at(to)]
}

/// The pitch between two moments, from the times it goes up through zero.
fn pitch(heard: &[f32], from: f32, to: f32) -> f32 {
    let part = part(heard, from, to);
    let ups: Vec<f32> = part
        .windows(2)
        .enumerate()
        .filter(|(_, pair)| pair[0] <= 0.0 && pair[1] > 0.0)
        .map(|(n, pair)| n as f32 - pair[0] / (pair[1] - pair[0]))
        .collect();
    let turns = (ups.len() - 1) as f32;
    turns * RATE / (ups[ups.len() - 1] - ups[0])
}

fn loudest(heard: &[f32]) -> f32 {
    heard.iter().fold(0.0, |most, x| x.abs().max(most))
}

fn close(found: f32, wanted: f32) -> bool {
    (found / wanted - 1.0).abs() < 0.02
}

const KICKS: [(&str, f32); 3] = [("kick", 50.0), ("kick808", 49.6), ("kick909", 56.0)];

#[test]
fn a_kick_is_tuned_by_semitones_or_to_a_note() {
    for (name, own) in KICKS {
        let settings = json!({ "decay": 1.5 });
        let low = play(name, settings.clone(), json!([{ "beat": 0 }]));
        let high = play(name, settings.clone(), json!([{ "beat": 0, "pitch": 12 }]));
        let named = play(name, settings, json!([{ "beat": 0, "frequency": 82.4 }]));
        let found = [low, high, named].map(|heard| pitch(&heard, 0.4, 0.9));
        for (found, wanted) in found.into_iter().zip([own, 2.0 * own, 82.4]) {
            assert!(close(found, wanted), "{name}: {found} and not {wanted}");
        }
    }
}

#[test]
fn a_drum_keeps_its_length_at_any_pitch() {
    for name in [
        "kick",
        "kick808",
        "kick909",
        "kickHardstyle",
        "snare",
        "snare909",
        "clap909",
        "cowbell808",
        "hihat",
        "hihat808",
        "hihatopen808",
        "hihat909",
        "hihatopen909",
        "crash",
        "ride",
        "shaker",
        "tambourine",
        "tom",
        "conga",
        "rimshot",
    ] {
        let end = |pitch: i32| {
            let heard = play(name, json!({}), json!([{ "beat": 0, "pitch": pitch }]));
            let most = loudest(&heard);
            assert!(most > 0.01, "{name} is silent at {pitch}");
            heard.iter().rposition(|x| x.abs() > most / 100.0).unwrap() as f32 / RATE
        };
        let usual = end(0);
        for pitch in [-12, 7, 12] {
            let found = end(pitch);
            assert!(
                (found - usual).abs() < 0.05 + usual * 0.15,
                "{name} at {pitch} lasts {found} s and not {usual} s"
            );
        }
    }
}

#[test]
fn every_drum_sounds_higher_when_it_is_tuned_up() {
    // How often it goes through zero, which also tells the pitch of noise.
    let crossings = |heard: &[f32]| {
        let most = loudest(heard);
        let loud: Vec<f32> = heard
            .iter()
            .copied()
            .filter(|x| x.abs() > most / 50.0)
            .collect();
        loud.windows(2)
            .filter(|pair| pair[0] * pair[1] < 0.0)
            .count() as f32
            / loud.len() as f32
    };
    for name in [
        "snare",
        "snare909",
        "clap909",
        "cowbell808",
        "hihat",
        "hihat808",
        "hihatopen808",
        "hihat909",
        "hihatopen909",
        "crash",
        "ride",
        "shaker",
        "tambourine",
        "tom",
        "conga",
        "rimshot",
        "kickHardstyle",
        "kickHardcore",
    ] {
        let [low, usual, high] = [-12, 0, 12].map(|pitch| {
            crossings(&play(
                name,
                json!({ "toneNoiseRatio": 0.9, "tone": 1_000 })
                    .as_object()
                    .filter(|_| name == "snare909")
                    .map_or(json!({}), |params| json!(params)),
                json!([{ "beat": 0, "pitch": pitch }]),
            ))
        });
        assert!(low < usual && usual < high, "{name}: {low} {usual} {high}");
    }
}

#[test]
fn a_sound_file_plays_faster_when_it_is_higher() {
    let tone = |params: Value, note: Value| play("sample", params, json!([note]));
    let file = json!({ "path": "tone.wav" });
    let usual = tone(file.clone(), json!({ "beat": 0 }));
    let up = tone(file.clone(), json!({ "beat": 0, "pitch": 12 }));
    let down = tone(file.clone(), json!({ "beat": 0, "pitch": -12 }));
    // A C4 is the file as it is.
    let named = tone(file, json!({ "beat": 0, "frequency": 392.0 }));
    assert!(close(pitch(&usual, 0.0, 0.2), 200.0));
    assert!(close(pitch(&up, 0.0, 0.2), 400.0));
    assert!(close(pitch(&down, 0.0, 0.2), 100.0));
    assert!(close(pitch(&named, 0.0, 0.2), 200.0 * 392.0 / 261.63));
    let end = |heard: &[f32]| heard.iter().rposition(|x| x.abs() > 1e-4).unwrap() as f32 / RATE;
    assert!((end(&usual) - 0.5).abs() < 0.01 && (end(&up) - 0.25).abs() < 0.01);
    assert!((end(&down) - 1.0).abs() < 0.01);
}

/// Its pitch and its colour: the two are the same wave.
#[test]
fn a_bowed_or_blown_note_that_is_moved_sounds_like_the_one_it_is_moved_to() {
    for (instrument, sound) in [
        ("bowed", "violin"),
        ("bowed", "bass"),
        ("blown", "flute"),
        ("blown", "clarinet"),
    ] {
        let settings = json!({ "sound": sound });
        let half = |note: Value| {
            let note = common::track("a", instrument, settings.clone(), json!([note]));
            common::sound(note, 0.5)
        };
        for hz in [55.0_f32, 110.0, 196.0, 392.0, 440.0, 1_760.0] {
            for pitch in [-48, -36, -24, -12, -7, 7, 12, 24, 36, 43, 48] {
                let wanted = hz * (pitch as f32 / 12.0).exp2();
                if !(27.5..8_000.0).contains(&wanted) {
                    continue;
                }
                let moved =
                    half(json!({ "beat": 0, "seconds": 1, "frequency": hz, "pitch": pitch }));
                let written = half(json!({ "beat": 0, "seconds": 1, "frequency": wanted }));
                let apart: Vec<f32> = moved.iter().zip(&written).map(|(a, b)| a - b).collect();
                let power = |sound: &[f32]| sound.iter().map(|x| x * x).sum::<f32>();
                let share = (power(&apart) / power(&written)).sqrt();
                assert!(share < 0.02, "{sound} {hz} Hz by {pitch}: {share} apart");
            }
        }
    }
}

const TWO: [f32; 2] = [220.0, 440.0];

fn two_notes(low: f32, high: f32) -> Value {
    json!([
        { "beat": 0, "frequency": low, "seconds": 0.9 },
        { "beat": 2, "frequency": high, "seconds": 0.9 }
    ])
}

#[test]
fn a_glide_slides_from_the_note_before_by_equal_intervals() {
    let sine = json!({ "wave": "sine", "envelope": { "release": 0.01 } });
    let mut sliding = sine.clone();
    sliding["glide"] = json!(0.4);
    let [low, high] = TWO;
    let heard = play("synth", sliding, two_notes(low, high));
    assert!(close(pitch(&heard, 0.0, 0.8), low), "nothing before it");
    // After half of the time it is halfway in octaves.
    let middle = pitch(&heard, 1.18, 1.22);
    assert!(close(middle, 311.1), "{middle} halfway");
    assert!(close(pitch(&heard, 1.45, 1.8), high));
    let plain = play("synth", sine, two_notes(low, high));
    assert!(close(pitch(&plain, 1.02, 1.1), high));
}

#[test]
fn a_bass_slides_only_where_the_song_says() {
    let [low, high] = TWO;
    let bass = |params: Value| play("bass-303", params, two_notes(low, high));
    assert_eq!(bass(json!({ "glide": 0.4 })), bass(json!({})));
}

#[test]
fn a_kick_slides_too() {
    let heard = play(
        "kick808",
        json!({ "glide": 0.4, "decay": 1.8, "startFreq": 49.6 }),
        json!([{ "beat": 0 }, { "beat": 2, "pitch": 12 }]),
    );
    // The first one still rings under the second, so it is measured once that is over.
    let end = pitch(&heard, 1.5, 1.85);
    assert!(close(end, 99.2), "{end} at the end");
}

#[test]
fn every_note_of_a_chord_slides_from_its_own() {
    let chords = |glide: f32| {
        play(
            "synth",
            json!({ "wave": "sine", "glide": glide, "envelope": { "release": 0.005 } }),
            json!([
                { "beat": 0, "frequency": 300, "seconds": 0.9 },
                { "beat": 0, "frequency": 500, "seconds": 0.9 },
                { "beat": 2, "frequency": 300, "seconds": 0.9 },
                { "beat": 2, "frequency": 500, "seconds": 0.9 }
            ]),
        )
    };
    // The same chord again has nowhere to slide to.
    assert_eq!(chords(0.3), chords(0.0));
}

#[test]
fn a_glide_goes_on_over_the_bar_line() {
    let next = |number: u64, hz: f32| {
        bar(&plan(
            number,
            vec![track(
                "a",
                "synth",
                json!({ "wave": "sine", "glide": 0.5, "envelope": { "release": 0.01 } }),
                json!([{ "beat": 0, "frequency": hz, "seconds": 1 }]),
            )],
        ))
    };
    let engine = Engine::new(next(0, 220.0), common::SAMPLE_RATE);
    let (_, engine) = frames(engine, at(1.99));
    let (engine, _) = engine.next_bar(Some(next(1, 440.0)));
    let (heard, _) = frames(engine, at(0.9));
    let heard: Vec<f32> = heard.iter().map(|[left, _]| *left).collect();
    let start = pitch(&heard, 0.03, 0.08);
    assert!(start < 260.0, "{start} just after the bar line");
    assert!(close(pitch(&heard, 0.6, 0.85), 440.0));
}

/// The loudness of the test tone around a moment.
fn level(heard: &[f32], moment: f32) -> f32 {
    loudest(part(heard, moment - 0.004, moment + 0.004)) / (0.5 * 0.72)
}

#[test]
fn a_sound_file_fades_as_the_song_asks() {
    let fading = |mut params: Value, note: Value| {
        params["path"] = json!("tone.wav");
        play("sample", params, json!([note]))
    };
    let whole = json!({ "beat": 0 });
    let near = |found: f32, wanted: f32| (found - wanted).abs() < 0.06;

    let attack = fading(json!({ "attack": 0.2 }), whole.clone());
    assert!(near(level(&attack, 0.1), 0.5) && near(level(&attack, 0.3), 1.0));

    let decay = fading(json!({ "decay": 0.2 }), whole.clone());
    assert!(level(&decay, 0.01) > 0.7 && level(&decay, 0.1) < 0.2);
    assert_eq!(loudest(part(&decay, 0.21, 0.45)), 0.0);

    let sustain = fading(json!({ "decay": 0.1, "sustain": 0.5 }), whole.clone());
    assert!(near(level(&sustain, 0.3), 0.5));
    let alone = fading(json!({ "sustain": 0.5 }), whole.clone());
    assert_eq!(alone, sustain, "a tenth of a second without a decay");

    let release = fading(json!({ "release": 0.2 }), whole);
    assert!(near(level(&release, 0.2), 1.0) && near(level(&release, 0.4), 0.5));

    let held = json!({ "beat": 0, "seconds": 0.1 });
    let short = fading(json!({ "release": 0.2 }), held.clone());
    assert!(near(level(&short, 0.2), 0.5));
    assert_eq!(loudest(part(&short, 0.31, 0.45)), 0.0);

    let looped = fading(json!({ "loop": true }), held);
    assert_eq!(
        loudest(part(&looped, 0.11, 0.45)),
        0.0,
        "a loop has a length too"
    );
}

#[test]
fn the_filter_of_a_sax_moves_and_sings() {
    let sax = |filter: Value| {
        play(
            "sax",
            filter,
            json!([{ "beat": 0, "frequency": 220, "seconds": 1 }]),
        )
    };
    let changes = |heard: &[f32]| {
        let part = part(heard, 0.3, 0.9);
        let slopes: f32 = part
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).powi(2))
            .sum();
        slopes / part.iter().map(|x| x * x).sum::<f32>()
    };
    let usual = sax(json!({}));
    assert_eq!(
        usual,
        sax(json!({ "filter": { "frequency": 1_200, "Q": 2 } })),
        "what it has by itself"
    );
    let [dark, bright] =
        [400, 4_000].map(|hz| changes(&sax(json!({ "filter": { "frequency": hz } }))));
    let usual = changes(&usual);
    assert!(dark < usual && usual < bright, "{dark} {usual} {bright}");
}

/// Two bars of one track, which can change in between. Gives the second one.
fn after(first: Value, second: Value) -> Vec<f32> {
    let engine = Engine::new(bar(&plan(0, vec![first])), common::SAMPLE_RATE);
    let (_, engine) = frames(engine, at(2.0));
    let (engine, _) = engine.next_bar(Some(bar(&plan(1, vec![second]))));
    let (heard, _) = frames(engine, at(1.9));
    heard.iter().map(|[left, _]| *left).collect()
}

fn hits(instrument: &str, glide: f32) -> Value {
    let note = if instrument == "sine" {
        json!({ "beat": 0, "frequency": 220, "seconds": 0.9 })
    } else {
        json!({ "beat": 0 })
    };
    let mut params = json!({ "glide": glide });
    if instrument == "sine" {
        params["wave"] = json!("sine");
        params["envelope"] = json!({ "release": 0.01 });
    }
    if instrument == "sample" {
        params["path"] = json!("tone.wav");
    }
    let name = if instrument == "sine" {
        "synth"
    } else {
        instrument
    };
    track("lead", name, params, json!([note]))
}

#[test]
fn another_instrument_on_the_same_track_does_not_slide_from_the_last_one() {
    let names = ["sine", "hihat808", "hihatopen808", "kick808", "sample"];
    for from in names {
        for to in names.into_iter().filter(|to| *to != from) {
            // What rings on from the bar before is the same in both.
            assert_eq!(
                after(hits(from, 0.3), hits(to, 0.3)),
                after(hits(from, 0.3), hits(to, 0.0)),
                "{from} to {to}"
            );
        }
    }
}

#[test]
fn only_a_track_that_was_away_starts_without_a_slide() {
    let note = |hz: f32, glide: f32| {
        let mut sine = hits("sine", glide);
        sine["notes"][0]["frequency"] = json!(hz);
        sine
    };
    let back = |between: Vec<Value>, glide: f32| {
        let engine = Engine::new(bar(&plan(0, vec![note(880.0, 0.4)])), common::SAMPLE_RATE);
        let (_, engine) = frames(engine, at(2.0));
        let (engine, _) = engine.next_bar(Some(bar(&plan(1, between))));
        let (_, engine) = frames(engine, at(2.0));
        let (engine, _) = engine.next_bar(Some(bar(&plan(2, vec![note(220.0, glide)]))));
        frames(engine, at(1.0)).0
    };
    let mut muted = note(880.0, 0.4);
    muted["muted"] = json!(true);
    let mut resting = note(880.0, 0.4);
    resting["notes"] = json!([]);
    let mut turned_down = resting.clone();
    turned_down["gain"] = json!(0);
    assert_eq!(back(vec![], 0.4), back(vec![], 0.0));
    let rested = back(vec![resting.clone()], 0.4);
    assert_ne!(
        rested,
        back(vec![resting], 0.0),
        "a rest is part of the melody"
    );
    // However a song writes that rest.
    assert_eq!(back(vec![muted], 0.4), rested);
    assert_eq!(back(vec![turned_down], 0.4), rested);
}

#[test]
fn a_slide_that_is_cut_short_goes_on_from_where_it_was() {
    let sine = json!({ "wave": "sine", "glide": 1.0, "envelope": { "release": 0.005 } });
    let note = |beat: f32, hz: f32| json!({ "beat": beat, "frequency": hz, "seconds": 0.48 });
    let heard = play(
        "synth",
        sine,
        json!([note(0.0, 220.0), note(1.0, 880.0), note(2.0, 220.0)]),
    );
    // Halfway up two octaves is 440 Hz, and from there down one octave in a second.
    let (up, down) = (pitch(&heard, 0.93, 0.97), pitch(&heard, 1.02, 1.06));
    assert!(close(up, 220.0 * 4.0_f32.powf(0.45)), "{up}");
    assert!(close(down, 440.0 * 0.5_f32.powf(0.04)), "{down}");
}

#[test]
fn a_slide_keeps_its_own_length_when_the_next_bar_has_another() {
    let sine = |glide: f32, notes: Value| {
        let params = json!({ "wave": "sine", "glide": glide, "envelope": { "release": 0.005 } });
        track("a", "synth", params, notes)
    };
    let note = |beat: f32, hz: f32| json!({ "beat": beat, "frequency": hz, "seconds": 0.9 });
    // Half of the way up when the bar ends.
    let first = sine(2.0, json!([note(0.0, 220.0), note(2.0, 880.0)]));
    let heard = after(first, sine(0.1, json!([note(0.0, 440.0)])));
    let start = pitch(&heard, 0.006, 0.03);
    assert!((425.0..445.0).contains(&start), "{start}");
}

#[test]
fn a_theremin_slides_only_in_its_own_way() {
    let play = |glide: f32| {
        play(
            "theremin",
            json!({ "vibratoDepth": 0, "glide": glide }),
            json!([
                { "beat": 0, "frequency": 220, "seconds": 0.5 },
                { "beat": 2, "frequency": 440, "seconds": 0.5 }
            ]),
        )
    };
    assert_eq!(play(0.4), play(0.0), "notes that are not held together");
}

#[test]
fn the_highest_hits_are_no_louder_than_usual() {
    for name in [
        "kick808",
        "snare",
        "snare909",
        "cowbell808",
        "hihat",
        "hihat808",
        "hihatopen808",
        "hihat909",
        "hihatopen909",
        "crash",
        "ride",
        "shaker",
        "tambourine",
        "tom",
        "conga",
        "rimshot",
    ] {
        let most = |pitch: i32| {
            loudest(&play(
                name,
                json!({}),
                json!([{ "beat": 0, "pitch": pitch }]),
            ))
        };
        let usual = most(0);
        for pitch in [48, 60, 72, 96] {
            let found = most(pitch);
            assert!(
                found < 1.6 * usual,
                "{name} at {pitch}: {found}, usually {usual}"
            );
        }
    }
}

#[test]
fn a_drum_plays_the_note_it_is_given() {
    // How much of a pitch there is in a hit.
    let strength = |heard: &[f32], hz: f32| {
        let (sine, cosine) = part(heard, 0.06, 0.16).iter().zip(0_u16..).fold(
            (0.0, 0.0),
            |(sine, cosine), (x, n)| {
                let (s, c) = (f32::from(n) * hz * std::f32::consts::TAU / RATE).sin_cos();
                (sine + x * s, cosine + x * c)
            },
        );
        sine.hypot(cosine)
    };
    for (name, params) in [
        ("snare", json!({ "decay": 0 })),
        ("snare909", json!({ "toneNoiseRatio": 1 })),
        ("cowbell808", json!({ "q": 0.3 })),
        ("tom", json!({ "decay": 1 })),
        ("conga", json!({ "decay": 1 })),
        ("rimshot", json!({ "decay": 1 })),
    ] {
        for hz in [262.0, 523.0] {
            let heard = play(
                name,
                params.clone(),
                json!([{ "beat": 0, "frequency": hz }]),
            );
            let [low, right, high] = [0.89, 1.0, 1.12].map(|times| strength(&heard, hz * times));
            assert!(
                right > 2.0 * low && right > 2.0 * high,
                "{name} at {hz}: {low} {right} {high}"
            );
        }
    }
}

#[test]
fn a_note_can_have_a_frequency_and_a_pitch() {
    for (name, own) in [("synth", 220.0), ("kick808", 60.0)] {
        let heard = play(
            name,
            json!({ "wave": "sine", "decay": 1.8, "startFreq": 49.6 })
                .as_object()
                .map(|all| {
                    let known = if name == "synth" { "wave" } else { "decay" };
                    json!({ known: all[known] })
                })
                .unwrap(),
            json!([{ "beat": 0, "frequency": own, "pitch": 12, "seconds": 1 }]),
        );
        let found = pitch(&heard, 0.4, 0.8);
        assert!(close(found, 2.0 * own), "{name}: {found}");
    }
}

/// The last sample that can be heard, in seconds.
fn end(heard: &[f32]) -> f32 {
    heard.iter().rposition(|x| x.abs() > 1e-4).unwrap() as f32 / RATE
}

#[test]
fn the_fades_of_a_sound_file_meet_its_end() {
    let file = |mut params: Value, note: Value| {
        params["path"] = json!("tone.wav");
        play("sample", params, json!([note]))
    };
    let near = |found: f32, wanted: f32| (found - wanted).abs() < 0.06;
    // The file lasts half a second.
    let both = file(
        json!({ "release": 0.2 }),
        json!({ "beat": 0, "seconds": 0.6 }),
    );
    assert_eq!(both, file(json!({ "release": 0.2 }), json!({ "beat": 0 })));
    let first = file(
        json!({ "release": 0.2 }),
        json!({ "beat": 0, "seconds": 0.45 }),
    );
    assert!(near(level(&first, 0.4), 0.5) && level(&first, 0.49) < 0.1);

    let higher = file(json!({ "release": 0.1 }), json!({ "beat": 0, "pitch": 12 }));
    assert!(near(level(&higher, 0.14), 1.0) && near(level(&higher, 0.2), 0.5));

    let long = file(json!({ "release": 9 }), json!({ "beat": 0 }));
    assert!(
        level(&long, 0.01) > 0.9 && near(level(&long, 0.25), 0.5),
        "all of a short file fades"
    );
    let low = file(json!({ "release": 9 }), json!({ "beat": 0, "pitch": -12 }));
    assert!(near(level(&low, 0.25), 0.75), "it lasts a second");
    let none = file(
        json!({ "release": 0 }),
        json!({ "beat": 0, "seconds": 0.2 }),
    );
    assert!(none.iter().all(|x| x.is_finite()) && (end(&none) - 0.2).abs() < 0.001);

    let looped = file(
        json!({ "release": 0.2, "loop": true }),
        json!({ "beat": 0, "seconds": 1.2 }),
    );
    assert!(near(level(&looped, 0.45), 1.0) && near(level(&looped, 0.9), 1.0));

    let slow = file(json!({ "attack": 0.2, "decay": 0.2 }), json!({ "beat": 0 }));
    assert!(near(level(&slow, 0.196), 1.0), "it falls once it has risen");
    assert!((end(&slow) - 0.4).abs() < 0.02, "{}", end(&slow));

    let nothing = file(json!({}), json!({ "beat": 0, "seconds": 0 }));
    assert!(end(&nothing) < 0.01, "no length is not the whole file");
}

#[test]
fn a_narrow_filter_on_a_sax_sings() {
    let sax = |q: f32| {
        let filter = json!({ "filter": { "frequency": 1_100, "Q": q } });
        let heard = play(
            "sax",
            filter,
            json!([{ "beat": 0, "frequency": 220, "seconds": 1 }]),
        );
        loudest(part(&heard, 0.3, 0.9))
    };
    let usual = sax(2.0);
    for q in [6.0, 15.0, 30.0] {
        let found = sax(q);
        assert!(
            (0.5 * usual..2.0 * usual).contains(&found),
            "{found} at {q}, usually {usual}"
        );
    }
}

#[test]
fn the_room_behind_a_clap_is_tuned_too() {
    let crossings = |pitch: i32| {
        let heard = play(
            "clap909",
            json!({ "decay": 60 }),
            json!([{ "beat": 0, "pitch": pitch }]),
        );
        let room = part(&heard, 0.2, 1.8);
        room.windows(2)
            .filter(|pair| pair[0] * pair[1] < 0.0)
            .count() as f32
    };
    let [low, usual, high] = [-12, 0, 12].map(crossings);
    assert!(
        usual > 1.4 * low && high > 1.4 * usual,
        "{low} {usual} {high}"
    );
}

#[test]
fn a_cowbell_is_tuned_with_its_filter() {
    let loudness = |pitch: i32| {
        let heard = play(
            "cowbell808",
            json!({ "q": 30 }),
            json!([{ "beat": 0, "pitch": pitch }]),
        );
        part(&heard, 0.05, 0.3)
            .iter()
            .map(|x| x * x)
            .sum::<f32>()
            .sqrt()
    };
    let usual = loudness(0);
    for pitch in [-12, 12] {
        let found = loudness(pitch);
        assert!(
            (0.8 * usual..1.25 * usual).contains(&found),
            "{found} at {pitch}, usually {usual}"
        );
    }
}

#[test]
fn many_movements_of_pitch_stay_in_range() {
    let movement =
        json!({ "setting": "pitch", "low": 1e30, "high": 1e30, "source": { "points": [1, 1] } });
    for (name, params) in [
        ("sample", json!({ "path": "tone.wav", "loop": true })),
        ("synth", json!({})),
    ] {
        let mut wild = track("a", name, params, json!([{ "beat": 0, "frequency": 220 }]));
        wild["movement"] = json!(vec![movement.clone(); 20]);
        let engine = Engine::new(bar(&plan(0, vec![wild])), common::SAMPLE_RATE);
        let (heard, _) = frames(engine, at(0.2));
        assert!(heard.iter().flatten().all(|x| x.is_finite()), "{name}");
    }
}
