//! The shape of a full EDM drop: drums, layered basses, stacked chords, leads and arps, ducked, in groups with a hall.

use serde_json::json;

/// Instrument, notes in a bar, notes in a chord, length in seconds, effects, group.
type Part = (
    &'static str,
    u32,
    u32,
    f32,
    &'static [&'static str],
    &'static str,
);

const EDM: [Part; 16] = [
    ("kick909", 4, 1, 0.1, &["compressor"], "drums"),
    ("clap909", 2, 1, 0.1, &["reverb"], "drums"),
    ("snare909", 2, 1, 0.1, &["compressor"], "drums"),
    ("hihat808", 16, 1, 0.1, &["filter"], "drums"),
    ("hihatopen808", 4, 1, 0.1, &["filter"], "drums"),
    ("hihat", 8, 1, 0.1, &[], "drums"),
    ("bass-303", 16, 1, 0.1, &["distortion"], "bass"),
    ("wobble", 4, 1, 0.4, &["distortion", "compressor"], "bass"),
    ("subsynth", 8, 1, 0.2, &["eq"], "bass"),
    ("supersaw", 4, 5, 0.4, &["eq", "chorus"], "music"),
    ("supersaw", 4, 5, 0.4, &["filter"], "music"),
    ("pad", 1, 4, 1.7, &["filter"], "music"),
    ("stab", 8, 3, 0.1, &["delay"], "music"),
    ("arp", 16, 1, 0.1, &["delay"], "music"),
    ("pluck", 16, 1, 0.3, &["delay"], "music"),
    ("dx7-lead", 8, 1, 0.2, &["distortion", "delay"], "music"),
];

/// One bar at 140 BPM. `gain` is the level of everything together. A load, not music.
pub fn plan(number: u64, tracks: usize, gain: f64) -> serde_json::Value {
    let ducks = json!({ "sources": ["0"], "amount": 0.8, "attack": 0.003, "release": 0.25, "rises": false });
    let mut all: Vec<_> = EDM
        .iter()
        .cycle()
        .take(tracks)
        .enumerate()
        .map(|(n, (instrument, count, chord, seconds, effects, group))| {
            let notes: Vec<_> = (0..count * chord)
                .map(|note| {
                    let hz = if *group == "bass" { 55 } else { 220 };
                    json!({ "beat": f64::from(note / chord) * 4.0 / f64::from(*count), "frequency": hz + 55 * (note % chord), "seconds": seconds })
                })
                .collect();
            let effects: Vec<_> = effects.iter().map(|effect| json!({ "effect": effect, "params": {} })).collect();
            let mut track = json!({
                "id": n.to_string(), "instrument": instrument, "muted": false, "params": {}, "effects": effects, "notes": notes,
                "out": group, "sends": [{ "to": "hall", "amount": 0.2 }]
            });
            if *group != "drums" {
                track["duck"] = ducks.clone();
                track["movement"] = json!([{ "setting": "level", "low": 0.8, "high": 1, "source": { "shape": "sine", "phase": 0, "turns": 1 } }]);
            }
            track
        })
        .collect();
    let glue = json!([{ "effect": "compressor", "params": {} }, { "effect": "eq", "params": { "low": 2 } }]);
    let hall = json!([{ "effect": "reverb", "params": { "size": 1, "mix": 1 } }]);
    all.extend([("drums", glue.clone()), ("bass", glue.clone()), ("music", glue), ("hall", hall)].map(|(id, effects)| {
        json!({ "id": id, "instrument": "bus", "muted": false, "params": {}, "effects": effects, "notes": [], "gain": gain })
    }));
    json!({ "version": 1, "bar": number, "bpm": 140, "beatsPerBar": 4, "seed": 1, "tracks": all })
}
