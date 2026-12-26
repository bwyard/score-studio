use super::*;
use crate::instrument::Setting;
use crate::sound::Sound;
use proptest::prelude::*;

const RATE: f32 = 48_000.0;
/// With room for rounding.
const LIMIT: f32 = MOST + 1e-5;

pub(super) type Settings<'a> = &'a [(&'a str, Setting<'a>)];

pub(super) fn tone(frames: u16) -> Sound {
    Sound::new(
        (0..frames)
            .map(|n| [(f32::from(n) * 0.05).sin() * 0.5; 2])
            .collect(),
    )
}

/// Short bursts, so that there are hits to find.
fn beats() -> Sound {
    Sound::new(
        (0..48_000_u32)
            .map(|n| {
                let age = f32::from(u16::try_from(n % 4_800).expect("small"));
                [(age * 0.3).sin() * (-age / 300.0).exp(); 2]
            })
            .collect(),
    )
}

pub(super) fn named(name: &str, settings: Settings) -> Instrument {
    Instrument::named(name, settings).unwrap_or_else(|error| panic!("{name}: {error}"))
}

pub(super) fn of_sound(sound: Sound, settings: Settings) -> Instrument {
    Instrument::of_sound(sound, settings).expect("a sound")
}

/// Every instrument that plays notes.
fn all() -> Vec<(&'static str, Instrument)> {
    Instrument::names()
        .iter()
        .map(|name| (*name, named(name, &[])))
        .chain([("sample", of_sound(tone(4_800), &[("loop", true.into())]))])
        .collect()
}

pub(super) fn at(hz: f32) -> Key {
    Key {
        hz: Some(hz),
        ..Key::default()
    }
}

fn a3(instrument: &Instrument) -> LiveNote {
    LiveNote::start(instrument, at(220.0), Knobs::default(), RATE)
}

fn heard(note: &mut LiveNote, samples: usize) -> Vec<Frame> {
    (0..samples).map(|_| note.step()).collect()
}

/// Samples until it is over, or `most`.
fn length(note: &mut LiveNote, most: usize) -> usize {
    (0..most)
        .take_while(|_| {
            note.step();
            !note.is_over()
        })
        .count()
}

pub(super) fn loudest(frames: &[Frame]) -> f32 {
    frames
        .iter()
        .flatten()
        .fold(0.0, |most, x| most.max(x.abs()))
}

/// The furthest either side moves from one sample to the next.
pub(super) fn jump(frames: &[Frame]) -> f32 {
    frames.windows(2).fold(0.0, |most, two| {
        let side = |side: usize| (two[1][side] - two[0][side]).abs();
        most.max(side(0)).max(side(1))
    })
}

#[test]
fn every_instrument_sounds_and_ends_after_its_key_is_let_go() {
    for (name, instrument) in all() {
        let mut note = a3(&instrument);
        assert!(loudest(&heard(&mut note, 4_800)) > 0.01, "{name}");
        note.release();
        let seconds = length(&mut note, 20 * 48_000) / 48_000;
        assert!(seconds < 15, "{name} goes on for {seconds} s");
        assert_eq!(note.step(), [0.0; 2], "{name}");
    }
}

#[test]
fn a_key_can_be_held_for_as_long_as_one_likes_and_then_let_go() {
    for name in [
        "hammond",
        "supersaw",
        "trumpet",
        "sax",
        "noise",
        "theremin",
        "bowed",
        "blown",
        "rain",
        "stringmachine",
    ] {
        let mut note = a3(&named(name, &[]));
        let held = heard(&mut note, 5 * 48_000);
        assert!(loudest(&held[4 * 48_000..]) > 0.01, "{name} while held");
        note.release();
        let after = heard(&mut note, 48_000);
        assert!(loudest(&after[43_200..]) < 0.01, "{name} after");
    }
}

/// A string is damped when its key is let go. Its level then falls from where it is, without a jump.
#[test]
fn letting_go_of_a_string_damps_it_from_where_it_is() {
    for name in ["piano", "guitar", "rhodes"] {
        let mut held = a3(&named(name, &[]));
        heard(&mut held, 24_000);
        let mut free = held.clone();
        free.release();
        let (held, free) = (heard(&mut held, 48_000), heard(&mut free, 48_000));
        let apart = (held[0][0] - free[0][0]).abs();
        assert!(apart < 0.01 * loudest(&held), "{name} jumps by {apart}");
        assert!(
            loudest(&free[24_000..]) < 0.3 * loudest(&held[24_000..]),
            "{name}"
        );
    }
}

