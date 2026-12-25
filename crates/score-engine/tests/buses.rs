//! Tracks that play into buses, and send to them.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "a failure here is a failed test"
)]
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::needless_pass_by_value,
    clippy::unnecessary_box_returns,
    reason = "small known numbers, and helpers that read like a plan"
)]

mod common;

use common::{SAMPLE_RATE, at, bar, frames, peak, plan, track};
use score_engine::{Engine, Sounds, prepare};
use serde_json::{Value, json};

const BAR: usize = 96_000;

/// Quiet enough for the limiter, also several at once.
fn blip(id: &str, routes: Value) -> Value {
    let envelope = json!({ "attack": 0.002, "decay": 0.02, "sustain": 0, "release": 0 });
    let params = json!({ "wave": "sine", "envelope": envelope });
    let notes = json!([{ "beat": 0, "frequency": 440 }, { "beat": 2, "frequency": 330 }]);
    with(track(id, "synth", params, notes), routes)
}

fn bus(id: &str, settings: Value) -> Value {
    with(track(id, "bus", json!({}), json!([])), settings)
}

fn with(mut track: Value, settings: Value) -> Value {
    if track["instrument"] == "synth" {
        track["gain"] = json!(0.2);
    }
    for (name, value) in settings.as_object().expect("settings") {
        track[name] = value.clone();
    }
    track
}

fn delay(time: f32) -> Value {
    json!([{ "effect": "delay", "params": { "time": time, "feedback": 0, "mix": 1 } }])
}

/// Left channel of a song given bar by bar.
fn song(bars: Vec<Vec<Value>>) -> Vec<f32> {
    let mut bars = (0..)
        .zip(bars)
        .map(|(number, tracks)| bar(&plan(number, tracks)));
    let engine = Engine::new(bars.next().expect("a first bar"), SAMPLE_RATE);
    let (first, engine) = frames(engine, BAR);
    let (sound, _) = bars.fold((first, engine), |(done, engine), next| {
        let (new, engine) = frames(engine.next_bar(Some(next)).0, BAR);
        ([done, new].concat(), engine)
    });
    sound.iter().map(|frame| frame[0]).collect()
}

fn assert_same(heard: &[f32], expected: &[f32]) {
    assert_eq!(heard.len(), expected.len());
    let worst = heard
        .iter()
        .zip(expected)
        .enumerate()
        .max_by(|(_, (a, b)), (_, (c, d))| (*a - *b).abs().total_cmp(&(*c - *d).abs()))
        .expect("a sample");
    let (place, (heard, expected)) = worst;
    assert!(
        (heard - expected).abs() < 1e-5,
        "{heard}, not {expected}, at sample {place}"
    );
}

#[test]
fn a_track_sounds_the_same_through_a_bus_that_does_nothing() {
    let direct = song(vec![vec![blip("a", json!({}))]]);
    let through = song(vec![vec![
        blip("a", json!({ "out": "all" })),
        bus("all", json!({})),
    ]]);
    assert!(peak(&direct) > 0.1);
    assert_same(&through, &direct);
}

/// A song moves the settings of a part to a bus when the part gets a layer.
#[test]
fn settings_sound_the_same_on_a_track_and_on_a_bus_it_plays_into() {
    let settings = json!({
        "gain": 0.3,
        "pan": -0.4,
        "fade": { "from": 0.2, "to": 0.9 },
        "effects": [
            { "effect": "distortion", "params": { "amount": 0.5 } },
            { "effect": "delay", "params": { "time": 0.3, "feedback": 0.4, "mix": 0.5 } },
        ],
        "movement": [{
            "setting": "level", "low": 0.2, "high": 1,
            "source": { "shape": "sine", "phase": 0.25, "turns": 4 },
        }],
    });
    let direct = song(vec![vec![blip("a", settings.clone())]]);
    let through = song(vec![vec![
        blip("a", json!({ "out": "all", "gain": 1 })),
        bus("all", settings),
    ]]);
    assert!(peak(&direct) > 0.05);
    assert_same(&through, &direct);
}

