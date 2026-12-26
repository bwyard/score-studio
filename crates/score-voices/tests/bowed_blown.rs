//! A bowed string and a blown pipe, played by hand: what comes out of them, whatever their settings.

#![allow(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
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

use score_voices::{Instrument, Key, Knobs, LiveNote, Setting};
use std::f64::consts::TAU;

const RATE: f32 = 48_000.0;
const SOUNDS: [(&str, &str); 6] = [
    ("bowed", "violin"),
    ("bowed", "viola"),
    ("bowed", "cello"),
    ("bowed", "bass"),
    ("blown", "flute"),
    ("blown", "clarinet"),
];
/// From the lowest key of a piano to its highest.
const LOWEST: f32 = 27.5;
const KEYS: u8 = 88;

fn key(n: u8) -> f32 {
    LOWEST * (f32::from(n) / 12.0).exp2()
}

fn shares(name: &str) -> &'static [&'static str] {
    match name {
        "bowed" => &["pressure", "position", "brightness", "touch"],
        _ => &["breath", "air", "brightness", "touch"],
    }
}

fn set((name, sound): (&str, &str), settings: &[(&str, f32)]) -> Instrument {
    let all: Vec<(&str, Setting)> = settings
        .iter()
        .map(|(name, value)| (*name, (*value).into()))
        .chain([("sound", sound.into())])
        .collect();
    Instrument::named(name, &all).unwrap()
}

/// As it is, and with each setting and then all of them at both ends.
fn ways(sound: (&str, &str)) -> Vec<(String, Instrument)> {
    let names = shares(sound.0);
    let ends = (0..1_u8 << names.len()).map(|ends| -> Vec<(&str, f32)> {
        let end = |place: usize| f32::from(ends >> place & 1);
        (0..)
            .zip(names)
            .map(|(place, name)| (*name, end(place)))
            .collect()
    });
    let one = names
        .iter()
        .flat_map(|name| [vec![(*name, 0.0)], vec![(*name, 1.0)]]);
    std::iter::once(Vec::new())
        .chain(one)
        .chain(ends)
        .map(|settings| (format!("{} {settings:?}", sound.1), set(sound, &settings)))
        .collect()
}

fn press(instrument: &Instrument, hz: f32, velocity: f32, rate: f32) -> LiveNote {
    let key = Key {
        hz: Some(hz),
        velocity,
        seed: 7,
    };
    LiveNote::start(instrument, key, Knobs::default(), rate)
}

fn samples(seconds: f32, rate: f32) -> usize {
    (seconds * rate) as usize
}

fn hear(note: &mut LiveNote, count: usize) -> Vec<f32> {
    (0..count).map(|_| note.step()[0]).collect()
}

fn loudness(sound: &[f32]) -> f32 {
    let power = sound.iter().map(|x| f64::from(x * x)).sum::<f64>() / sound.len() as f64;
    power.sqrt() as f32
}

fn decibels(ratio: f32) -> f32 {
    20.0 * ratio.log10()
}

fn peak(sound: &[f32]) -> f32 {
    sound.iter().fold(0.0, |most, x| most.max(x.abs()))
}

/// Height and angle of the wave at `hz`, `from` samples into a sound.
fn wave(sound: &[f32], from: usize, hz: f64, rate: f32) -> (f64, f64) {
    let count = sound.len() as f64;
    let [sine, cosine] = (from..).zip(sound).fold([0.0, 0.0], |[s, c], (n, x)| {
        let window = 0.5 - 0.5 * (TAU * (n - from) as f64 / count).cos();
        let (sine, cosine) = (TAU * hz * n as f64 / f64::from(rate)).sin_cos();
        let x = f64::from(*x) * window;
        [s + x * sine, c + x * cosine]
    });
    (4.0 * sine.hypot(cosine) / count, cosine.atan2(sine))
}

/// Cents that a sound is above `hz`, when it is within half a semitone of it.
fn cents(sound: &[f32], hz: f64, rate: f32) -> f64 {
    // The further apart the two looks are, the finer. A wave within 3% of `hz` turns by less than half in between.
    let apart = ((f64::from(rate) / hz * 12.0) as usize).min(sound.len() / 2);
    let long = sound.len() - apart;
    let turned = wave(&sound[apart..], apart, hz, rate).1 - wave(&sound[..long], 0, hz, rate).1;
    let turned = (turned + TAU / 2.0).rem_euclid(TAU) - TAU / 2.0;
    let off = turned / TAU * f64::from(rate) / apart as f64;
    1_200.0 * (1.0 + off / hz).log2()
}