#[test]
fn a_note_let_go_after_some_time_is_the_same_as_one_that_was_that_long_from_the_start() {
    for (name, instrument) in all().into_iter().filter(|(name, _)| *name != "sample") {
        let mut live = a3(&instrument);
        let instrument = instrument.kind;
        let own = instrument.own_pitch();
        let note = Note {
            frequency: own.is_none().then_some(220.0),
            bend: own.map_or(1.0, |own| 220.0 / own),
            gate: 9_600,
            velocity: 1.0,
            accent: false,
            slide: false,
            seed: 0,
            time: 0.0,
        };
        let mut voice = instrument.start(note).expect("a voice");
        let gain = instrument.default_gain();
        let motion = Motion {
            pitch: note.bend,
            tempo: live.now.tempo,
            ..Motion::STILL
        };
        for n in 0..14_400 {
            if n == 9_600 {
                live.release();
            }
            let (frame, goes_on) = voice.advance(RATE, motion);
            assert_eq!(live.step(), frame.map(|x| x * gain), "{name} at {n}");
            if !goes_on {
                break;
            }
        }
    }
}

/// A key that is only tapped still gives a sound: the whole press can be shorter than one block of a sound card.
#[test]
fn a_tap_is_heard_and_ends() {
    for (name, instrument) in all() {
        let usual = {
            let mut note = a3(&instrument);
            let start = heard(&mut note, 960);
            note.release();
            [start, heard(&mut note, 24_000)].concat()
        };
        assert!(loudest(&usual) > 0.005, "{name}: {}", loudest(&usual));
        for (steps, times) in [(0, 1), (0, 2), (1, 1), (1, 2), (500, 1)] {
            let mut note = a3(&instrument);
            let mut tap = heard(&mut note, steps);
            for _ in 0..times {
                note.release();
            }
            tap.extend(heard(&mut note, 24_960 - steps));
            assert!(tap == usual, "{name} let go after {steps}");
        }
    }
}

#[test]
fn a_note_let_go_while_it_still_rises_falls_from_there() {
    let slow = named(
        "synth",
        &[
            ("envelope.attack", 1.0.into()),
            ("envelope.release", 0.1.into()),
        ],
    );
    let mut note = a3(&slow);
    let up = loudest(&heard(&mut note, 12_000));
    note.release();
    note.release();
    let after = heard(&mut note, 5_000);
    assert!(
        loudest(&after) < 1.05 * up,
        "{} after {up}",
        loudest(&after)
    );
    assert!(note.is_over());
}

#[test]
fn a_release_of_0_does_not_click() {
    let release = ("envelope.release", Setting::Number(0.0));
    let sine = &[("wave", "sine".into()), release];
    let level = Sound::new(vec![[0.5; 2]; 4_800]);
    let round = &[("loop", true.into()), ("release", 0.0.into())];
    for (name, instrument) in [
        ("synth", named("synth", sine)),
        (
            "bass-303",
            named("bass-303", &[("cutoff", 200.0.into()), release]),
        ),
        ("sample", of_sound(level, round)),
    ] {
        let mut note = LiveNote::start(&instrument, at(50.0), Knobs::default(), RATE);
        // Where the wave is far from 0.
        heard(&mut note, 5_000);
        let most = loudest(&heard(&mut note, 2_000));
        let _ = (0..2_000).find(|_| note.step()[0].abs() > 0.9 * most);
        note.release();
        let after = heard(&mut note, 300);
        assert!(
            jump(&after) < 0.12 * loudest(&after),
            "{name} moves by {} of {}",
            jump(&after),
            loudest(&after)
        );
        assert!(note.is_over(), "{name}");
    }
}

const STILL: Knobs = Knobs {
    level: 1.0,
    pitch: 0.0,
    filter: 0.0,
    resonance: 1.0,
    index: 1.0,
    detune: 1.0,
    drive: 1.0,
    position: 0.0,
    air: 1.0,
    bar: 2.0,
};