#[test]
fn a_send_adds_to_the_track_after_its_level() {
    let direct = song(vec![vec![blip("a", json!({}))]]);
    let sends = json!([{ "to": "echo", "amount": 0.25 }]);
    let sent = song(vec![vec![
        blip("a", json!({ "sends": sends })),
        bus("echo", json!({ "effects": delay(0.3) })),
    ]]);
    let expected: Vec<f32> = (0..BAR)
        .map(|n| direct[n] + 0.25 * n.checked_sub(at(0.3)).map_or(0.0, |n| direct[n]))
        .collect();
    assert_same(&sent, &expected);
}

#[test]
fn the_level_of_a_bus_is_the_level_of_everything_in_it() {
    let tracks = |routes: Value| vec![blip("a", routes.clone()), blip("b", routes)];
    let direct = song(vec![tracks(json!({}))]);
    let mut grouped = tracks(json!({ "out": "all" }));
    grouped.push(bus("all", json!({ "gain": 0.5 })));
    let half: Vec<f32> = direct.iter().map(|x| x * 0.5).collect();
    assert_same(&song(vec![grouped]), &half);
}

#[test]
fn a_bus_can_play_into_another() {
    let direct = song(vec![vec![blip("a", json!({}))]]);
    let nested = song(vec![vec![
        blip("a", json!({ "out": "inner" })),
        bus("inner", json!({ "gain": 0.5, "out": "outer" })),
        bus("outer", json!({ "gain": 0.5 })),
    ]]);
    let quarter: Vec<f32> = direct.iter().map(|x| x * 0.25).collect();
    assert_same(&nested, &quarter);
}

#[test]
fn a_bus_ducks_and_moves_like_a_track() {
    let ducked =
        json!({ "sources": ["a"], "amount": 1, "attack": 0, "release": 0.4, "rises": false });
    let heard = song(vec![vec![
        blip("a", json!({ "sends": [{ "to": "echo", "amount": 1 }] })),
        bus("echo", json!({ "effects": delay(0.05), "duck": ducked })),
    ]]);
    let free = song(vec![vec![
        blip("a", json!({ "sends": [{ "to": "echo", "amount": 1 }] })),
        bus("echo", json!({ "effects": delay(0.05) })),
    ]]);
    let echo = at(0.05)..at(0.08);
    assert!(peak(&heard[echo.clone()]) < 0.5 * peak(&free[echo]));
    let away = json!([{ "setting": "level", "low": 0, "high": 0, "source": { "points": [0, 0] } }]);
    let silent = song(vec![vec![
        blip("a", json!({ "out": "all" })),
        bus("all", json!({ "movement": away })),
    ]]);
    assert!(peak(&silent[at(0.01)..]) < 1e-6);
}

#[test]
fn echoes_in_a_bus_outlive_the_track_and_the_bus() {
    let sending = || blip("a", json!({ "sends": [{ "to": "echo", "amount": 1 }] }));
    let echo = || bus("echo", json!({ "effects": delay(1.7) }));
    // The note on the third beat echoes in the next bar.
    let echoed = at(2.7)..at(2.75);
    let kept = song(vec![vec![sending(), echo()], vec![echo()]]);
    assert!(peak(&kept[echoed.clone()]) > 0.05);
    let gone = song(vec![vec![sending(), echo()], vec![]]);
    assert_same(&gone[echoed.clone()], &kept[echoed]);
}

#[test]
fn a_track_that_rings_out_stays_in_its_bus() {
    let held = |routes: Value| {
        let params = json!({ "wave": "sine", "envelope": { "sustain": 1, "release": 0.5 } });
        let notes = json!([{ "beat": 0, "frequency": 117.3, "seconds": 1.9 }]);
        with(track("a", "synth", params, notes), routes)
    };
    let quiet = || bus("all", json!({ "gain": 0.5 }));
    let grouped = song(vec![
        vec![held(json!({ "out": "all" })), quiet()],
        vec![quiet()],
    ]);
    let direct = song(vec![vec![held(json!({}))], vec![]]);
    let half: Vec<f32> = direct.iter().map(|x| x * 0.5).collect();
    assert!(peak(&half[BAR..BAR + 4_800]) > 0.01);
    assert_same(&grouped, &half);
}

