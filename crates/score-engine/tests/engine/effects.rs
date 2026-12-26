//! What each effect does to a sound.

use crate::common::{SAMPLE_RATE, at, bar, frames, level, peak, plan, track};
use score_engine::{Engine, MAX_TRACKS, Sounds, prepare};
use serde_json::{Value, json};

const BAR: usize = 96_000;

fn blip(effects: Value) -> Value {
    let envelope = json!({ "attack": 0.002, "decay": 0.02, "sustain": 0, "release": 0 });
    let params = json!({ "wave": "sine", "envelope": envelope });
    with_effects(
        "a",
        params,
        json!([{ "beat": 0, "frequency": 440 }]),
        effects,
    )
}

fn with_effects(id: &str, params: Value, notes: Value, effects: Value) -> Value {
    let mut track = track(id, "synth", params, notes);
    track["effects"] = effects;
    track
}

fn delay(time: f32, feedback: f32, mix: f32) -> Value {
    json!({ "effect": "delay", "params": { "time": time, "feedback": feedback, "mix": mix } })
}

fn distortion(mode: &str, amount: f32) -> Value {
    json!({ "effect": "distortion", "params": { "mode": mode, "amount": amount, "mix": 1 } })
}

/// Left channel of a song given bar by bar, each bar 2 seconds.
fn song(bars: Vec<Vec<Value>>) -> Vec<f32> {
    let prepared = |(number, tracks)| bar(&plan(number, tracks));
    let mut bars = (0..).zip(bars).map(prepared);
    let engine = Engine::new(bars.next().expect("a first bar"), SAMPLE_RATE);
    let (first, engine) = frames(engine, BAR);
    let (sound, _) = bars.fold((first, engine), |(done, engine), next| {
        let (new, engine) = frames(engine.next_bar(Some(next)).0, BAR);
        ([done, new].concat(), engine)
    });
    sound.iter().map(|frame| frame[0]).collect()
}

/// A steady 200 Hz sine through an effect.
fn tone(effect: Value) -> Vec<f32> {
    let notes = json!([{ "beat": 0, "frequency": 200, "seconds": 1.8 }]);
    let params = json!({ "wave": "sine", "envelope": { "sustain": 1 } });
    song(vec![vec![with_effects(
        "a",
        params,
        notes,
        json!([effect]),
    )]])
}

fn largest_jump(signal: &[f32]) -> f32 {
    signal
        .windows(2)
        .fold(0.0, |most, pair| most.max((pair[1] - pair[0]).abs()))
}

#[test]
fn a_delay_repeats_the_sound_quieter_each_time() {
    let heard = song(vec![vec![blip(json!([delay(0.3, 0.5, 0.5)]))]]);
    let echo = |n: usize| peak(&heard[at(0.3 * n as f32)..at(0.3 * n as f32 + 0.05)]);
    assert!((echo(1) / echo(0) - 1.0).abs() < 0.01);
    assert!((echo(2) / echo(1) - 0.5).abs() < 0.01);
    assert!((echo(3) / echo(2) - 0.5).abs() < 0.01);
    assert_eq!(peak(&heard[at(0.1)..at(0.29)]), 0.0);
}

/// The thesis for an effect: each sample follows from the dry sound and the time, and from nothing else.
#[test]
fn a_delay_is_the_sum_of_its_own_past() {
    let (time, feedback) = (0.13, 0.6_f32);
    let dry = song(vec![vec![blip(json!([]))]]);
    let wet = song(vec![vec![blip(json!([delay(time, feedback, 1.0)]))]]);
    let gap = at(time);
    for now in (0..BAR).step_by(97) {
        // y(t) = x(t - d) + f x(t - 2d) + f^2 x(t - 3d) + ...
        let expected: f32 = (1..=now / gap)
            .map(|n| feedback.powi(n as i32 - 1) * dry[now - n * gap])
            .sum();
        assert!((wet[now] - expected).abs() < 1e-5, "sample {now}");
    }
}

#[test]
fn a_mix_of_zero_leaves_the_sound_alone() {
    let plain = song(vec![vec![blip(json!([]))]]);
    assert!(plain == song(vec![vec![blip(json!([delay(0.3, 0.5, 0.0)]))]]));
}