#[test]
fn a_turned_knob_is_heard_and_does_not_click() {
    let dark: Settings = &[("filter.frequency", 400.0.into())];
    let long: Settings = &[("envelope.sustain", 1.0.into())];
    let slow: Settings = &[("envelope.decay", 60.0.into())];
    let filter = |filter| Knobs { filter, ..STILL };
    let resonance = |resonance| Knobs { resonance, ..STILL };
    let level = |level| Knobs { level, ..STILL };
    let pitch = |pitch| Knobs { pitch, ..STILL };
    let detune = Knobs {
        detune: 3.0,
        ..STILL
    };
    let index = Knobs {
        index: 3.0,
        ..STILL
    };
    let drive = Knobs {
        drive: 4.0,
        ..STILL
    };
    let position = Knobs {
        position: -0.4,
        ..STILL
    };
    let air = Knobs { air: 2.0, ..STILL };
    let fitted = of_sound(tone(48_000), &[("fit", 1.0.into()), ("loop", true.into())]);
    for (name, instrument, knobs) in [
        ("synth", named("synth", dark), filter(3.0)),
        ("synth", named("synth", dark), resonance(4.0)),
        ("bass-303", named("bass-303", long), resonance(4.0)),
        ("bass-303", named("bass-303", long), resonance(0.0)),
        ("supersaw", named("supersaw", &[]), detune),
        ("fmsynth", named("fmsynth", long), index),
        ("hammond", named("hammond", &[]), level(0.2)),
        ("hammond", named("hammond", &[]), level(4.0)),
        ("hammond", named("hammond", &[]), pitch(7.0)),
        ("bass808", named("bass808", slow), drive),
        ("bowed", named("bowed", &[]), drive),
        ("bowed", named("bowed", &[]), position),
        ("bowed", named("bowed", &[]), level(0.2)),
        ("bowed", named("bowed", &[]), pitch(7.0)),
        ("blown", named("blown", &[]), drive),
        ("blown", named("blown", &[]), air),
        ("blown", named("blown", &[]), filter(2.0)),
        ("blown", named("blown", &[]), pitch(-7.0)),
        ("rain", named("rain", &[]), drive),
        ("rain", named("rain", &[]), detune),
        ("rain", named("rain", &[]), level(0.2)),
        ("rain", named("rain", &[]), filter(-2.0)),
        ("rain", named("rain", &[]), pitch(-7.0)),
        ("a fitted sound", fitted, pitch(7.0)),
    ] {
        let mut note = a3(&instrument);
        heard(&mut note, 24_000);
        let mut other = note.clone();
        other.turn(knobs);
        let before = heard(&mut note, 24_000);
        let after = heard(&mut other, 24_000);
        assert!(
            before[12_000..] != after[12_000..],
            "{knobs:?} is not heard"
        );
        // No rougher on its way than the sound is before or becomes.
        let usual = jump(&before).max(jump(&after[12_000..]));
        let most = jump(&after);
        assert!(
            most <= 1.15 * usual,
            "{name} {knobs:?}: {most} instead of {usual}"
        );
    }
}

/// How close the end is depends on the tempo, and so does the level near it.
#[test]
fn a_new_tempo_near_the_end_of_a_sound_does_not_click() {
    let sound = tone(48_000);
    for lock in [true, false] {
        let settings = &[
            ("fit", 1.0.into()),
            ("release", 0.5.into()),
            ("keyLock", lock.into()),
        ];
        let instrument = of_sound(sound, settings);
        for bar in [0.5, 1.0, 4.0, 8.0] {
            let mut note = LiveNote::start(&instrument, Key::default(), STILL, RATE);
            heard(&mut note, 84_000);
            let mut other = note.clone();
            other.turn(Knobs { bar, ..STILL });
            let (before, after) = (note.step()[0], other.step()[0]);
            assert!(
                (before - after).abs() < 0.001,
                "to {bar} s with lock {lock}: {before} and {after}"
            );
        }
    }
}

#[test]
fn a_knob_arrives() {
    let knobs = Knobs {
        level: 0.1,
        pitch: 200.0,
        filter: 19.0,
        resonance: 3.9,
        index: 0.0,
        detune: 4.0,
        drive: 0.3,
        position: -0.5,
        air: 2.0,
        bar: 1.0,
    };
    let mut note = a3(&named("synth", &[]));
    note.turn(knobs);
    heard(&mut note, 48_000);
    assert!(!note.is_turning);
    assert_eq!(note.now, note.wanted);
}

