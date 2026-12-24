//! The example songs, measured by what comes out of the speakers.

#![allow(
    clippy::expect_used,
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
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

mod common;

use common::{SAMPLE_RATE, level, sounds};
use prime_signal::{SvfState, svf_step};
use score_engine::{Engine, prepare};
use score_plan::BarPlan;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::{env, fs, path::PathBuf, thread};

const BANDS: [f32; 9] = [
    50.0, 100.0, 200.0, 400.0, 800.0, 1_600.0, 3_200.0, 6_400.0, 12_800.0,
];
/// Decibels a repeated bar may differ from the first time. Noise is new in every bar.
const STEADY: f64 = 1.0;

fn fixtures() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

fn stored<T: serde::de::DeserializeOwned>(file: &str) -> T {
    let text = fs::read_to_string(fixtures().join(file)).expect("a stored file");
    serde_json::from_str(&text).expect("JSON of the right shape")
}

/// A whole example song: its different bars, and which of them plays in each bar.
struct Song {
    name: String,
    distinct: Vec<Value>,
    order: Vec<usize>,
}

impl Song {
    fn bars(&self) -> Vec<Value> {
        let numbered = |(number, place): (usize, &usize)| {
            let mut bar = self.distinct[*place].clone();
            bar["bar"] = json!(number);
            bar
        };
        self.order.iter().enumerate().map(numbered).collect()
    }
}

fn songs() -> Vec<Song> {
    let songs: Vec<Song> = stored::<BTreeMap<String, Vec<usize>>>("order.json")
        .into_iter()
        .map(|(name, order)| Song {
            distinct: stored(&format!("plans/{name}.json")),
            name,
            order,
        })
        .collect();
    let examples = fs::read_dir(fixtures().join("../examples"))
        .expect("examples")
        .map(|entry| entry.expect("a readable entry").path())
        .filter(|path| path.extension().is_some_and(|kind| kind == "js"))
        .count();
    assert_eq!(songs.len(), examples, "run pnpm vitest run -u");
    songs
}

fn read(plan: &Value) -> BarPlan {
    score_plan::read_plan(&plan.to_string()).expect("a valid plan")
}

/// The sound of each bar.
fn render(bars: &[Value]) -> Vec<Vec<[f32; 2]>> {
    let ready = |plan| {
        prepare(&read(plan), SAMPLE_RATE, sounds())
            .expect("a playable plan")
            .bar
    };
    let mut engine: Option<Engine> = None;
    let mut song = Vec::new();
    for plan in bars {
        let mut heard = Vec::new();
        let mut playing = match engine.take() {
            None => Engine::new(ready(plan), SAMPLE_RATE),
            Some(engine) => engine.next_bar(Some(ready(plan))).0,
        };
        while !playing.at_bar_line() {
            let mut block = vec![[0.0; 2]; playing.until_bar_line(4_800)];
            playing = playing.render(&mut block);
            heard.append(&mut block);
        }
        engine = Some(playing);
        song.push(heard);
    }
    song
}

fn left(frames: &[[f32; 2]]) -> Vec<f32> {
    frames.iter().map(|frame| frame[0]).collect()
}

/// Whether a pitch is stronger than the notes around it that are far enough away to tell apart.
fn plays(signal: &[f32], hz: f32) -> bool {
    let resolution = 1.5 * SAMPLE_RATE as f32 / signal.len() as f32;
    let at_pitch = level(signal, hz);
    (1_u8..=11)
        .flat_map(|step| [f32::from(step), -f32::from(step)])
        .map(|semitones| hz * (semitones / 12.0).exp2())
        .filter(|other| (other - hz).abs() > resolution)
        .all(|other| level(signal, other) < at_pitch)
}

/// Each different note of a song, alone in its own bar.
fn notes_alone(bars: &[Value]) -> BTreeSet<String> {
    bars.iter()
        .flat_map(|bar| {
            bar["tracks"]
                .as_array()
                .expect("tracks")
                .iter()
                .flat_map(|track| {
                    track["notes"]
                        .as_array()
                        .expect("notes")
                        .iter()
                        .map(|note| {
                            let mut alone = track.clone();
                            alone["notes"] = json!([note]);
                            alone["effects"] = json!([]);
                            alone["muted"] = json!(false);
                            alone["gain"] = json!(1);
                            alone["pan"] = json!(0);
                            alone.as_object_mut().expect("a track").remove("fade");
                            let mut plan = bar.clone();
                            plan["bar"] = json!(0);
                            plan["tracks"] = json!([alone]);
                            plan.to_string()
                        })
                })
        })
        .collect()
}

#[test]
fn every_note_of_every_song_is_heard_at_its_time_and_pitch() {
    let mut pitches = 0;
    for Song { name, distinct, .. } in songs() {
        for text in notes_alone(&distinct) {
            let plan: Value = serde_json::from_str(&text).expect("a plan");
            let note = &plan["tracks"][0]["notes"][0];
            let heard = left(&render(std::slice::from_ref(&plan)).concat());
            let beat = 60.0 / plan["bpm"].as_f64().expect("a tempo") * f64::from(SAMPLE_RATE);
            let due = (note["beat"].as_f64().expect("a beat") * beat).ceil() as usize;
            let what = || format!("{name}: {}", plan["tracks"][0]);

            assert!(
                heard[..due.min(heard.len())].iter().all(|x| *x == 0.0),
                "early in {}",
                what()
            );
            let soon = &heard[due..heard.len().min(due + 480)];
            if soon.len() == 480 {
                assert!(
                    common::peak(soon) > 0.01,
                    "nothing within 10 ms in {}",
                    what()
                );
            }

            let Some(hz) = note["frequency"].as_f64() else {
                continue;
            };
            let length = note["seconds"].as_f64().unwrap_or(0.1).max(0.05);
            let end = heard
                .len()
                .min(due + (length * f64::from(SAMPLE_RATE)) as usize);
            if end > due + 2_400 {
                assert!(
                    plays(&heard[due + 240..end], hz as f32),
                    "wrong pitch in {}",
                    what()
                );
                pitches += 1;
            }
        }
    }
    assert!(pitches > 50, "only {pitches} pitches were measured");
}