#[test]
fn echoes_carry_over_bar_lines_and_outlive_their_track() {
    let track = || blip(json!([delay(0.7, 0.8, 0.5)]));
    let silent = |track: Value| {
        let mut track = track;
        track["notes"] = json!([]);
        track
    };
    let fifth = at(3.5)..at(3.55);
    let kept = song(vec![vec![track()], vec![silent(track())]]);
    assert!(peak(&kept[fifth.clone()]) > 0.05);
    let removed = song(vec![vec![track()], vec![]]);
    assert!(removed[..at(3.9)] == kept[..at(3.9)]);
}

#[test]
fn echoes_end() {
    let empty = Vec::new;
    let heard = song(vec![
        vec![blip(json!([delay(0.1, 0.3, 0.5)]))],
        empty(),
        empty(),
    ]);
    assert_eq!(peak(&heard[2 * BAR..]), 0.0);
}

#[test]
fn a_new_track_does_not_inherit_echoes() {
    let first = blip(json!([delay(0.7, 0.9, 0.5)]));
    let other = with_effects("b", json!({}), json!([]), json!([delay(0.7, 0.9, 0.5)]));
    let alone = song(vec![vec![first.clone()], vec![]]);
    assert!(song(vec![vec![first], vec![other]]) == alone);
}

#[test]
fn a_new_track_starts_clean_even_when_every_other_place_still_echoes() {
    let full = |name: &str, notes: Value, effects: Value| {
        let track = |n| {
            with_effects(
                &format!("{name}{n}"),
                json!({}),
                notes.clone(),
                effects.clone(),
            )
        };
        (0..MAX_TRACKS).map(track).collect::<Vec<_>>()
    };
    let once = json!([{ "beat": 0, "frequency": 440, "seconds": 0.1 }]);
    let echo = json!([delay(0.7, 0.9, 0.5)]);
    // The last tracks take the places of the first ones, which do or do not echo.
    let last_bar = |first: Value| {
        let heard = song(vec![
            full("a", first, echo.clone()),
            full("b", once.clone(), echo.clone()),
            full("c", once.clone(), echo.clone()),
        ]);
        heard[2 * BAR..].to_vec()
    };
    // Tracks are added up in another order, so the last digits may differ.
    let furthest = last_bar(once.clone())
        .iter()
        .zip(last_bar(json!([])))
        .fold(0.0_f32, |most, (a, b)| most.max((a - b).abs()));
    assert!(furthest < 1e-4, "{furthest}");
}

#[test]
fn changing_effects_while_they_sound_does_not_click() {
    // At this pitch the bar line falls in the middle of a wave, where a jump would show.
    let held = |effects: Value| {
        let params =
            json!({ "wave": "sine", "envelope": { "attack": 0.05, "sustain": 1, "release": 1.5 } });
        with_effects(
            "a",
            params,
            json!([{ "beat": 0, "frequency": 117.3, "seconds": 2.0 }]),
            effects,
        )
    };
    let quiet = |effects: Value| {
        let mut track = held(effects);
        track["notes"] = json!([]);
        track
    };
    let before = json!([delay(0.3, 0.6, 0.5)]);
    let edits = [
        json!([]),
        json!([delay(0.41, 0.6, 0.5)]),
        json!([delay(2.5, 0.2, 0.9)]),
        json!([distortion("soft", 0.2), delay(0.3, 0.6, 0.5)]),
    ];
    for edit in edits {
        let heard = song(vec![vec![held(before.clone())], vec![quiet(edit.clone())]]);
        let around =
            largest_jump(&heard[at(1.0)..at(1.9)]).max(largest_jump(&heard[at(2.03)..at(2.25)]));
        let change = largest_jump(&heard[at(1.99)..at(2.02)]);
        assert!(
            change < 1.5 * around,
            "{change} against {around} after {edit}"
        );
    }
}

