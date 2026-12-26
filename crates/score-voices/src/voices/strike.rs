use prime_osc::exp_curve;

/// Bend of a fall that has lost two thirds of its way after a fifth of its time.
pub const CURVED: f32 = 5.0;

/// Level of a sound that is struck and then left alone, as a function of its age in seconds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Strike {
    pub attack: f32,
    /// Share of the length at full level before the fade.
    pub hold: f32,
    pub length: f32,
    /// Shape of the fade: 0 is a straight line, higher falls faster at first.
    pub bend: f32,
}

impl Strike {
    pub fn level(&self, age: f32) -> f32 {
        let rise = (age / self.attack.max(1e-4)).min(1.0);
        let held = self.hold * self.length;
        rise * fall(1.0, 0.0, self.length - held, self.bend, age - held)
    }

    pub fn is_over(&self, age: f32) -> bool {
        age >= self.length
    }
}

/// From one value to another in `seconds`, which it then holds.
pub fn fall(from: f32, to: f32, seconds: f32, bend: f32, age: f32) -> f32 {
    if age <= 0.0 {
        from
    } else if age >= seconds {
        to
    } else {
        from + (to - from) * exp_curve(age / seconds, bend)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLAIN: Strike = Strike {
        attack: 0.01,
        hold: 0.25,
        length: 0.4,
        bend: 0.0,
    };

    #[test]
    fn a_strike_rises_holds_and_fades() {
        let expected = [
            (0.0, 0.0),
            (0.005, 0.5),
            (0.01, 1.0),
            (0.1, 1.0),
            (0.25, 0.5),
            (0.4, 0.0),
            (9.0, 0.0),
        ];
        for (age, level) in expected {
            assert!((PLAIN.level(age) - level).abs() < 1e-5, "at {age} s");
        }
        assert!(!PLAIN.is_over(0.399) && PLAIN.is_over(0.4));
    }

    #[test]
    fn a_curved_fall_has_lost_two_thirds_after_a_fifth() {
        assert!((fall(300.0, 100.0, 1.0, CURVED, 0.2) - 172.7).abs() < 0.1);
        assert!((fall(300.0, 100.0, 1.0, CURVED, 1.0) - 100.0).abs() < 1e-3);
    }

    #[test]
    fn no_time_at_all_is_over_at_once_and_stays_finite() {
        let instant = Strike {
            attack: 0.0,
            length: 0.0,
            ..PLAIN
        };
        assert!(instant.is_over(0.0) && instant.level(0.0) == 0.0);
        assert!((fall(80.0, 40.0, 0.0, CURVED, 0.001) - 40.0).abs() < 1e-4);
    }
}
