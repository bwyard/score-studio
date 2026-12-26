//! Every conversion between number types that can lose something, and why that is safe here.

/// Settings and samples are stored as `f32`, which is finer than anyone can hear.
#[expect(clippy::cast_possible_truncation, reason = "rounds to the nearest f32")]
#[must_use]
#[inline]
pub const fn narrow(value: f64) -> f32 {
    value as f32
}

/// A whole number of samples. Below 0 gives 0, and beyond the largest gives the largest.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "`as` keeps the value within u32"
)]
#[must_use]
#[inline]
pub const fn whole(samples: f64) -> u32 {
    samples as u32
}

/// Exact up to 2^53, which is thousands of years of samples.
#[expect(
    clippy::cast_precision_loss,
    reason = "exact for any count a song can reach"
)]
#[must_use]
#[inline]
pub const fn exact(count: u64) -> f64 {
    count as f64
}

/// Exact up to 2^24, then rounded to the nearest `f32`.
#[expect(clippy::cast_precision_loss, reason = "rounds to the nearest f32")]
#[must_use]
#[inline]
pub const fn approximate(count: u32) -> f32 {
    count as f32
}

/// The lower half of a hash, for a seed.
#[expect(
    clippy::cast_possible_truncation,
    reason = "every bit of a hash is as good as any other"
)]
#[must_use]
#[inline]
pub const fn lower_half(hash: u64) -> u32 {
    hash as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whole_keeps_samples_within_range() {
        assert_eq!(
            [-1.0, 0.0, 1.9, f64::NAN, 1e300].map(whole),
            [0, 0, 1, 0, u32::MAX]
        );
    }

    #[test]
    fn exact_holds_a_thousand_years_of_samples() {
        let samples = 192_000 * 60 * 60 * 24 * 365 * 1_000;
        assert!(exact(samples) < exact(samples + 1));
    }

    #[test]
    fn lower_half_drops_the_upper_bits() {
        assert_eq!(lower_half(0xffff_ffff_0000_0007), 7);
    }
}