/// The pitch itself is there, and stands out from what an octave up would leave.
fn assert_on_its_octave(sound: &[f32], hz: f64, rate: f32, name: &str) {
    let level = |hz: f64| wave(sound, 0, hz, rate).0;
    let first = level(hz);
    let all = f64::from(loudness(sound)) * std::f64::consts::SQRT_2;
    assert!(first > 0.35 * all, "{name}: {first} of {all}");
    let third = level(1.5 * hz).max(level(0.5 * hz));
    assert!(third < 0.05 * first, "{name}: {third} beside {first}");
}

#[test]
fn every_key_is_in_tune_at_every_sample_rate_and_setting() {
    for sound in SOUNDS {
        let ways = ways(sound);
        for n in 0..KEYS {
            let hz = key(n);
            // All of them would take minutes. Every key gets the usual way, and in turn every other one.
            let others = ways.iter().skip(1).skip(usize::from(n) % 8).step_by(8);
            for (name, instrument) in ways.iter().take(1).chain(others) {
                for rate in [44_100.0, 48_000.0, 96_000.0] {
                    let mut note = press(instrument, hz, 1.0, rate);
                    hear(&mut note, samples(0.1 + 3.0 / hz, rate));
                    let sound = hear(&mut note, samples(0.1 + 25.0 / hz, rate));
                    let off = cents(&sound, f64::from(hz), rate);
                    let name = format!("{name}, {hz} Hz at {rate}");
                    assert!(off.abs() < 3.0, "{name}: {off} cents");
                    assert_on_its_octave(&sound, f64::from(hz), rate, &name);
                }
            }
        }
    }
}

/// A theremin is a sine that follows the same knob, so what they differ by is off.
#[test]
fn a_pitch_that_is_turned_stays_in_tune_on_the_way_and_where_it_arrives() {
    let still = [("vibratoDepth", 0.0.into())];
    let sine = Instrument::named("theremin", &still).unwrap();
    for sound in SOUNDS {
        for (from, semitones) in [(110.0, 12.0), (440.0, 12.0), (440.0, -24.0), (1_760.0, 7.0)] {
            let mut notes = [&set(sound, &[]), &sine].map(|one| press(one, from, 1.0, RATE));
            let heard = notes.each_mut().map(|note| {
                (0..200_u8)
                    .flat_map(|n| {
                        note.turn(Knobs {
                            pitch: semitones * f32::from(n.min(160)) / 160.0,
                            ..Knobs::default()
                        });
                        hear(note, 960)
                    })
                    .collect::<Vec<f32>>()
            });
            for part in 3..38_u8 {
                let place = usize::from(part) * 4_800;
                let share = (f32::from(part) + 0.5) / 32.0;
                let near = f64::from(from * (semitones * share.min(1.0) / 12.0).exp2());
                let [ours, wanted] =
                    [&heard[0], &heard[1]].map(|all| cents(&all[place..place + 4_800], near, RATE));
                assert!(
                    (ours - wanted).abs() < 3.0,
                    "{sound:?} from {from} Hz by {semitones}, part {part}: {ours}, not {wanted}"
                );
            }
        }
    }
}

/// At any key, setting and velocity a note is at most this much louder than with the usual settings, in dB.
const LOUDER: f32 = 4.0;
/// And no peak is higher than this. Full level is 1.
const HIGHEST_PEAK: f32 = 0.6;

#[test]
fn no_setting_makes_a_note_much_louder_or_quieter() {
    for sound in SOUNDS {
        let ways = ways(sound);
        for n in (0..KEYS).step_by(3) {
            let hz = key(n);
            let heard = |instrument: &Instrument, velocity: f32| {
                let mut note = press(instrument, hz, velocity, RATE);
                let all = hear(&mut note, samples(0.3 + 5.0 / hz, RATE));
                let held = &all[samples(0.1, RATE)..];
                (loudness(held), peak(&all))
            };
            let (usual, _) = heard(&ways[0].1, 1.0);
            for (name, instrument) in &ways {
                for velocity in [0.05, 0.5, 1.0] {
                    let (level, peak) = heard(instrument, velocity);
                    let louder = decibels(level / velocity / usual);
                    let name = format!("{name}, {hz} Hz, hit {velocity}: {louder} dB, {peak}");
                    assert!((-6.0..LOUDER).contains(&louder), "{name}");
                    assert!(peak < HIGHEST_PEAK * velocity, "{name}");
                }
                assert_eq!(heard(instrument, 0.0), (0.0, 0.0), "{name}");
            }
        }
    }
}