/// A click is a sharp bend in the wave, even where the wave does not jump.
#[test]
fn turning_an_effect_bends_a_tone_hardly_more_than_the_tone_itself() {
    let reverb = |params: Value| json!({ "effect": "reverb", "params": params });
    let warm = |mix: f32| json!({ "effect": "saturation", "params": { "mix": mix } });
    let chorus = |params: Value| json!({ "effect": "chorus", "params": params });
    let flanger = |params: Value| json!({ "effect": "flanger", "params": params });
    let phaser = |params: Value| json!({ "effect": "phaser", "params": params });
    let ceiling = |level: i8| json!({ "effect": "limiter", "params": { "ceiling": level } });
    // These bend the tone more, or make it louder, once they are turned. They are compared with that too.
    let bending = [
        (warm(0.1), warm(0.9)),
        (ceiling(-40), ceiling(-30)),
        (
            phaser(json!({})),
            phaser(json!({ "rate": 2, "depth": 0.9, "stages": 9, "feedback": 0.8 })),
        ),
        (
            flanger(json!({})),
            flanger(json!({ "rate": 2, "depth": 0.9, "feedback": 0.8 })),
        ),
        (
            chorus(json!({})),
            chorus(json!({ "rate": 3, "depth": 0.9, "voices": 4 })),
        ),
    ];
    let plain = [
        (warm(0.9), warm(0.1)),
        (ceiling(-30), ceiling(-40)),
        (phaser(json!({ "mix": 0 })), phaser(json!({ "mix": 0.5 }))),
        (flanger(json!({ "mix": 0 })), flanger(json!({ "mix": 0.5 }))),
        (chorus(json!({ "mix": 0 })), chorus(json!({ "mix": 0.5 }))),
        (delay(0.5, 0.2, 0.2), delay(0.5, 0.7, 0.2)),
        (delay(0.5, 0.2, 0.2), delay(0.31, 0.2, 0.2)),
        (delay(0.5, 0.2, 0.2), delay(0.5, 0.2, 0.6)),
        (reverb(json!({ "mix": 0.2 })), reverb(json!({ "mix": 0.6 }))),
        (reverb(json!({ "decay": 1 })), reverb(json!({ "decay": 4 }))),
        (
            reverb(json!({ "size": 0.3, "decay": 2 })),
            reverb(json!({ "size": 0.8, "decay": 2 })),
        ),
    ];
    let turns = bending
        .map(|turn| (turn, true))
        .into_iter()
        .chain(plain.map(|turn| (turn, false)));
    for ((before, after), is_bending) in turns {
        // One long note, which plays on over the bar line. There it is near the top of a wave, where a jump of its
        // level shows.
        let held = |notes: Value, effect: &Value| {
            let params = json!({ "wave": "sine", "envelope": { "attack": 0.1, "sustain": 1 } });
            with_effects("a", params, notes, json!([effect]))
        };
        let note = json!([{ "beat": 0, "frequency": 220.1, "seconds": 3.8 }]);
        let heard = song(vec![
            vec![held(note, &before)],
            vec![held(json!([]), &after)],
        ]);
        let bend = |part: &[f32]| {
            part.windows(3).fold(0.0_f32, |most, x| {
                most.max((x[2] - 2.0 * x[1] + x[0]).abs())
            })
        };
        let mut still = bend(&heard[at(1.5)..at(1.99)]);
        if is_bending {
            still = still.max(bend(&heard[at(2.8)..at(3.3)]));
        }
        let change = bend(&heard[at(1.99)..at(2.3)]) / still;
        assert!(change < 2.0, "{change} from {before} to {after}");
    }
}

#[test]
fn stages_of_a_phaser_that_come_back_bring_no_old_sound() {
    let phaser = |stages: u8| {
        let params = json!({ "stages": stages, "rate": 0, "depth": 1, "feedback": 0, "mix": 1 });
        json!([{ "effect": "phaser", "params": params }])
    };
    let held = |notes: Value, stages: u8| {
        let params = json!({ "wave": "sine", "envelope": { "attack": 0.01, "sustain": 1, "release": 0.01 } });
        vec![with_effects("a", params, notes, phaser(stages))]
    };
    let note = |level: f32, seconds: f32| json!([{ "beat": 0, "frequency": 220, "seconds": seconds, "level": level }]);
    // The second bar still has some of the first note, so that it uses two stages for a while.
    let heard = song(vec![
        held(note(1.0, 2.5), 12),
        held(json!([]), 2),
        held(note(0.01, 1.0), 12),
    ]);
    let loudest = |part: &[f32]| part.iter().fold(0.0_f32, |most, x| most.max(x.abs()));
    let [first, last] = [at(1.0)..at(2.0), at(4.0)..at(5.0)].map(|part| loudest(&heard[part]));
    assert!(last < first * 0.05, "{last} after {first}");
}