#[test]
fn every_knob_covers_two_thirds_of_its_way_in_20_ms() {
    let places = |motion: Motion| {
        [
            ("level", motion.level),
            ("pitch", motion.pitch),
            ("filter", motion.filter),
            ("resonance", motion.resonance),
            ("index", motion.index),
            ("detune", motion.detune),
            ("drive", motion.drive),
            ("position", motion.position),
            ("air", motion.air),
        ]
    };
    let mut note = a3(&named("blown", &[]));
    let from = places(note.now);
    note.turn(Knobs {
        level: 0.5,
        pitch: 12.0,
        filter: 1.0,
        resonance: 2.0,
        index: 2.0,
        detune: 2.0,
        drive: 2.0,
        position: -0.5,
        air: 3.0,
        bar: 2.0,
    });
    let to = places(note.wanted);
    heard(&mut note, 960);
    for (((name, now), (_, from)), (_, to)) in places(note.now).into_iter().zip(from).zip(to) {
        let covered = (now - from) / (to - from);
        assert!((covered - 0.632).abs() < 0.002, "{name}: {covered}");
    }
}

/// The loudest of some low and high keys.
fn peak(instrument: &Instrument, knobs: Knobs) -> f32 {
    [55.0, 110.0, 220.0, 400.0, 880.0, 1_760.0]
        .into_iter()
        .fold(0.0, |most, hz| {
            let mut note = LiveNote::start(instrument, at(hz), knobs, RATE);
            loudest(&heard(&mut note, 12_000)).max(most)
        })
}

/// Each of these is the level that a note may have, next to the same note with every knob as usual.
#[test]
fn no_knob_makes_a_note_much_louder() {
    let ends = |end: f32| {
        [
            (
                "pitch",
                Knobs {
                    pitch: 12.0 * end - 24.0,
                    ..STILL
                },
            ),
            (
                "filter",
                Knobs {
                    filter: 5.0 * end - 10.0,
                    ..STILL
                },
            ),
            (
                "resonance",
                Knobs {
                    resonance: end,
                    ..STILL
                },
            ),
            (
                "half the resonance",
                Knobs {
                    resonance: end / 2.0,
                    ..STILL
                },
            ),
            (
                "index",
                Knobs {
                    index: end,
                    ..STILL
                },
            ),
            (
                "detune",
                Knobs {
                    detune: end,
                    ..STILL
                },
            ),
            (
                "drive",
                Knobs {
                    drive: end,
                    ..STILL
                },
            ),
            (
                "position",
                Knobs {
                    position: end / 2.0 - 1.0,
                    ..STILL
                },
            ),
            ("air", Knobs { air: end, ..STILL }),
        ]
    };
    for (name, instrument) in all() {
        let usual = peak(&instrument, STILL);
        for end in [0.0, 4.0] {
            for (knob, turned) in ends(end) {
                let most = peak(&instrument, turned);
                // Lower keys of a hi-hat are louder anyway.
                let times = if knob == "pitch" { 2.5 } else { 1.6 };
                assert!(
                    most < times * usual,
                    "{name}: {most} with {knob} at {end}, {usual} without"
                );
            }
        }
        let most = peak(
            &instrument,
            Knobs {
                level: 4.0,
                ..STILL
            },
        );
        assert!(most <= LIMIT, "{name}: {most}");
    }
}

#[test]
fn a_filter_that_resonates_as_much_as_it_can_is_not_much_louder() {
    let ringing: [(&str, Settings, f32); 5] = [
        (
            "bass-303",
            &[("resonance", 30.0.into()), ("envelope.sustain", 1.0.into())],
            1.8,
        ),
        (
            "synth",
            &[
                ("filter.Q", 30.0.into()),
                ("filter.frequency", 440.0.into()),
            ],
            0.25,
        ),
        (
            "synth",
            &[
                ("filter.type", "highpass".into()),
                ("filter.Q", 30.0.into()),
                ("filter.frequency", 440.0.into()),
            ],
            0.25,
        ),
        ("pad", &[("filter.Q", 30.0.into())], 0.45),
        ("noise", &[("filter.Q", 30.0.into())], 0.4),
    ];
    for (name, settings, usual) in ringing {
        let instrument = named(name, settings);
        for resonance in [1.0, 1.5, 4.0] {
            let most = peak(&instrument, Knobs { resonance, ..STILL });
            assert!(
                most < 2.5 * usual && most <= LIMIT,
                "{name}: {most} at {resonance}"
            );
        }
    }
}