#[test]
fn every_key_is_about_as_loud_as_the_others() {
    for sound in SOUNDS {
        let instrument = set(sound, &[]);
        let levels = (0..KEYS).map(|n| {
            let mut note = press(&instrument, key(n), 1.0, RATE);
            hear(&mut note, samples(0.1, RATE));
            decibels(loudness(&hear(&mut note, samples(0.4, RATE))))
        });
        let [least, most] = levels.fold([f32::MAX, f32::MIN], |[least, most], level| {
            [least.min(level), most.max(level)]
        });
        assert!(most - least < 6.0, "{sound:?}: {least} to {most} dB");
        assert!((-24.0..-15.0).contains(&least), "{sound:?}: {least} dB");
    }
}

/// A constant part is not heard. It takes away room for the rest, and clicks where a note starts or is cut.
#[test]
fn a_note_swings_around_nothing() {
    for sound in SOUNDS {
        for (name, instrument) in ways(sound) {
            for n in (0..KEYS).step_by(if name.ends_with("[]") { 1 } else { 12 }) {
                let hz = key(n);
                let mut note = press(&instrument, hz, 1.0, RATE);
                hear(&mut note, samples(0.1 + 12.0 / hz, RATE));
                let held = hear(&mut note, samples(0.1 + 25.0 / hz, RATE));
                let share = wave(&held, 0, 0.0, RATE).0 / 2.0 / f64::from(peak(&held));
                assert!(share < 0.01, "{name}, {hz} Hz: {share} of its height");
            }
        }
    }
}

/// What is too high for the output would come back lower, off the overtones of the note.
#[test]
fn the_brightest_high_notes_bring_no_false_ones() {
    for sound in SOUNDS {
        let bright: &[(&str, f32)] = match sound.0 {
            "bowed" => &[("brightness", 1.0)],
            _ => &[("brightness", 1.0), ("air", 0.0)],
        };
        for (hz, rate) in [
            (2_093.0, 44_100.0),
            (3_136.0, 44_100.0),
            (4_186.0, 44_100.0),
            (4_186.0, 48_000.0),
        ] {
            let mut note = press(&set(sound, bright), hz, 1.0, rate);
            hear(&mut note, samples(0.3, rate));
            let held = hear(&mut note, samples(0.4, rate));
            let level = |hz: f64| wave(&held, 0, hz, rate).0 as f32;
            let hz = f64::from(hz);
            let false_ones = (20..2_000_u16)
                .map(|n| f64::from(n) * 10.0)
                .filter(|tone| (tone - (tone / hz).round() * hz).abs() > 40.0);
            let most = decibels(false_ones.map(level).fold(0.0, f32::max) / level(hz));
            assert!(most < -46.0, "{sound:?}, {hz} Hz at {rate}: {most} dB");
        }
    }
}

/// N. H. Fletcher, "Acoustical correlates of flute performance technique" (1975): in the middle octave the pitch is
/// the loudest and the next two overtones are within about 10 dB of it, softer notes have less of them, and in the
/// highest octave they are all well below it.
#[test]
fn a_flute_has_the_overtones_that_were_measured() {
    let overtones = |hz: f32, breath: f32| {
        let mut note = press(&set(SOUNDS[4], &[("breath", breath)]), hz, 1.0, RATE);
        hear(&mut note, samples(0.5, RATE));
        let held = hear(&mut note, samples(0.5, RATE));
        let level = |n: f64| decibels(wave(&held, 0, n * f64::from(hz), RATE).0 as f32);
        [2.0, 3.0, 4.0].map(|n| level(n) - level(1.0))
    };
    for (hz, least, most) in [
        (264.0, -13.0, 0.0),
        (523.0, -15.0, -4.0),
        (1_046.0, -21.0, -7.0),
    ] {
        let [soft, usual, loud] = [0.0, 0.5, 1.0].map(|breath| overtones(hz, breath));
        for (name, all) in [("usual", usual), ("loud", loud)] {
            let near = all.iter().all(|level| (least..most).contains(level));
            assert!(near, "{name} at {hz} Hz: {all:?} dB");
        }
        let grows = (0..3).all(|n| soft[n] < usual[n] && usual[n] < loud[n]);
        assert!(grows, "{hz} Hz: {soft:?}, {usual:?}, {loud:?}");
    }
}