#[test]
fn a_repeated_bar_keeps_its_effects() {
    let effects = json!([delay(0.3, 0.5, 0.5)]);
    let first = bar(&plan(0, vec![blip(json!([]))]));
    let second = bar(&plan(1, vec![blip(effects)]));
    let (_, engine) = frames(Engine::new(first, SAMPLE_RATE), BAR);
    let (once, engine) = frames(engine.next_bar(Some(second)).0, BAR);
    let (again, _) = frames(engine.next_bar(None).0, BAR);
    let echo = |frames: &[[f32; 2]]| {
        frames[at(0.3)..at(0.35)]
            .iter()
            .fold(0.0_f32, |most, frame| most.max(frame[0].abs()))
    };
    assert!(echo(&once) > 0.1 && echo(&again) > 0.1);
}

#[test]
fn distortion_adds_overtones_and_more_of_them_with_amount() {
    for mode in ["soft", "hard", "foldback"] {
        let third = |amount: f32| {
            let heard = tone(distortion(mode, amount));
            let steady = &heard[at(0.2)..at(1.2)];
            level(steady, 600.0) / level(steady, 200.0)
        };
        assert!(third(0.0) < 0.001, "{mode} at 0: {}", third(0.0));
        assert!(third(0.2) > 0.02, "{mode} at 0.2: {}", third(0.2));
        assert!(third(0.6) > third(0.2), "{mode}");
    }
}

#[test]
fn distortion_adds_few_false_tones() {
    // 5 kHz clipped hard: the 5th overtone would be 25 kHz and folds back to 23 kHz, the 7th to 13 kHz.
    let notes = json!([{ "beat": 0, "frequency": 5_000, "seconds": 1.8 }]);
    let params = json!({ "wave": "sine", "envelope": { "sustain": 1 } });
    let track = with_effects("a", params, notes, json!([distortion("hard", 0.9)]));
    let heard = song(vec![vec![track]]);
    let steady = &heard[at(0.2)..at(1.2)];
    let false_tone = level(steady, 13_000.0) / level(steady, 5_000.0);
    // Clipping without any care gives about 0.14.
    assert!(false_tone < 0.05, "{false_tone}");
}

#[test]
fn effects_run_in_the_order_they_are_written() {
    let both = |effects: [Value; 2]| song(vec![vec![blip(json!(effects))]]);
    let (drive, echo) = (distortion("hard", 0.8), delay(0.3, 0.5, 0.5));
    assert!(both([drive.clone(), echo.clone()]) != both([echo, drive]));
}

#[test]
fn volume_changes_how_loud_a_distorted_track_is_and_not_how_it_sounds() {
    let at_gain = |gain: f32| {
        let mut track = blip(json!([distortion("soft", 0.3)]));
        track["gain"] = json!(gain);
        song(vec![vec![track]])
    };
    let (loud, quiet) = (at_gain(0.8), at_gain(0.2));
    assert!(
        loud.iter()
            .zip(&quiet)
            .all(|(loud, quiet)| (loud - 4.0 * quiet).abs() < 1e-5)
    );
}

#[test]
fn names_effects_and_effect_settings_it_does_not_know() {
    let effects = json!([
        { "effect": "delay", "params": { "time": "1/8", "wobble": 1 } },
        { "effect": "distortion", "params": { "mode": "fuzz" } },
        { "effect": "shimmer", "params": {} }
    ]);
    let plan = plan(0, vec![blip(effects)]);
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    let skipped = prepare(&plan, SAMPLE_RATE, &Sounds::new())
        .expect("a playable plan")
        .skipped;
    let skipped: Vec<_> = skipped.iter().map(ToString::to_string).collect();
    assert_eq!(
        skipped,
        [
            "a: 'time' does nothing on the 'delay' effect yet",
            "a: 'wobble' does nothing on the 'delay' effect yet",
            "a: 'mode' does nothing on the 'distortion' effect yet",
            "a: the engine has no 'shimmer' effect yet"
        ]
    );
}

#[test]
fn extreme_effects_stay_finite() {
    let effects = json!([
        { "effect": "distortion", "params": { "amount": 1e30, "mix": -5, "mode": "foldback" } },
        { "effect": "distortion", "params": { "amount": 1, "mix": 9, "mode": "hard" } },
        { "effect": "delay", "params": { "time": 0, "feedback": 1e30, "mix": 1 } },
        { "effect": "delay", "params": { "time": 1e30, "feedback": -1e30, "mix": 1e30 } }
    ]);
    let heard = song(vec![vec![blip(effects)]; 4]);
    assert!(heard.iter().all(|x| x.is_finite() && x.abs() <= 1.0));
}