/// The loudness of a second, as the average of the squares.
fn power(frames: &[Frame]) -> f32 {
    let sum: f32 = frames.iter().map(|[left, _]| left * left).sum();
    sum / f32::from(u16::try_from(frames.len()).expect("a second at most"))
}

#[test]
fn a_filter_that_resonates_more_does_not_make_a_note_quiet() {
    let long: Settings = &[("envelope.sustain", 1.0.into())];
    let sharp: Settings = &[
        ("filter.Q", 12.0.into()),
        ("filter.frequency", 440.0.into()),
    ];
    for (name, settings) in [
        ("bass-303", &[] as Settings),
        ("bass-303", long),
        ("synth", sharp),
        ("wobble", &[]),
        ("pad", &[]),
    ] {
        let instrument = named(name, settings);
        for n in 0..16_u8 {
            let hz = 41.2 * (f32::from(n) / 4.0).exp2();
            let loudness = |resonance: f32| {
                let mut note =
                    LiveNote::start(&instrument, at(hz), Knobs { resonance, ..STILL }, RATE);
                10.0 * power(&heard(&mut note, 24_000)).log10()
            };
            let usual = loudness(1.0);
            for resonance in [1.5, 2.0, 2.5, 4.0] {
                let quieter = usual - loudness(resonance);
                assert!(
                    quieter < 4.0,
                    "{name} at {hz} Hz is {quieter} dB quieter at {resonance}"
                );
            }
        }
    }
}

/// What it is turned down by stands still, so the waves keep their shape.
#[test]
fn a_held_tone_that_resonates_is_not_bent() {
    let long: Settings = &[("envelope.sustain", 1.0.into())];
    let sharp: Settings = &[
        ("filter.Q", 30.0.into()),
        ("filter.frequency", 440.0.into()),
    ];
    for (name, settings, hz) in [
        ("bass-303", long, 400.0),
        ("bass-303", long, 50.0),
        ("synth", sharp, 440.0),
    ] {
        let mut note = LiveNote::start(
            &named(name, settings),
            at(hz),
            Knobs {
                resonance: 4.0,
                ..STILL
            },
            RATE,
        );
        heard(&mut note, 72_000);
        let before = note.reins.held;
        assert!(before < 0.9, "{name}: {before}");
        for _ in 0..24_000 {
            note.step();
            assert!(
                (note.reins.held / before - 1.0).abs() < 2e-3,
                "{name}: {} after {before}",
                note.reins.held
            );
        }
    }
}

#[test]
fn a_resonance_that_is_turned_down_fast_does_not_surge() {
    let settings = &[
        ("filter.Q", 30.0.into()),
        ("filter.frequency", 440.0.into()),
    ];
    let mut note = LiveNote::start(
        &named("synth", settings),
        at(440.0),
        Knobs {
            resonance: 4.0,
            ..STILL
        },
        RATE,
    );
    let before = loudest(&heard(&mut note, 48_000)[24_000..]);
    note.turn(Knobs {
        resonance: 0.0,
        ..STILL
    });
    let after = heard(&mut note, 24_000);
    assert!(
        loudest(&after) < 1.05 * before,
        "{} after {before}",
        loudest(&after)
    );
    let [soon, late] = [&after[7_200..9_600], &after[21_600..]].map(loudest);
    assert!(soon > 0.8 * late, "{soon} before {late}");
}

/// Otherwise a soft note would ring as loud as a hard one.
#[test]
fn a_softer_note_is_held_back_at_a_lower_level() {
    let ringing: [(&str, Settings, f32); 2] = [
        ("bass-303", &[("envelope.sustain", 1.0.into())], 2.1),
        (
            "synth",
            &[
                ("filter.Q", 30.0.into()),
                ("filter.frequency", 440.0.into()),
            ],
            0.4,
        ),
    ];
    for (name, settings, full) in ringing {
        for (velocity, level) in [(0.5, 1.0), (1.0, 0.5), (0.5, 0.5)] {
            let key = Key {
                velocity,
                ..at(400.0)
            };
            let knobs = Knobs {
                level,
                resonance: 4.0,
                ..STILL
            };
            let mut note = LiveNote::start(&named(name, settings), key, knobs, RATE);
            let most = loudest(&heard(&mut note, 48_000)) / (velocity * level * full);
            assert!(
                (1.0..1.2).contains(&most),
                "{name}: {most} at {velocity} and {level}"
            );
        }
    }
}

