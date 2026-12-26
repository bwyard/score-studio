//! What a song says about echoes and rooms.

use crate::params::Params;
use score_effects::{EchoSettings, ReverbSettings};

const LONGEST_DELAY: f32 = 5.0;
const MOST_FEEDBACK: f32 = 0.95;

pub fn echo(params: Params, amount: f32) -> EchoSettings {
    EchoSettings {
        amount,
        time: params.number("time", 0.0..=LONGEST_DELAY).unwrap_or(0.25),
        repeats: params
            .number("feedback", 0.0..=MOST_FEEDBACK)
            .unwrap_or(0.3),
    }
}

pub fn room(params: Params, amount: f32) -> ReverbSettings {
    let size = params
        .number("size", 0.0..=1.0)
        .or_else(|| params.number("roomSize", 0.0..=1.0))
        .unwrap_or(0.5);
    ReverbSettings {
        amount,
        // Without a time, a larger room rings for longer.
        length: params
            .number("decay", 0.05..=30.0)
            .unwrap_or(0.4 + 3.2 * size),
        brightness: 1.0 - params.number("damp", 0.0..=1.0).unwrap_or(0.4),
        size,
        wait: params.number("preDelay", 0.0..=0.5).unwrap_or(0.0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_larger_room_rings_for_longer_unless_the_song_gives_a_time() {
        for (params, seconds) in [
            (json!({ "size": 0 }), 0.4),
            (json!({}), 2.0),
            (json!({ "roomSize": 1 }), 3.6),
            (json!({ "size": 1, "decay": 1.5 }), 1.5),
        ] {
            let read = room(Params::new(params.as_object().expect("settings")), 1.0);
            assert!((read.length - seconds).abs() < 1e-5, "{params}");
        }
    }

    #[test]
    fn a_damped_room_is_not_bright() {
        for (damp, brightness) in [(0.0, 1.0), (0.25, 0.75), (1.0, 0.0)] {
            let params = json!({ "damp": damp });
            let read = room(Params::new(params.as_object().expect("settings")), 1.0);
            assert!((read.brightness - brightness).abs() < 1e-6);
        }
    }
}
