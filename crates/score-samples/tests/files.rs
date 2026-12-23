//! Reads files the tests write themselves. The repository holds no recordings.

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
    clippy::float_cmp,
    reason = "small known numbers, and exact comparisons on purpose"
)]

use proptest::prelude::*;
use score_samples::{LoadError, load, read};
use std::path::Path;

/// A WAV file of 16-bit samples.
fn wav(rate: u32, channels: u16, samples: &[i16]) -> Vec<u8> {
    let data: Vec<u8> = samples.iter().flat_map(|x| x.to_le_bytes()).collect();
    let bytes_each = channels * 2;
    [
        b"RIFF".as_slice(),
        &(36 + data.len() as u32).to_le_bytes(),
        b"WAVEfmt ",
        &16_u32.to_le_bytes(),
        &1_u16.to_le_bytes(),
        &channels.to_le_bytes(),
        &rate.to_le_bytes(),
        &(rate * u32::from(bytes_each)).to_le_bytes(),
        &bytes_each.to_le_bytes(),
        &16_u16.to_le_bytes(),
        b"data",
        &(data.len() as u32).to_le_bytes(),
        &data,
    ]
    .concat()
}

fn sine(rate: u32, hz: f32, seconds: f32) -> Vec<i16> {
    (0..(seconds * rate as f32) as usize)
        .map(|n| ((n as f32 * hz * std::f32::consts::TAU / rate as f32).sin() * 16_384.0) as i16)
        .collect()
}

#[test]
fn stereo_keeps_its_sides_and_mono_plays_on_both() {
    let stereo = read(wav(48_000, 2, &[16_384, -8_192, 0, 4_096]), None, 48_000).unwrap();
    assert_eq!(stereo, [[0.5, -0.25], [0.0, 0.125]]);
    let mono = read(wav(48_000, 1, &[16_384, -8_192]), Some("wav"), 48_000).unwrap();
    assert_eq!(mono, [[0.5; 2], [-0.25; 2]]);
    let three = read(wav(48_000, 3, &[16_384, 0, -8_192]), None, 48_000).unwrap();
    assert_eq!(three, [[0.5, 0.0]]);
}

#[test]
fn a_file_keeps_its_length_pitch_level_and_place_at_another_sample_rate() {
    for from in [8_000, 22_050, 44_100, 96_000] {
        let heard = read(wav(from, 1, &sine(from, 440.0, 0.5)), None, 48_000).unwrap();
        assert!(heard.len().abs_diff(24_000) <= 6, "{from}: {}", heard.len());
        let farthest_from = |late: f32| {
            let frames = heard.iter().enumerate().take(22_000).skip(2_000);
            frames.fold(0.0_f32, |most, (n, [left, right])| {
                let turns = (n as f32 - late) * 440.0 / 48_000.0;
                let expected = (turns.fract() * std::f32::consts::TAU).sin() * 0.5;
                most.max((left - expected).abs())
                    .max((right - expected).abs())
            })
        };
        // It may land up to two frames early or late, which is 0.04 ms.
        let closest = (-20_i8..=20)
            .map(|tenths| farthest_from(f32::from(tenths) / 10.0))
            .fold(f32::INFINITY, f32::min);
        assert!(closest < 0.003, "{from}: {closest}");
    }
}

#[test]
fn a_tone_too_high_for_the_new_rate_disappears() {
    let heard = read(wav(48_000, 1, &sine(48_000, 7_000.0, 0.5)), None, 8_000).unwrap();
    let loudest = heard[500..3_500]
        .iter()
        .fold(0.0_f32, |most, [x, _]| most.max(x.abs()));
    assert!(loudest < 0.001, "{loudest}");
}

#[test]
fn a_file_cut_short_plays_as_far_as_it_goes() {
    let whole = wav(48_000, 1, &[8_192; 1_000]);
    let heard = read(whole[..1_044].to_vec(), None, 48_000).unwrap();
    assert!((1..=500).contains(&heard.len()), "{}", heard.len());
    assert!(heard.iter().all(|frame| *frame == [0.25; 2]));
}

#[test]
fn explains_what_is_wrong_with_a_file() {
    let reason = |bytes: Vec<u8>| read(bytes, None, 48_000).unwrap_err();
    assert!(matches!(
        reason(b"not a sound".to_vec()),
        LoadError::NotASound(_)
    ));
    assert!(matches!(reason(Vec::new()), LoadError::NotASound(_)));
    assert!(matches!(reason(wav(48_000, 1, &[])), LoadError::Empty));
    let endless = wav(1_000, 1, &vec![0; 1_000 * 60 * 10]);
    assert_eq!(reason(endless).to_string(), "longer than 10 minutes");
    let almost = wav(1_000, 1, &vec![0; 1_000 * 60 * 10 - 1]);
    assert!(read(almost, None, 1_000).is_ok());
    let slow = reason(wav(999, 1, &[1; 100]));
    assert_eq!(slow.to_string(), "a sample rate of 999 Hz makes no sense");
}

#[test]
fn loads_from_disk() {
    let path = Path::new(env!("CARGO_TARGET_TMPDIR")).join("click.wav");
    std::fs::write(&path, wav(48_000, 1, &[1, 2, 3])).unwrap();
    assert_eq!(
        format!("{:?}", load(&path, 48_000).unwrap()),
        "Sound(3 frames)"
    );
    let missing = load(Path::new("no-such-file.wav"), 48_000).unwrap_err();
    assert_eq!(missing.to_string(), "there is no such file");
    let folder = load(path.parent().unwrap(), 48_000).unwrap_err();
    assert!(matches!(folder, LoadError::Unreadable(_)));
}

proptest! {
    /// A damaged file gives a reason or a sound, never a crash.
    #[test]
    fn damage_never_crashes(places in prop::collection::vec((0_usize..444, any::<u8>()), 1..20)) {
        let mut bytes = wav(44_100, 2, &[1_000; 200]);
        for (place, byte) in places {
            bytes[place] = byte;
        }
        if let Ok(frames) = read(bytes, Some("wav"), 48_000) {
            prop_assert!(!frames.is_empty());
        }
    }
}