#[test]
fn a_filter_stops_at_30_decibels() {
    for (times, own, wanted) in [
        (4.0, None, 4.0),
        (0.0, Some(12.0), 0.0),
        (1.0, Some(12.0), 1.0),
        (2.0, Some(12.0), 2.0),
        (4.0, Some(12.0), 2.5),
        (0.5, Some(30.0), 0.5),
        (4.0, Some(-20.0), 1.5),
        (3.0, Some(0.0), 3.0),
    ] {
        let found = reined(times, own);
        assert!(
            (found - wanted).abs() < 1e-5,
            "{found} for {times} of {own:?}"
        );
    }
    let mut note = a3(&named("bass-303", &[]));
    note.turn(Knobs {
        resonance: 4.0,
        ..STILL
    });
    assert!((note.wanted.resonance - 2.5).abs() < 1e-5);
}

#[test]
fn a_level_bends_from_where_it_starts_to_be_too_high() {
    let room = MOST - FULL;
    for (peak, wanted) in [
        (FULL, FULL),
        (FULL + 0.01, FULL + 0.009_86),
        (FULL + room, MOST - 0.367_88 * room),
        (100.0, MOST),
    ] {
        assert!(
            (bent(peak, FULL) - wanted).abs() < 1e-4,
            "{} at {peak}",
            bent(peak, FULL)
        );
    }
}

#[test]
fn a_step_covers_a_share_of_the_way_and_the_last_one_all_of_it() {
    assert!((closer(1.0, 3.0, 0.25) - 1.5).abs() < 1e-6);
    assert_eq!(closer(1e-3, 1e-3 + 5e-7, 0.5), 1e-3 + 5e-7);
    assert!((faster(1e-5, 3e-5, 0.25) - 1.5e-5).abs() < 1e-12);
    assert_eq!(faster(1e-5, 1e-5 + 1e-12, 0.5), 1e-5 + 1e-12);
}

#[test]
fn a_note_as_usual_is_not_held_back() {
    for (name, instrument) in all() {
        for octave in 0..8_u8 {
            for step in [0.0, 1.0, 2.0] {
                let hz = 27.5 * (f32::from(octave) + step / 3.0).exp2();
                let mut note = LiveNote::start(&instrument, at(hz), STILL, RATE);
                let most = loudest(&heard(&mut note, 12_000));
                assert!(most < FULL, "{name} at {hz} Hz: {most}");
                assert!(note.reins.held >= 1.0);
            }
        }
    }
}

#[test]
fn a_note_that_is_too_loud_is_turned_down_without_an_edge_and_comes_back() {
    let sine = named("synth", &[("wave", "sine".into())]);
    let loud = Knobs {
        level: 4.0,
        ..STILL
    };
    let hard = Key {
        velocity: 4.0,
        ..at(220.0)
    };
    let mut note = LiveNote::start(&sine, hard, loud, RATE);
    let frames = heard(&mut note, 24_000);
    let most = loudest(&frames);
    assert!((FULL..=LIMIT).contains(&most), "{most}");
    // A sine of this height moves by less than this from sample to sample.
    let step = MOST * std::f32::consts::TAU * 220.0 / RATE;
    assert!(jump(&frames[4_800..]) < 1.1 * step);
    note.turn(STILL);
    heard(&mut note, 19_200);
    assert!(
        note.reins.held > 0.95,
        "still at {} after 0.4 seconds",
        note.reins.held
    );
    heard(&mut note, 72_000);
    assert_eq!(note.reins.held, 1.0);
}

#[test]
fn a_note_that_is_cut_off_fades_evenly_in_3_ms() {
    let level = of_sound(Sound::new(vec![[0.5; 2]; 4_800]), &[("loop", true.into())]);
    for velocity in [1.0, 4.0] {
        let key = Key {
            velocity,
            ..Key::default()
        };
        let mut note = LiveNote::start(
            &level,
            key,
            Knobs {
                level: 4.0,
                ..STILL
            },
            RATE,
        );
        let full = heard(&mut note, 2_000)[1_999][0];
        note.cut();
        for n in 0..144_u8 {
            let wanted = full * (1.0 - f32::from(n) / 144.0);
            let now = note.step()[0];
            assert!((now - wanted).abs() < 0.01 * full, "{now} at {n}");
        }
        heard(&mut note, 2);
        assert!(note.is_over());
    }
    for (name, instrument) in all() {
        let mut note = a3(&instrument);
        heard(&mut note, 2_000);
        note.cut();
        heard(&mut note, 146);
        assert!(note.is_over(), "{name}");
    }
}