#[test]
fn a_low_note_is_soon_as_loud_as_it_gets() {
    for sound in SOUNDS {
        for breath in [0.0, 0.5, 1.0] {
            let settings = [("breath", breath)];
            let instrument = set(sound, &settings[..usize::from(sound.0 == "blown")]);
            for hz in [27.5, 55.0, 131.0] {
                let mut note = press(&instrument, hz, 1.0, RATE);
                let all = hear(&mut note, samples(2.0, RATE));
                let waves: Vec<f32> = all
                    .chunks_exact((2.0 * RATE / hz) as usize)
                    .map(loudness)
                    .collect();
                let end = waves[waves.len() - 1];
                let late = waves.iter().rposition(|level| *level < 0.9 * end);
                let seconds = late.map_or(0.0, |place| (place + 1) as f32 * 2.0 / hz);
                assert!(seconds < 0.12, "{sound:?} {breath} at {hz} Hz: {seconds} s");
            }
        }
    }
}

/// A loop that began low has more steps, and would take ten times as long to work out at the top.
#[test]
fn a_low_note_that_is_turned_far_up_stops_at_two_thousand() {
    for sound in SOUNDS {
        for (from, top) in [(200.0, 2_000.0), (390.0, 4_000.0), (440.0, 8_000.0)] {
            let mut note = press(&set(sound, &[]), from, 1.0, RATE);
            note.turn(Knobs {
                pitch: 100.0,
                ..Knobs::default()
            });
            hear(&mut note, samples(0.5, RATE));
            let off = cents(&hear(&mut note, samples(0.2, RATE)), top, RATE);
            assert!(off.abs() < 3.0, "{sound:?} from {from} Hz: {off} cents");
        }
    }
}

/// Every knob at its ends, one at a time.
fn ends() -> [Knobs; 10] {
    let usual = Knobs::default();
    [0.0, 1.0]
        .map(|end| {
            [
                Knobs {
                    drive: 4.0 * end,
                    ..usual
                },
                Knobs {
                    position: 2.0 * end - 1.0,
                    ..usual
                },
                Knobs {
                    air: 4.0 * end,
                    ..usual
                },
                Knobs {
                    filter: 20.0 * end - 10.0,
                    ..usual
                },
                Knobs {
                    pitch: 48.0 * end - 24.0,
                    ..usual
                },
            ]
        })
        .as_flattened()
        .try_into()
        .unwrap()
}

/// So the bound on what is played by hand, from 1.85 on, is never in the way of a note that is hit as usual.
#[test]
fn a_held_note_stays_far_below_the_bound_with_every_setting_and_knob() {
    for sound in SOUNDS {
        for (place, (name, instrument)) in ways(sound).into_iter().enumerate() {
            // In turn, or it would take minutes.
            for n in (place as u8 % 5..KEYS).step_by(5) {
                let mut note = press(&instrument, key(n), 1.0, RATE);
                hear(&mut note, samples(0.1, RATE));
                for knobs in ends() {
                    note.turn(knobs);
                    let most = peak(&hear(&mut note, 4_800));
                    assert!(
                        most < HIGHEST_PEAK,
                        "{name}, {} Hz, {knobs:?}: {most}",
                        key(n)
                    );
                }
            }
        }
    }
}

#[test]
fn the_hardest_hit_at_the_highest_level_keeps_within_the_bound() {
    for sound in SOUNDS {
        for (name, instrument) in ways(sound) {
            for hz in [27.5, 110.0, 440.0, 1_760.0] {
                let mut note = press(&instrument, hz, 4.0, RATE);
                note.turn(Knobs {
                    level: 4.0,
                    ..Knobs::default()
                });
                let most = peak(&hear(&mut note, 24_000));
                assert!((1.0..=2.201).contains(&most), "{name}, {hz} Hz: {most}");
            }
        }
    }
}

/// The same key again and again. Each press is a note of its own, and the ones before are still fading.
#[test]
fn a_repeated_note_does_not_pile_up_or_click() {
    for sound in SOUNDS {
        for hz in [55.0, 440.0, 1_760.0] {
            for (every, most) in [(1_200, 2.3), (4_800, 1.3)] {
                let instrument = set(sound, &[]);
                let mut notes: Vec<LiveNote> = Vec::new();
                let sum: Vec<f32> = (0..48_000)
                    .map(|n| {
                        if n % every == 0 {
                            notes.iter_mut().for_each(LiveNote::release);
                            notes.retain(|note| !note.is_over());
                            notes.push(press(&instrument, hz, 1.0, RATE));
                        }
                        notes.iter_mut().map(|note| note.step()[0]).sum()
                    })
                    .collect();
                let mut held = press(&instrument, hz, 1.0, RATE);
                let one = hear(&mut held, 48_000);
                let louder = peak(&sum) / peak(&one);
                let sharper = sharpest(&sum) / sharpest(&one);
                let name = format!("{sound:?} at {hz} Hz, every {every}");
                assert!(louder < most, "{name}: {louder} times as loud");
                assert!(sharper < most, "{name}: {sharper} times as sharp");
                assert!(notes.len() < 12, "{name}: {}", notes.len());
            }
        }
    }
}

