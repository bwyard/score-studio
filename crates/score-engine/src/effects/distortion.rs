//! What a song says about distortion.

use crate::params::Params;
use score_effects::{Curve, DistortionSettings};

pub fn distortion(params: Params, amount: f32) -> DistortionSettings {
    let modes = [
        ("soft", Curve::Soft),
        ("hard", Curve::Hard),
        ("foldback", Curve::Fold),
    ];
    DistortionSettings {
        amount,
        drive: params.number("amount", 0.0..=1.0).unwrap_or(0.5),
        curve: params.one_of("mode", &modes).unwrap_or(Curve::Soft),
    }
}

pub fn saturation(params: Params, amount: f32) -> DistortionSettings {
    DistortionSettings {
        amount,
        drive: params.number("drive", 0.0..=1.0).unwrap_or(0.3),
        curve: Curve::Warm,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    #[test]
    fn the_amount_and_mode_choose_the_curve_and_its_drive() {
        let check = |params: Value, drive: f32, curve| {
            let expected = DistortionSettings {
                amount: 0.7,
                drive,
                curve,
            };
            let read = distortion(Params::new(params.as_object().expect("settings")), 0.7);
            assert_eq!(read, expected, "{params}");
        };
        check(json!({}), 0.5, Curve::Soft);
        check(json!({ "amount": 0 }), 0.0, Curve::Soft);
        check(json!({ "amount": 0.5, "mode": "hard" }), 0.5, Curve::Hard);
        check(
            json!({ "amount": 0.25, "mode": "foldback" }),
            0.25,
            Curve::Fold,
        );
        check(json!({ "mode": "fuzz" }), 0.5, Curve::Soft);
    }

    #[test]
    fn saturation_is_warm() {
        for (params, drive) in [(json!({}), 0.3), (json!({ "drive": 1 }), 1.0)] {
            let read = saturation(Params::new(params.as_object().expect("settings")), 0.5);
            assert_eq!((read.drive, read.curve), (drive, Curve::Warm), "{params}");
        }
    }
}