/// Too high to be heard is not over: the string still moves.
#[test]
fn a_note_that_is_bent_out_of_hearing_comes_back() {
    for name in [
        "piano",
        "guitar",
        "rhodes",
        "clavinet",
        "hammond",
        "synth",
        "trumpet",
        "fmsynth",
        "fm6",
        "bowed",
        "blown",
        "stringmachine",
    ] {
        for (hz, rate) in [(3_520.0, 44_100.0), (880.0, 8_000.0)] {
            let mut note = LiveNote::start(&named(name, &[]), at(hz), STILL, rate);
            heard(&mut note, 1_000);
            note.turn(Knobs {
                pitch: 36.0,
                ..STILL
            });
            heard(&mut note, 4_000);
            assert!(!note.is_over(), "{name} at {rate}");
            note.turn(STILL);
            let after = loudest(&heard(&mut note, 4_000));
            assert!(after > 1e-3, "{name} at {rate}: {after}");
        }
    }
}

#[test]
fn a_harder_hit_is_louder_and_a_drum_follows_the_key() {
    let kick = named("kick909", &[]);
    let hit = |key: Key| heard(&mut LiveNote::start(&kick, key, STILL, RATE), 9_600);
    let usual = hit(Key::default());
    let soft = hit(Key {
        velocity: 0.5,
        ..Key::default()
    });
    assert!((loudest(&soft) - 0.5 * loudest(&usual)).abs() < 1e-3);
    let own = kick.kind.own_pitch().expect("a pitch");
    assert_eq!(hit(at(own)), usual);
    assert_ne!(hit(at(2.0 * own)), usual);
}

#[test]
fn twelve_semitones_are_an_octave() {
    let sine = named("synth", &[("wave", "sine".into())]);
    let waves = |knobs: Knobs| {
        let mut note = LiveNote::start(&sine, at(220.0), knobs, RATE);
        heard(&mut note, 48_000)
            .windows(2)
            .filter(|two| two[0][0] < 0.0 && two[1][0] >= 0.0)
            .count()
    };
    for (pitch, wanted) in [(0.0, 220), (12.0, 440), (-12.0, 110), (24.0, 880)] {
        let found = waves(Knobs { pitch, ..STILL });
        assert!(found.abs_diff(wanted) <= 1, "{found} waves at {pitch}");
    }
}

#[test]
fn a_sound_plays_to_its_end_and_one_that_goes_round_until_it_is_let_go() {
    let whole = of_sound(tone(4_800), &[]);
    let mut note = LiveNote::start(&whole, Key::default(), STILL, RATE);
    note.release();
    heard(&mut note, 4_000);
    assert!(!note.is_over());
    heard(&mut note, 1_000);
    assert!(note.is_over());
    let round = of_sound(tone(4_800), &[("loop", true.into())]);
    let mut note = LiveNote::start(&round, Key::default(), STILL, RATE);
    assert!(loudest(&heard(&mut note, 48_000)[40_000..]) > 0.1);
    note.release();
    heard(&mut note, 480);
    assert!(note.is_over());
}

#[test]
fn a_fitted_sound_lasts_the_bars_that_were_asked_for() {
    for (fit, bar, wanted) in [(1.0, 1.0, 48_000), (0.5, 3.0, 72_000), (2.0, 0.25, 24_000)] {
        for lock in [true, false] {
            let settings = &[("fit", fit.into()), ("keyLock", lock.into())];
            let instrument = of_sound(beats(), settings);
            let knobs = Knobs { bar, ..STILL };
            let mut note = LiveNote::start(&instrument, Key::default(), knobs, RATE);
            let found = length(&mut note, 100_000);
            assert!(found.abs_diff(wanted) < 5, "{found} instead of {wanted}");
        }
    }
    // Half of it at one tempo, and the other half at one that is twice as slow.
    let instrument = of_sound(beats(), &[("fit", 1.0.into())]);
    let mut note = LiveNote::start(
        &instrument,
        Key::default(),
        Knobs { bar: 1.0, ..STILL },
        RATE,
    );
    heard(&mut note, 24_000);
    note.turn(STILL);
    let found = length(&mut note, 100_000);
    assert!(found.abs_diff(48_000) < 1_500, "{found}");
}