/// How sharply a wave bends. A click bends it more than its own overtones do.
fn sharpest(sound: &[f32]) -> f32 {
    sound
        .windows(3)
        .map(|x| (x[0] - 2.0 * x[1] + x[2]).abs())
        .fold(0.0, f32::max)
}

#[test]
fn nothing_clicks_when_it_starts_is_turned_or_is_let_go() {
    let turned = |knob: usize, much: f32| {
        let usual = Knobs::default();
        match knob {
            0 => Knobs {
                drive: 2.0 * much,
                ..usual
            },
            1 => Knobs {
                position: 2.0 * much - 1.0,
                ..usual
            },
            2 => Knobs {
                filter: 4.0 * much - 2.0,
                ..usual
            },
            3 => Knobs {
                pitch: 14.0 * much - 7.0,
                ..usual
            },
            4 => Knobs {
                air: 4.0 * much,
                ..usual
            },
            _ => Knobs {
                level: 0.2 + 0.8 * much,
                ..usual
            },
        }
    };
    for sound in SOUNDS {
        for hz in [55.0, 220.0, 440.0, 1_320.0] {
            for knob in 0..6 {
                for ends in [[0.0, 1.0], [1.0, 0.0]] {
                    let mut note = press(&set(sound, &[]), hz, 1.0, RATE);
                    // The bow and the breath are rough while they start.
                    let start = hear(&mut note, samples(0.2, RATE));
                    // How sharp the sound itself is with the knob at each end.
                    let sharp = ends.map(|end| {
                        note.turn(turned(knob, end));
                        hear(&mut note, samples(0.4, RATE));
                        sharpest(&hear(&mut note, samples(0.2, RATE)))
                    });
                    let most = sharp[0].max(sharp[1]);
                    note.turn(turned(knob, ends[0]));
                    let back = sharpest(&hear(&mut note, samples(0.6, RATE)));
                    let name = format!("{sound:?} at {hz} Hz, knob {knob} to {ends:?}");
                    assert!(back < 1.6 * most, "{name}: {back} against {most}");
                    if knob == 3 {
                        assert!(start[..8].iter().all(|x| x.abs() < 0.02), "{name}");
                        assert!(sharpest(&start) < 2.5 * most, "{name}: at the start");
                        note.turn(Knobs::default());
                        hear(&mut note, samples(0.3, RATE));
                        let before = sharpest(&hear(&mut note, samples(0.1, RATE)));
                        note.release();
                        let after = sharpest(&hear(&mut note, samples(0.5, RATE)));
                        assert!(after < 1.4 * before, "{name}: {after} against {before}");
                        assert!(note.is_over(), "{name}");
                    }
                }
            }
        }
    }
}

/// Between 0 and 1, and different each time.
fn draws(seed: u32) -> impl Iterator<Item = f32> {
    std::iter::successors(Some(seed), |last| {
        Some(last.wrapping_mul(1_664_525).wrapping_add(1_013_904_223))
    })
    .skip(1)
    .map(|drawn| (drawn >> 16) as f32 / 65_535.0)
}

#[test]
fn knobs_that_jump_all_at_once_make_it_no_louder() {
    for sound in SOUNDS {
        for (name, instrument) in ways(sound) {
            let mut note = press(&instrument, 41.2, 1.0, RATE);
            let mut draws = draws(7);
            for turn in 0..60 {
                let [drive, position, filter, pitch, side] =
                    std::array::from_fn(|_| draws.next().unwrap());
                let semitones = 8.0 + 179.0 * pitch;
                note.turn(Knobs {
                    drive: 2.0 * drive,
                    position: 2.0 * position - 1.0,
                    pitch: if side < 0.5 { semitones } else { -semitones },
                    filter: 6.0 * filter - 3.0,
                    ..Knobs::default()
                });
                let most = peak(&hear(&mut note, 5_000));
                assert!(most < HIGHEST_PEAK, "{name}, turn {turn}: {most}");
            }
        }
    }
}