fn decibels(power: f64) -> f64 {
    10.0 * power.max(1e-12).log10()
}

/// Level of each band in decibels, and of the loudest sample.
fn measure(frames: &[[f32; 2]]) -> BTreeMap<String, f64> {
    let mono: Vec<f32> = frames.iter().map(|[a, b]| f32::midpoint(*a, *b)).collect();
    let bands = BANDS.map(|hz| {
        let (sum, _) = mono.iter().fold((0.0, SvfState::REST), |(sum, state), x| {
            let (out, state) = svf_step(state, *x, hz, 1.4, SAMPLE_RATE as f32);
            (sum + f64::from(out.band / 1.4).powi(2), state)
        });
        (format!("{hz} Hz"), decibels(sum / mono.len() as f64))
    });
    let peak = frames
        .iter()
        .flatten()
        .fold(0.0_f32, |most, x| most.max(x.abs()));
    bands
        .into_iter()
        .chain([("peak".to_string(), decibels(f64::from(peak).powi(2)))])
        .map(|(name, value)| (name, (value * 10.0).round() / 10.0))
        .collect()
}

/// A repeated bar with the same two bars before it, which are where its echoes come from.
fn first_like(order: &[usize], bar: usize) -> Option<usize> {
    let recent = |bar: usize| &order[bar - 2..=bar];
    (2..bar).find(|earlier| recent(*earlier) == recent(bar))
}

/// What is wrong with the sound of a song, whatever it is meant to sound like.
fn faults(order: &[usize], bars: &[Vec<[f32; 2]>]) -> Vec<String> {
    let whole = bars.concat();
    let peak = whole
        .iter()
        .flatten()
        .fold(0.0_f32, |most, x| most.max(x.abs()));
    let offset = [0, 1].map(|side| {
        let sum: f64 = whole.iter().map(|frame| f64::from(frame[side])).sum();
        sum / whole.len() as f64
    });
    let bent = whole.iter().flatten().filter(|x| x.abs() > 0.8).count();
    let share = bent as f64 / (whole.len() * 2) as f64;

    let levels: Vec<_> = bars.iter().map(|bar| measure(bar)).collect();
    let silent = (0..bars.len())
        .filter(|bar| levels[*bar]["peak"] < -30.0)
        .map(|bar| format!("bar {bar} is silent"));
    let drifted = (2..bars.len()).flat_map(|bar| {
        let first = first_like(order, bar);
        let levels = &levels;
        first.into_iter().flat_map(move |first| {
            levels[bar].iter().filter_map(move |(band, now)| {
                let then = levels[first][band];
                // Where the waves of two instruments meet is different every time.
                let is_level = band != "peak";
                // Below this nobody hears a difference, and noise makes one.
                let matters = is_level && now.max(then) > -50.0;
                (matters && (now - then).abs() > STEADY)
                    .then(|| format!("bar {bar}, {band}: {now} dB, but bar {first} had {then}"))
            })
        })
    });
    [
        (!(0.1..1.0).contains(&peak)).then(|| format!("it peaks at {peak}")),
        offset
            .iter()
            .any(|offset| offset.abs() > 0.005)
            .then(|| format!("it is off centre by {offset:?}")),
        (share > 0.01).then(|| format!("the limiter bends {share} of it")),
    ]
    .into_iter()
    .flatten()
    .chain(silent)
    .chain(drifted)
    .collect()
}

/// One test, because playing twenty minutes of music twice would be a waste.
///
/// After an intended change to the sound, run with `SCORE_UPDATE=1` and read the difference.
#[test]
fn every_whole_song_is_sound_steady_and_keeps_its_balance() {
    let songs = songs();
    let results: BTreeMap<String, (Vec<String>, BTreeMap<String, f64>)> = thread::scope(|scope| {
        let playing: Vec<_> = songs
            .iter()
            .map(|song| {
                scope.spawn(|| {
                    let bars = render(&song.bars());
                    let result = (faults(&song.order, &bars), measure(&bars.concat()));
                    (song.name.clone(), result)
                })
            })
            .collect();
        playing
            .into_iter()
            .map(|song| song.join().expect("a finished song"))
            .collect()
    });
    let measured: BTreeMap<_, _> = results.iter().map(|(name, (_, now))| (name, now)).collect();
    if env::var("SCORE_UPDATE").is_ok() {
        let text = serde_json::to_string_pretty(&measured).expect("numbers");
        fs::write(fixtures().join("balance.json"), text + "\n").expect("a writable file");
    }
    let before: BTreeMap<String, BTreeMap<String, f64>> = stored("balance.json");
    assert!(
        before.keys().eq(results.keys()),
        "songs were added or removed"
    );
    let problems: Vec<String> = results
        .iter()
        .flat_map(|(name, (faults, now))| {
            let changed = before[name]
                .iter()
                .filter(|(band, was)| (now[*band] - *was).abs() > 0.5)
                .map(|(band, was)| format!("{band}: {} dB, was {was}", now[band]));
            faults
                .iter()
                .cloned()
                .chain(changed)
                .map(move |fault| format!("{name}: {fault}"))
        })
        .collect();
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}