#[test]
fn a_new_amount_does_not_click() {
    let sent = |amount: f32, notes: bool| {
        let params = json!({ "wave": "sine", "envelope": { "sustain": 1 } });
        let note = json!([{ "beat": 0, "frequency": 117.3, "seconds": 3.9 }]);
        let notes = if notes { note } else { json!([]) };
        let sends = json!({ "sends": [{ "to": "all", "amount": amount }] });
        vec![
            with(track("a", "synth", params, notes), sends),
            bus("all", json!({})),
        ]
    };
    let heard = song(vec![sent(0.0, true), sent(1.0, false)]);
    let jump = |range: std::ops::Range<usize>| {
        heard[range]
            .windows(2)
            .fold(0.0_f32, |most, two| most.max((two[1] - two[0]).abs()))
    };
    // Twice as loud afterwards, and no step on the way there.
    let after = jump(BAR + 2_000..BAR + 20_000);
    assert!(after > 1.8 * jump(BAR - 20_000..BAR - 10));
    assert!(jump(BAR - 10..BAR + 500) < 1.6 * after);
}

#[test]
fn names_the_buses_it_cannot_play_into() {
    let sends: Vec<_> = ["x", "late", "b1", "b2", "b3", "b4", "b5"]
        .iter()
        .map(|to| json!({ "to": to, "amount": 1 }))
        .collect();
    let tracks = ["b1", "b2", "b3", "b4", "b5"].map(|id| bus(id, json!({})));
    let early = bus("late", json!({}));
    let sending = blip("a", json!({ "out": "a", "sends": sends }));
    let tracks = [vec![early, sending], tracks.to_vec()].concat();
    let plan = score_plan::read_plan(&plan(0, tracks).to_string()).expect("a valid plan");
    let skipped = prepare(&plan, SAMPLE_RATE, &Sounds::new())
        .expect("a playable plan")
        .skipped;
    let skipped: Vec<_> = skipped.iter().map(ToString::to_string).collect();
    let expected = ["a", "x", "late", "b5"].map(|name| format!("a: cannot play into '{name}'"));
    assert_eq!(skipped, expected);
}

/// A quiet tone that is held over the bar line.
fn tone(id: &str, routes: Value) -> Value {
    let params =
        json!({ "wave": "sine", "envelope": { "attack": 0.05, "sustain": 1, "release": 0.05 } });
    let notes = json!([{ "beat": 0, "frequency": 117.3, "seconds": 3.8 }]);
    with(track(id, "synth", params, notes), routes)
}

/// The tone going on from the bar before.
fn held(routes: Value) -> Value {
    with(track("a", "synth", json!({}), json!([])), routes)
}

/// The largest step from one sample to the next around the bar line, and well before or after it.
fn steps(heard: &[f32]) -> [f32; 2] {
    let largest = |from: f32, to: f32| {
        let part = &heard[at(from)..at(to)];
        part.windows(2)
            .map(|pair| (pair[1] - pair[0]).abs())
            .fold(0.0, f32::max)
    };
    [
        largest(1.99, 2.02),
        largest(1.5, 1.9).max(largest(2.1, 2.5)),
    ]
}