/// Whatever happened to it, it finds back to its note.
#[test]
fn a_note_that_was_turned_wildly_comes_back() {
    for sound in SOUNDS {
        for hz in [41.2, 196.0, 440.0, 1_760.0] {
            let mut note = press(&set(sound, &[]), hz, 1.0, RATE);
            let mut most = 0.0_f32;
            for n in 0..200_u32 {
                let draw = |by: u32| (n * by % 17) as f32 / 16.0;
                note.turn(Knobs {
                    drive: 2.0 * draw(5),
                    position: 2.0 * draw(7) - 1.0,
                    pitch: 24.0 * draw(11) - 12.0,
                    filter: 6.0 * draw(3) - 3.0,
                    ..Knobs::default()
                });
                most = most.max(peak(&hear(&mut note, 600)));
            }
            assert!(most < HIGHEST_PEAK, "{sound:?} at {hz} Hz: {most}");
            note.turn(Knobs::default());
            hear(&mut note, samples(0.5 + 30.0 / hz, RATE));
            let heard = hear(&mut note, samples(0.1 + 25.0 / hz, RATE));
            let name = format!("{sound:?} at {hz} Hz");
            assert!(cents(&heard, f64::from(hz), RATE).abs() < 3.0, "{name}");
            assert_on_its_octave(&heard, f64::from(hz), RATE, &name);
        }
    }
}

#[test]
fn a_quick_tap_sounds_and_ends_in_a_quarter_of_a_second() {
    for sound in SOUNDS {
        for hz in [41.2, 440.0, 2_000.0] {
            let instrument = set(sound, &[]);
            let held = {
                let mut note = press(&instrument, hz, 1.0, RATE);
                peak(&hear(&mut note, 9_600))
            };
            let mut note = press(&instrument, hz, 1.0, RATE);
            note.step();
            note.release();
            let tap = hear(&mut note, 12_000);
            assert!(
                peak(&tap) > 0.5 * held,
                "{sound:?}: {} of {held}",
                peak(&tap)
            );
            // 50 ms that a tap counts as, 200 ms of fading, and the last block.
            hear(&mut note, 32);
            assert!(note.is_over(), "{sound:?} at {hz} Hz");
        }
    }
}

#[test]
fn a_release_ends_when_its_time_is_over() {
    for sound in SOUNDS {
        for seconds in [0.0, 0.1, 1.0] {
            let mut note = press(
                &set(sound, &[("envelope.release", seconds)]),
                220.0,
                1.0,
                RATE,
            );
            hear(&mut note, 9_600);
            note.release();
            hear(&mut note, samples(seconds * 0.5, RATE));
            assert!(!note.is_over(), "{sound:?} after half of {seconds} s");
            hear(&mut note, samples((seconds * 0.5).max(0.01), RATE) + 48);
            assert!(note.is_over(), "{sound:?} after {seconds} s");
        }
    }
}

#[test]
fn a_note_is_the_same_every_time_and_its_copy_goes_on_as_it_does() {
    for sound in SOUNDS {
        let instrument = set(sound, &[("air", 0.8)][..usize::from(sound.0 == "blown")]);
        let [mut first, mut second] = [(); 2].map(|()| press(&instrument, 330.0, 1.0, RATE));
        assert_eq!(hear(&mut first, 5_000), hear(&mut second, 5_000));
        let mut copy = first.clone();
        assert_eq!(hear(&mut first, 5_000), hear(&mut copy, 5_000));
        let other = Key {
            hz: Some(330.0),
            seed: 8,
            ..Key::default()
        };
        let mut other = LiveNote::start(&instrument, other, Knobs::default(), RATE);
        assert_ne!(hear(&mut second, 100), {
            hear(&mut other, 5_000);
            hear(&mut other, 100)
        });
    }
}

#[test]
fn wild_values_do_no_harm() {
    let wild = [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, -1.0, 0.0, 1e30];
    for sound in SOUNDS {
        for rate in [1_000.0, 8_000.0, 44_100.0, 768_000.0] {
            for hz in [1.0, 27.5, 8_000.0, 20_000.0] {
                for value in wild {
                    let settings: Vec<_> =
                        shares(sound.0).iter().map(|name| (*name, value)).collect();
                    let instrument = if value.is_finite() {
                        set(sound, &settings)
                    } else {
                        set(sound, &[])
                    };
                    let mut note = press(&instrument, hz, value, rate);
                    let mut most = peak(&hear(&mut note, 500));
                    note.turn(Knobs {
                        pitch: value,
                        drive: value,
                        filter: value,
                        position: value,
                        ..Knobs::default()
                    });
                    let after = hear(&mut note, 1_000);
                    assert!(after.iter().all(|x| x.is_finite()));
                    most = most.max(peak(&after));
                    // A velocity of 1e30 counts as 4.
                    assert!(
                        most < 4.0,
                        "{sound:?} at {hz} Hz and {rate}, {value}: {most}"
                    );
                }
            }
        }
    }
}