#[test]
fn the_longest_release_takes_a_minute_at_every_sample_rate() {
    for rate in [22_050.0, 192_000.0, 1e9] {
        for name in [
            "synth",
            "bass-303",
            "pad",
            "bowed",
            "blown",
            "rain",
            "stringmachine",
        ] {
            let instrument = named(name, &[("envelope.release", 60.0.into())]);
            let mut note = LiveNote::start(&instrument, at(220.0), STILL, rate);
            let real = note.sample_rate;
            heard(&mut note, 5_000);
            note.release();
            let most = 70 * 192_000;
            let samples = u32::try_from(length(&mut note, most)).expect("a minute");
            let seconds = f64::from(samples) / f64::from(real);
            assert!(
                (58.5..61.5).contains(&seconds),
                "{name}: {seconds} at {rate}"
            );
        }
    }
}

#[derive(Clone, Debug)]
enum Act {
    Play(usize),
    Turn(Knobs),
    Release,
    Cut,
}

pub(super) fn knobs() -> impl Strategy<Value = Knobs> {
    let any = || prop_oneof![4 => -5.0_f32..5.0, 1 => any::<f32>()];
    (
        (any(), any(), any(), any(), any()),
        (any(), any(), any(), any(), any()),
    )
        .prop_map(
            |((level, pitch, filter, resonance, index), (detune, drive, position, air, bar))| {
                Knobs {
                    level,
                    pitch,
                    filter,
                    resonance,
                    index,
                    detune,
                    drive,
                    position,
                    air,
                    bar,
                }
            },
        )
}

fn act() -> impl Strategy<Value = Act> {
    prop_oneof![
        6 => (0_usize..700).prop_map(Act::Play),
        4 => knobs().prop_map(Act::Turn),
        1 => Just(Act::Release),
        1 => Just(Act::Cut),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { failure_persistence: None, ..ProptestConfig::with_cases(300) })]

    #[test]
    fn calls_in_any_order_do_no_harm(
        which in 0..Instrument::names().len() + 2,
        hz in 1.0_f32..20_000.0,
        velocity in 0.0_f32..4.0,
        rate in prop_oneof![Just(8_000.0_f32), Just(RATE), Just(192_000.0)],
        first in knobs(),
        acts in prop::collection::vec(act(), 1..24),
    ) {
        let instrument = match Instrument::names().get(which) {
            Some(name) => named(name, &[]),
            None => of_sound(beats(), &[
                ("fit", 0.25.into()),
                ("loop", (which % 2 == 0).into()),
            ]),
        };
        let key = Key { hz: Some(hz), velocity, seed: 3 };
        let mut note = LiveNote::start(&instrument, key, first, rate);
        for act in acts {
            let was_over = note.is_over();
            match act {
                Act::Turn(knobs) => note.turn(knobs),
                Act::Release => note.release(),
                Act::Cut => {
                    note.cut();
                    heard(&mut note, 600);
                    prop_assert!(note.is_over());
                }
                Act::Play(samples) => {
                    let most = loudest(&heard(&mut note, samples));
                    prop_assert!(most <= LIMIT, "{most}");
                    prop_assert!(!was_over || most <= 0.0);
                }
            }
            prop_assert!(!was_over || note.is_over());
        }
    }
}

#[test]
fn wild_values_do_no_harm() {
    for (name, instrument) in all() {
        for wild in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, -1.0, 0.0, 1e30] {
            let knobs = Knobs {
                level: wild,
                pitch: wild,
                filter: wild,
                resonance: wild,
                index: wild,
                detune: wild,
                drive: wild,
                position: wild,
                air: wild,
                bar: wild,
            };
            let key = Key {
                hz: Some(wild),
                velocity: wild,
                seed: u32::MAX,
            };
            for (knobs, rate) in [(knobs, RATE), (STILL, wild)] {
                let mut note = LiveNote::start(&instrument, key, knobs, rate);
                let mut frames = heard(&mut note, 400);
                note.turn(STILL);
                frames.extend(heard(&mut note, 400));
                note.turn(knobs);
                note.release();
                frames.extend(heard(&mut note, 400));
                let most = loudest(&frames);
                assert!(
                    frames.iter().flatten().all(|x| x.is_finite()) && most <= LIMIT,
                    "{name} with {wild}: {most}"
                );
            }
        }
    }
}