#[test]
fn no_change_of_route_clicks() {
    let quiet = || bus("b", json!({ "gain": 0.2 }));
    let send = |to: &str| json!({ "sends": [{ "to": to, "amount": 1 }] });
    let late = json!([{ "effect": "delay", "params": { "time": 1.0, "feedback": 0, "mix": 1 } }]);
    let echoing = |routes| with(held(routes), json!({ "effects": late }));
    let short = |routes| {
        let mut short = with(tone("a", routes), json!({ "effects": late }));
        short["notes"][0]["seconds"] = json!(1.7);
        short
    };
    let edits = [
        (
            "a bus goes",
            vec![tone("a", json!({ "out": "b" })), quiet()],
            vec![held(json!({}))],
        ),
        (
            "a bus comes",
            vec![tone("a", json!({}))],
            vec![held(json!({ "out": "b" })), quiet()],
        ),
        (
            "to another bus",
            vec![
                tone("a", json!({ "out": "b" })),
                quiet(),
                bus("c", json!({})),
            ],
            vec![held(json!({ "out": "c" })), quiet(), bus("c", json!({}))],
        ),
        (
            "a bus gets louder",
            vec![tone("a", json!({ "out": "b" })), quiet()],
            vec![held(json!({ "out": "b" })), bus("b", json!({}))],
        ),
        (
            "a send goes",
            vec![tone("a", send("b")), quiet()],
            vec![held(json!({})), quiet()],
        ),
        (
            "a send comes",
            vec![tone("a", json!({})), quiet()],
            vec![held(send("b")), quiet()],
        ),
        (
            "a bus starts to send",
            vec![
                tone("a", json!({ "out": "b" })),
                quiet(),
                bus("c", json!({})),
            ],
            vec![
                held(json!({ "out": "b" })),
                with(quiet(), send("c")),
                bus("c", json!({})),
            ],
        ),
        (
            "an echo starts to send",
            vec![short(json!({})), quiet()],
            vec![echoing(send("b")), quiet()],
        ),
        (
            "track and bus go",
            vec![tone("a", json!({ "out": "b" })), quiet()],
            vec![],
        ),
        (
            "a bus in a bus goes",
            vec![
                tone("a", json!({ "out": "b" })),
                with(quiet(), json!({ "out": "c" })),
                bus("c", json!({})),
            ],
            vec![held(json!({ "out": "c" })), bus("c", json!({}))],
        ),
    ];
    for (edit, before, after) in edits {
        let [across, usual] = steps(&song(vec![before, after]));
        assert!(
            across < 2.0 * usual + 0.001,
            "{edit}: {across}, and {usual} before"
        );
    }
}

#[test]
fn buses_that_trade_places_go_on_as_they_were() {
    let quiet = || bus("b", json!({ "gain": 0.2 }));
    let first = || {
        let tone = tone("a", json!({ "out": "b" }));
        vec![
            tone,
            with(quiet(), json!({ "out": "c" })),
            bus("c", json!({})),
        ]
    };
    let held = || held(json!({ "out": "b" }));
    let stays = song(vec![first(), vec![held(), quiet(), bus("c", json!({}))]]);
    // While the way from b to c fades out, b still has to come first.
    let trades = song(vec![first(), vec![held(), bus("c", json!({})), quiet()]]);
    assert!(peak(&stays[at(2.0)..at(2.1)]) > 0.01);
    assert_same(&trades, &stays);
}

#[test]
fn a_track_that_is_removed_after_a_fade_rings_out_as_quietly_as_it_was() {
    let fading = |to: f32| {
        let fade = json!({ "fade": { "from": 1, "to": to } });
        song(vec![vec![tone("a", fade)], vec![]])
    };
    let (full, faded) = (fading(1.0), fading(0.25));
    let ringing = at(2.1)..at(2.5);
    assert!(peak(&full[ringing.clone()]) > 0.05);
    let quarter: Vec<f32> = full[ringing.clone()].iter().map(|x| x * 0.25).collect();
    assert_same(&faded[ringing], &quarter);
}

#[test]
fn a_send_that_is_taken_away_ends() {
    let direct = song(vec![vec![tone("a", json!({}))], vec![held(json!({}))]]);
    let send = json!({ "sends": [{ "to": "b", "amount": 1 }] });
    let heard = song(vec![
        vec![tone("a", send), bus("b", json!({}))],
        vec![held(json!({})), bus("b", json!({}))],
    ]);
    assert!(peak(&heard[at(1.0)..at(1.5)]) > 1.9 * peak(&direct[at(1.0)..at(1.5)]));
    assert_same(&heard[at(2.1)..], &direct[at(2.1)..]);
}