/// Share of the power of a sound that is above `hz`, in dB.
fn above(sound: &[f32], hz: f32) -> f32 {
    let share = 1.0 - (-std::f32::consts::TAU * hz / RATE).exp();
    let high = sound.iter().scan([0.0; 2], |[a, b], x| {
        let first = *x - *a;
        *a += share * first;
        let second = first - *b;
        *b += share * second;
        Some(second)
    });
    decibels(loudness(&high.collect::<Vec<_>>()) / loudness(sound))
}

#[test]
fn every_setting_is_heard_as_it_is_described() {
    let held = |instrument: &Instrument, velocity: f32| {
        let mut note = press(instrument, 220.0, velocity, RATE);
        hear(&mut note, 9_600);
        hear(&mut note, 24_000)
    };
    for sound in SOUNDS {
        let highs = |name: &str, value: f32, velocity: f32| {
            above(&held(&set(sound, &[(name, value)]), velocity), 3_000.0)
        };
        // (setting, how many dB more highs it has at 1 than at 0)
        let more: &[(&str, f32)] = match sound.0 {
            "bowed" => &[("pressure", 4.0), ("position", -4.0), ("brightness", 9.0)],
            _ => &[("breath", 3.0), ("air", 0.5), ("brightness", 3.0)],
        };
        for (name, least) in more {
            let change = highs(name, 1.0, 1.0) - highs(name, 0.0, 1.0);
            assert!(
                change * least.signum() > least.abs(),
                "{sound:?} {name}: {change} dB"
            );
            let middle = highs(name, 0.5, 1.0) - highs(name, 0.0, 1.0);
            assert!(
                middle / change > 0.02 && middle / change < 0.95,
                "{sound:?} {name}: {middle} of {change}"
            );
        }
        assert!(
            highs("touch", 1.0, 0.2) < highs("touch", 0.0, 0.2) - 1.0,
            "{sound:?}"
        );
        assert!((highs("touch", 1.0, 1.0) - highs("touch", 0.0, 1.0)).abs() < 0.01);
    }
}

/// Levels in dB of overtones 1, 2, 3, 4 and 8, and of what differs from one wave to the next: held, and at the start.
fn portrait(sound: (&str, &str), settings: &[(&str, f32)]) -> [f32; 7] {
    // A wave of 200 samples.
    let hz = 240.0;
    let mut note = press(&set(sound, settings), hz, 0.5, RATE);
    let all = hear(&mut note, samples(0.5, RATE));
    let held = &all[samples(0.3, RATE)..];
    let uneven = |sound: &[f32]| {
        let apart: Vec<f32> = sound[200..].iter().zip(sound).map(|(a, b)| a - b).collect();
        loudness(&apart)
    };
    let tones = [1.0, 2.0, 3.0, 4.0, 8.0].map(|n| wave(held, 0, n * f64::from(hz), RATE).0 as f32);
    let [first, second, third, fourth, eighth] = tones;
    let rest = [uneven(held), uneven(&all[..samples(0.03, RATE)])];
    [first, second, third, fourth, eighth, rest[0], rest[1]].map(|level| decibels(level).max(-80.0))
}

/// Numbers of our own, not of a real instrument. They only show that nobody changed the sound without meaning it.
const PORTRAITS: [(usize, [f32; 4], [f32; 7]); 18] = [
    (
        0,
        [0.5, 0.4, 0.5, 0.5],
        [-24.3, -28.9, -35.0, -37.7, -42.1, -61.6, -47.5],
    ),
    (
        0,
        [0.9, 0.1, 0.9, 0.0],
        [-24.7, -29.1, -34.9, -37.3, -40.7, -52.9, -46.9],
    ),
    (
        0,
        [0.1, 0.9, 0.2, 1.0],
        [-24.0, -35.8, -47.4, -54.2, -69.8, -66.4, -48.6],
    ),
    (
        1,
        [0.5, 0.4, 0.5, 0.5],
        [-24.3, -30.9, -34.9, -36.9, -41.4, -61.7, -47.7],
    ),
    (
        1,
        [0.9, 0.1, 0.9, 0.0],
        [-24.6, -31.0, -34.8, -36.5, -40.0, -53.2, -47.2],
    ),
    (
        1,
        [0.1, 0.9, 0.2, 1.0],
        [-24.0, -37.7, -47.3, -53.4, -69.1, -66.2, -48.7],
    ),
    (
        2,
        [0.5, 0.4, 0.5, 0.5],
        [-24.6, -30.3, -32.2, -34.3, -44.0, -62.6, -47.6],
    ),
    (
        2,
        [0.9, 0.1, 0.9, 0.0],
        [-24.9, -30.5, -32.1, -33.8, -42.6, -53.5, -47.3],
    ),
    (
        2,
        [0.1, 0.9, 0.2, 1.0],
        [-24.3, -37.2, -44.6, -50.8, -71.7, -64.9, -48.9],
    ),
    (
        3,
        [0.5, 0.4, 0.5, 0.5],
        [-24.6, -27.9, -32.1, -36.3, -45.3, -62.5, -47.4],
    ),
    (
        3,
        [0.9, 0.1, 0.9, 0.0],
        [-24.9, -28.0, -32.0, -35.9, -43.9, -53.2, -46.9],
    ),
    (
        3,
        [0.1, 0.9, 0.2, 1.0],
        [-24.3, -34.7, -44.5, -52.8, -73.0, -64.8, -48.8],
    ),
    (
        4,
        [0.5, 0.3, 0.5, 0.5],
        [-24.0, -29.5, -34.8, -32.3, -57.5, -67.3, -43.5],
    ),
    (
        4,
        [0.9, 1.0, 0.9, 0.0],
        [-24.2, -29.6, -32.3, -30.0, -46.5, -39.7, -41.0],
    ),
    (
        4,
        [0.1, 0.6, 0.2, 1.0],
        [-24.1, -35.1, -49.7, -50.8, -80.0, -60.8, -45.2],
    ),
    (
        5,
        [0.5, 0.3, 0.5, 0.5],
        [-22.7, -80.0, -32.8, -80.0, -80.0, -66.5, -43.8],
    ),
    (
        5,
        [0.9, 1.0, 0.9, 0.0],
        [-22.8, -75.9, -32.4, -80.0, -73.6, -39.3, -41.5],
    ),
    (
        5,
        [0.1, 0.6, 0.2, 1.0],
        [-23.1, -80.0, -41.6, -80.0, -80.0, -59.9, -44.7],
    ),
];