#[test]
fn a_new_note_does_not_make_the_echoes_before_it_jump() {
    // At this pitch the bar line falls in the middle of a wave, where a jump would show.
    let track = |frequency: f32, seconds: f32, gain: f32| {
        let params = json!({ "wave": "sine", "envelope": { "attack": 0.05, "sustain": 1, "release": 0.05 } });
        let notes = json!([{ "beat": 0, "frequency": frequency, "seconds": seconds }]);
        let mut track = with_effects("a", params, notes, json!([delay(0.3, 0.5, 0.5)]));
        track["gain"] = json!(gain);
        track
    };
    let heard = song(vec![
        vec![track(117.3, 1.85, 1.0)],
        vec![track(117.3, 0.1, 0.2)],
    ]);
    let before = largest_jump(&heard[at(1.0)..at(1.9)]);
    let change = largest_jump(&heard[at(1.99)..at(2.02)]);
    assert!(change < 1.5 * before, "{change} against {before}");
}

/// Every effect a plan can ask for has to do something, and go back to what it was without its share.
#[test]
fn every_effect_changes_the_sound() {
    let loud = json!({ "wave": "sawtooth", "gain": 1.0, "envelope": { "sustain": 0.7, "decay": 0.2, "release": 0.05 } });
    let notes = json!([{ "beat": 0, "frequency": 220, "seconds": 0.7 }]);
    let play = |effects: Value| {
        let track = with_effects("a", loud.clone(), notes.clone(), effects);
        let engine = Engine::new(bar(&plan(0, vec![track])), SAMPLE_RATE);
        frames(engine, BAR / 2).0
    };
    let dry = play(json!([]));
    let effects = [
        ("distortion", json!({ "amount": 0.8 })),
        ("saturation", json!({ "drive": 0.8 })),
        ("delay", json!({ "time": 0.1 })),
        ("filter", json!({ "frequency": 500 })),
        ("eq", json!({ "low": 9 })),
        ("compressor", json!({ "threshold": -40, "ratio": 8 })),
        ("limiter", json!({ "ceiling": -30 })),
        ("gate", json!({ "threshold": -1 })),
        ("bitcrusher", json!({ "bits": 3 })),
        ("stereo-widener", json!({ "width": 2 })),
        ("chorus", json!({})),
        ("flanger", json!({})),
        ("phaser", json!({})),
        ("autopan", json!({ "depth": 1, "rate": 2 })),
        ("reverb", json!({})),
    ];
    for (effect, params) in effects {
        let wet = play(json!([{ "effect": effect, "params": params }]));
        let apart = dry
            .iter()
            .zip(&wet)
            .flat_map(|(a, b)| [a[0] - b[0], a[1] - b[1]])
            .fold(0.0_f32, |most, x| most.max(x.abs()));
        assert!(
            apart > 0.1 * level_of(&dry),
            "{effect} changes only {apart}"
        );
    }
}

fn level_of(sound: &[score_engine::Frame]) -> f32 {
    sound
        .iter()
        .fold(0.0, |most, frame| most.max(frame[0].abs()))
}

#[test]
fn a_filter_follows_the_movement_of_its_track_only_when_the_plan_says_so() {
    let moving = |moves: bool| {
        let effects =
            json!([{ "effect": "filter", "params": { "frequency": 800, "moves": moves } }]);
        let notes = json!([{ "beat": 0, "frequency": 110, "seconds": 1.8 }]);
        let params = json!({ "wave": "sawtooth", "envelope": { "sustain": 1 } });
        let mut track = with_effects("a", params, notes, effects);
        track["movement"] =
            json!([{ "setting": "filter", "low": -4, "high": 0, "source": { "points": [0, 1] } }]);
        track
    };
    let heard = song(vec![vec![moving(true)]]);
    assert!(peak(&heard[at(0.2)..at(0.4)]) < 0.5 * peak(&heard[at(1.5)..at(1.7)]));

    let plan = plan(0, vec![moving(false)]);
    let plan = score_plan::read_plan(&plan.to_string()).expect("a valid plan");
    let prepared = prepare(&plan, SAMPLE_RATE, &Sounds::new()).expect("a playable plan");
    assert_eq!(prepared.skipped.len(), 1, "{:?}", prepared.skipped);
}