#[test]
fn every_way_out_of_a_track_can_change_at_once() {
    let names = |set: &str| (0..5).map(|n| format!("{set}{n}")).collect::<Vec<_>>();
    let into = |set: &str| {
        let names = names(set);
        let sends: Vec<_> = names[1..]
            .iter()
            .map(|to| json!({ "to": to, "amount": 1 }))
            .collect();
        json!({ "out": names[0], "sends": sends })
    };
    let with_buses = |track: Value| {
        let quiet = |id: &String| bus(id, json!({ "gain": 0.2 }));
        let buses = [names("b"), names("c")]
            .concat()
            .iter()
            .map(quiet)
            .collect();
        [vec![track], buses].concat()
    };
    let first = || with_buses(tone("a", into("b")));
    let stays = song(vec![first(), with_buses(held(into("b")))]);
    // What fades out is always made up for by what fades in.
    let moves = song(vec![first(), with_buses(held(into("c")))]);
    assert!(peak(&stays[at(2.5)..at(3.0)]) > 0.05);
    assert_same(&moves, &stays);
}

#[test]
fn a_silent_track_starts_at_the_new_level_of_its_send() {
    let sending = |amount: u8| {
        let sends = json!({ "sends": [{ "to": "b", "amount": amount }] });
        vec![blip("a", sends), bus("b", json!({}))]
    };
    let edited = song(vec![sending(0), sending(1)]);
    assert_same(&edited[BAR..], &song(vec![sending(1)]));
}

#[test]
fn a_new_bus_starts_where_its_fade_does() {
    let through = |settings: Value| {
        song(vec![vec![
            blip("a", json!({ "out": "b" })),
            bus("b", settings),
        ]])
    };
    let faded = through(json!({ "fade": { "from": 0.5, "to": 0.5 } }));
    assert_same(&faded, &through(json!({ "gain": 0.5 })));
}

#[test]
fn a_bus_that_becomes_a_track_keeps_its_echoes() {
    let first = || {
        vec![
            tone("other", json!({})),
            blip("a", json!({ "out": "b" })),
            bus("b", json!({ "effects": delay(1.7) })),
        ]
    };
    let kept = song(vec![
        first(),
        vec![bus("b", json!({ "effects": delay(1.7) }))],
    ]);
    let track = with(
        track("b", "synth", json!({}), json!([])),
        json!({ "gain": 1, "effects": delay(1.7) }),
    );
    assert!(peak(&kept[at(3.0)..at(3.2)]) > 0.01);
    assert_same(&song(vec![first(), vec![track]]), &kept);
}

#[test]
fn an_echo_that_comes_after_the_song_still_goes_through_its_bus() {
    let play = |routes: Value, gain: f32| {
        let silent = with(blip("silent", json!({})), json!({ "notes": [] }));
        let echoing = with(blip("a", routes), json!({ "effects": delay(1.7) }));
        let first = vec![silent, echoing, bus("b", json!({ "gain": gain }))];
        song(vec![first, vec![]])
    };
    let direct = play(json!({}), 1.0);
    let half: Vec<f32> = direct.iter().map(|x| x * 0.5).collect();
    assert!(peak(&half[at(2.7)..at(2.75)]) > 0.05);
    assert_same(&play(json!({ "out": "b" }), 0.5), &half);
}

#[test]
fn what_is_removed_with_its_buses_rings_out_through_them() {
    let through = |gain: f32| {
        let inner = bus("b", json!({ "gain": gain, "out": "c" }));
        let outer = bus("c", json!({ "gain": gain }));
        song(vec![
            vec![tone("a", json!({ "out": "b" })), inner, outer],
            vec![],
        ])
    };
    let quarter: Vec<f32> = through(1.0).iter().map(|x| x * 0.25).collect();
    assert!(peak(&quarter[at(2.5)..at(3.0)]) > 0.01);
    assert_same(&through(0.5), &quarter);
}