/// Its place in [`SOUNDS`], and its settings in the order of [`shares`].
#[test]
fn they_sound_as_they_did() {
    for (sound, settings, levels) in PORTRAITS {
        let sound = SOUNDS[sound];
        let named: Vec<_> = shares(sound.0).iter().copied().zip(settings).collect();
        let now = portrait(sound, &named);
        let apart = levels.iter().zip(now).map(|(a, b)| (a - b).abs());
        assert!(
            apart.fold(0.0, f32::max) < 0.3,
            "{sound:?} {settings:?}: {now:?}, not {levels:?}"
        );
    }
}

/// Half a second of a held note, once its knobs have arrived.
fn turned(sound: (&str, &str), setting: (&str, f32), from: Knobs, to: Knobs) -> Vec<f32> {
    let key = Key {
        hz: Some(240.0),
        seed: 7,
        ..Key::default()
    };
    let mut note = LiveNote::start(&set(sound, &[setting]), key, from, RATE);
    hear(&mut note, samples(0.2, RATE));
    note.turn(to);
    hear(&mut note, samples(0.5, RATE));
    hear(&mut note, samples(0.5, RATE))
}

#[test]
fn a_knob_that_is_turned_gets_to_the_same_sound_as_the_setting() {
    let usual = Knobs::default();
    let half = Knobs {
        drive: 0.5,
        ..usual
    };
    let away = Knobs {
        position: 0.5,
        ..usual
    };
    let airy = Knobs { air: 3.0, ..usual };
    for (sound, name, first, last, knobs) in [
        (SOUNDS[0], "pressure", 0.8, 0.4, half),
        (SOUNDS[0], "position", 0.2, 0.7, away),
        (SOUNDS[4], "breath", 0.8, 0.4, half),
        (SOUNDS[5], "breath", 0.8, 0.4, half),
        (SOUNDS[4], "air", 0.3, 0.9, airy),
        (SOUNDS[5], "air", 0.3, 0.9, airy),
    ] {
        // Breath is only heard by itself where the note has little.
        let from = if name == "air" { 8_000.0 } else { 1_500.0 };
        let highs = |sound: &[f32]| above(sound, from);
        let wanted = highs(&turned(sound, (name, last), usual, usual));
        let before = highs(&turned(sound, (name, first), usual, usual));
        assert!((before - wanted).abs() > 0.8, "{sound:?} {name}");
        let [now, late] =
            [knobs, usual].map(|from| highs(&turned(sound, (name, first), from, knobs)));
        assert!(
            (now - wanted).abs() < 0.2,
            "{sound:?} {name}: {now}, not {wanted}"
        );
        // A string keeps some of the ripples it had, so it stays a little brighter or darker.
        let most = if sound.0 == "bowed" { 0.7 } else { 0.1 };
        let left = (late - wanted) / (before - wanted);
        assert!(
            left.abs() < most,
            "{sound:?} {name}: {left} of the way is left"
        );
    }
}
