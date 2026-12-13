//! RGB + luma histogram.

use crate::image::Image;

/// 4 x 256 bins laid out as `[R(256), G(256), B(256), luma(256)]`.
pub fn histogram(img: &Image) -> Vec<u32> {
    let mut h = vec![0u32; 1024];
    for p in img.data.as_chunks::<4>().0.iter() {
        h[p[0] as usize] += 1;
        h[256 + p[1] as usize] += 1;
        h[512 + p[2] as usize] += 1;
        let l = (54 * p[0] as u32 + 183 * p[1] as u32 + 19 * p[2] as u32) >> 8;
        h[768 + l as usize] += 1;
    }
    h
}

/// Returns the smallest value `v` (0–255) for which the cumulative bin count of
/// `channel` (0 = R, 1 = G, 2 = B, 3 = luma) reaches `p * total_pixels`.
///
/// `p` is clamped to [0.0, 1.0]. Returns 0 if the channel is empty or `channel > 3`.
pub fn percentile(hist: &[u32], channel: usize, p: f32) -> u8 {
    if channel > 3 {
        return 0;
    }
    let offset = channel * 256;
    let bins = &hist[offset..offset + 256];
    let total: u32 = bins.iter().sum();
    if total == 0 {
        return 0;
    }
    let target = p.clamp(0.0, 1.0) * total as f32;
    let mut cum = 0u32;
    for (v, &count) in bins.iter().enumerate() {
        cum += count;
        if cum as f32 >= target {
            return v as u8;
        }
    }
    255
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    #[test]
    fn counts_sum_to_pixel_count_per_channel() {
        let img = noise(37, 11, 3);
        let h = histogram(&img);
        for c in 0..4 {
            let s: u32 = h[c * 256..(c + 1) * 256].iter().sum();
            assert_eq!(s as usize, 37 * 11);
        }
    }

    #[test]
    fn known_pixels() {
        let img = Image::new(2, 1, vec![255, 0, 0, 255, 255, 255, 255, 255]).unwrap();
        let h = histogram(&img);
        assert_eq!(h[255], 2); // both pixels have R = 255
        assert_eq!(h[0], 0);
        assert_eq!(h[256], 1); // G = 0 once
        assert_eq!(h[256 + 255], 1);
        assert_eq!(h[768 + 255], 1);
        assert_eq!(h[768 + 53], 1);
    }

    #[test]
    fn percentile_known_values() {
        // R channel: 10 px at 0, 20 px at 100, 10 px at 200 (total 40)
        // G, B, luma channels: all zeros
        let mut hist = vec![0u32; 1024];
        hist[0] = 10;
        hist[100] = 20;
        hist[200] = 10;

        // p = 0.0 → target 0 → first bin v=0 satisfies cum >= 0
        assert_eq!(percentile(&hist, 0, 0.0), 0);

        // p = 1.0 → target 40 → cum reaches 40 at v=200
        assert_eq!(percentile(&hist, 0, 1.0), 200);

        // median p = 0.5 → target 20 → cum = 10 at v=0, cum = 30 at v=100 ≥ 20
        assert_eq!(percentile(&hist, 0, 0.5), 100);

        // empty channel (G, all zeros) → 0
        assert_eq!(percentile(&hist, 1, 0.5), 0);

        // channel = 7 (out of range) → 0
        assert_eq!(percentile(&hist, 7, 0.5), 0);
    }
}