#[test]
fn a_removed_bus_plays_into_one_that_stays_without_getting_late() {
    let outer = || bus("c", json!({}));
    let inner = || bus("b", json!({ "out": "c" }));
    let kept = song(vec![
        vec![tone("a", json!({ "out": "b" })), inner(), outer()],
        vec![inner(), outer()],
    ]);
    let gone = song(vec![
        vec![tone("a", json!({ "out": "b" })), inner(), outer()],
        vec![outer()],
    ]);
    assert_same(&gone, &kept);
}

#[test]
fn an_effect_added_or_taken_away_leaves_the_others_sounding() {
    let hall = json!({ "effect": "reverb", "params": { "mix": 1, "decay": 4 } });
    let clean = json!({ "effect": "eq", "params": {} });
    let sending = || blip("a", json!({ "sends": [{ "to": "hall", "amount": 1 }] }));
    let tail = |before: Value, after: Value| {
        let heard = song(vec![
            vec![sending(), bus("hall", json!({ "effects": before }))],
            vec![bus("hall", json!({ "effects": after }))],
        ]);
        heard[at(2.05)..at(2.5)].to_vec()
    };
    let kept = tail(json!([hall]), json!([hall]));
    assert!(peak(&kept) > 0.001);
    assert_same(&tail(json!([hall]), json!([clean, hall])), &kept);
    assert_same(&tail(json!([hall]), json!([hall, clean])), &kept);
    assert_same(&tail(json!([clean, hall]), json!([hall])), &kept);
}

#[test]
fn the_way_between_two_buses_can_turn_round_while_they_ring() {
    let hall = json!([{ "effect": "reverb", "params": { "mix": 1 } }]);
    let ringing = |id: &str, more: Value| with(bus(id, json!({ "effects": hall.clone() })), more);
    let first = vec![
        tone("a", json!({ "out": "b" })),
        ringing("b", json!({ "out": "c" })),
        ringing("c", json!({})),
    ];
    let second = vec![
        held(json!({ "out": "c" })),
        ringing("c", json!({ "out": "b" })),
        ringing("b", json!({})),
    ];
    let heard = song(vec![first, second.clone(), second]);
    assert!(peak(&heard[at(2.1)..at(3.5)]) > 0.001);
    assert!(heard.iter().all(|x| x.is_finite() && x.abs() < 1.0));
    assert!(peak(&heard[at(5.5)..]) < 0.5 * peak(&heard[..at(2.0)]));
}

#[test]
fn buses_that_played_into_each_other_make_room_again() {
    let bus = |id: String, out: Option<String>| {
        let mut bus = track(&id, "bus", json!({}), json!([]));
        if let Some(out) = out {
            bus["out"] = json!(out);
        }
        bus
    };
    let fast = |number: u64, tracks: Vec<Value>| {
        let mut plan = plan(number, tracks);
        plan["bpm"] = json!(960);
        bar(&plan)
    };
    let (a, b) = (|n: u64| format!("a{n}"), |n: u64| format!("b{n}"));
    // Every time two new ones, whose way is turned round, and then both are gone.
    let mut bars = (0..100).flat_map(|n| {
        [
            vec![bus(a(n), Some(b(n))), bus(b(n), None)],
            vec![bus(b(n), Some(a(n))), bus(a(n), None)],
            vec![],
        ]
    });
    let mut engine = Engine::new(fast(0, bars.next().unwrap()), SAMPLE_RATE);
    for (number, tracks) in (1..).zip(bars) {
        engine = frames(engine, 12_000).1;
        engine = engine.next_bar(Some(fast(number, tracks))).0;
    }
    engine = frames(engine, 12_000).1;
    let kick = track("kick", "kick909", json!({}), json!([{ "beat": 0 }]));
    engine = engine.next_bar(Some(fast(300, vec![kick]))).0;
    assert!(
        frames(engine, 2_000)
            .0
            .iter()
            .any(|frame| frame[0].abs() > 0.1)
    );
}
